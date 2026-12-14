import type { GameData } from '../gameData';
import type { AccountDocument } from '../../persistence/schema';
import { SLOT_IDS, type Fragment, type SlotId } from '../types';
import { BUILD_RANK_CUTOFFS, buildRank, statValueModel, type BuildRank } from '../calc/buildRank';
import { characterSetup } from '../calc/accountRanks';
import { buildCandidatePool, buildSearchRequest, enabledConstraints, type OptimizerConfig, type OwnerRules, type StatLayer } from './prepare';
import type { SearchReport, SearchRequest } from './types';
import { combineRoster, reachesA, reachesS, type RosterBuild, type RosterCombination, type RosterMember } from './rosterCombine';
export { ROSTER_TIER_TARGETS, priorityWeight, rosterValue, combineRoster, reachesA, reachesS, type RosterBuild, type RosterMember, type RosterCombination } from './rosterCombine';

/**
 * Optimize roster (the owner, 2026-10-22): one build per character, no piece used twice, each character's build
 * as strong as possible for its role (its own Optimizer settings: Stats Priority from Sproot / Prydwen,
 * sets, main stats and stat goals), higher priority first. Unpinned characters use the recommended
 * preset; sharing pieces still uses stat goals and role strength within that choice.
 *
 *  1. Candidates: every participant's top builds from the whole pool (pieces of locked characters are
 *     off limits). Stat goals are soft here so a character that cannot meet them still gets its closest
 *     builds; builds that meet them always win (step 2).
 *  2. Combine: an exact branch-and-bound picks one build per character with no shared piece. Value, in
 *     strict order: the character's stat goals are met; then priority weight x damage percent (its
 *     objective score against the standard build, not the grade); a tiny bonus for pieces it already wears.
 *  3. Repair: characters left without a build get a fresh search over the pieces nobody else in the plan
 *     uses, and the combination is redone (up to three rounds).
 */

const REPAIR_ROUNDS = 3;
/** Builds kept per character from the first search. */
export const ROSTER_TOP_K = 40;
/** Time limit of a repair search (s); the first search uses the character's own setting. */
const REPAIR_TIME_SEC = 10;

export interface RosterRecommendation {
  profileId: string;
  name: string;
  automatic: boolean;
  config: OptimizerConfig;
}

/** Compare actual displayed grades first (including target caps), then their underlying percentages. */
export function betterRecommendationRank(a: BuildRank, b: BuildRank): boolean {
  const index = (r: BuildRank) => BUILD_RANK_CUTOFFS.findIndex(([tier, , modifier]) => tier === r.rank && modifier === r.modifier);
  const ai = index(a), bi = index(b);
  return ai !== bi ? ai < bi : a.percent > b.percent + 1e-9;
}

/** One character's line in the finished plan. */
export interface RosterEntry {
  characterId: string;
  before: BuildRank | null;
  after: BuildRank | null;
  /** New fragment per slot (null = slot left empty); only set when the plan gives this character a build. */
  slots: Partial<Record<SlotId, string | null>> | null;
  /** Slots whose piece changes. */
  changes: number;
  /** Pieces this character currently wears that another character takes. */
  loses: number;
  /** The recommendation used for the proposed build; applied only with a successful plan. */
  recommendation?: RosterRecommendation;
}

export interface RosterPlan {
  entries: RosterEntry[];
  /** Characters skipped because they are locked, or because the player left them out. */
  locked: string[];
  skipped: string[];
  counts: { a: [number, number]; s: [number, number] };
  status: 'complete' | 'time-limit' | 'cancelled';
  searches: number;
  notes: string[];
}

/** The least a character's search may be given when an overall time is set, so none is starved. */
export const ROSTER_FLOOR_SEC = 2;

/**
 * One character's time limit in seconds: its own limit, or (with an overall time) its share of what is left after the
 * characters already searched, between the floor and its own limit.
 */
export function rosterShareSec(ownLimitSec: number, totalSec: number | undefined, usedSec: number, charactersLeft: number): number {
  if (totalSec === undefined || !(charactersLeft >= 1)) return ownLimitSec;
  const share = Math.max(0, totalSec - usedSec) / charactersLeft;
  return Math.min(ownLimitSec, Math.max(Math.min(ROSTER_FLOOR_SEC, ownLimitSec), share));
}

export interface RosterProgress {
  step: 'search' | 'combine' | 'repair';
  characterId?: string;
  recommendation?: string;
  done: number;
  total: number;
  /** Searches finished so far. */
  searches: number;
}

export interface RosterContext {
  gd: GameData;
  account: AccountDocument;
  /** Characters in priority order (Characters → List). */
  order: string[];
  /** 5.0.141: the stat view the player's own stat goals read (default In combat). */
  layer?: StatLayer;
  run(req: SearchRequest): Promise<SearchReport>;
  newId(): string;
  onProgress?(p: RosterProgress): void;
  isCancelled?(): boolean;
  /**
   * "Finish now" (the owner, 2026-11-20): stop searching, keep what was found so far and carry on with the sharing step. The
   * character being searched keeps its best build so far; characters not searched yet keep what the others leave them.
   */
  finishEarly?(): boolean;
  /** Time for the combination step (ms). */
  combineMs?: number;
  /**
   * An overall time for the search step (the owner, 2026-11-20; none by default, so every character keeps its own limit as
   * before). When given, each character's search gets its share of what is left, never less than a floor and never more
   * than the character's own limit, so a character that finishes early leaves more for the ones after it.
   */
  totalTimeSec?: number;
  /** Only these characters take part (the roster picker); others keep their builds. */
  include?: Set<string> | null;
  /** Runs the combination step (the app passes the optimizer worker so the window does not freeze). */
  combine?(members: RosterMember[], timeMs: number): Promise<RosterCombination>;
}

/**
 * Who takes part: owned characters that are not locked, in priority order, and (when `include` is given)
 * only those the player picked. Characters left out ("skipped") keep their builds like locked ones.
 */
export function rosterParticipants(gd: GameData, account: AccountDocument, order: string[], include?: Set<string> | null): { members: string[]; locked: string[]; skipped: string[] } {
  const owned = order.filter((id) => gd.characterById[id] && account.characters[id]?.owned);
  const locked = owned.filter((id) => account.characters[id]?.locked);
  const open = owned.filter((id) => !account.characters[id]?.locked);
  return { members: include ? open.filter((id) => include.has(id)) : open, locked, skipped: include ? open.filter((id) => !include.has(id)) : [] };
}

export async function planRoster(ctx: RosterContext): Promise<RosterPlan> {
  const { gd, account } = ctx;
  const { members: ids, locked, skipped } = rosterParticipants(gd, account, ctx.order, ctx.include);
  const byId = new Map(account.inventory.map((f) => [f.id, f]));
  // Pieces of locked and left-out characters are off limits.
  const owners: OwnerRules = { priority: ctx.order, locked: new Set([...locked, ...skipped]) };
  const notes: string[] = [];
  let searches = 0;
  let cancelled = false;
  let searchLimited = false;
  let finishedEarly = false;
  /** Seconds the main searches have used so far (for sharing an overall time). */
  let searchedSec = 0;

  const setups = new Map(
    ids.map((cid) => {
      const s = characterSetup(gd, account, cid);
      const model = statValueModel(gd, s.p, s.cfg.objective, s.profile);
      const constraints = enabledConstraints(s.cfg, ctx.layer);
      return [cid, { ...s, model, constraints }];
    }),
  );
  const originalSetups = new Map(setups);
  type Setup = NonNullable<ReturnType<typeof setups.get>>;
  // Recommended means the selected source preset, not whichever source benchmark grades highest.
  const choices = new Map(ids.map(cid => [cid, [setups.get(cid)!]]));
  if (ids.some(cid => !account.characters[cid]?.activeProfileId)) notes.push('Automatic selection uses each character\'s recommended preset. Select a different role or alternative build to override it.');
  const rankOf = (cid: string, frags: Fragment[], s = setups.get(cid)!) => {
    return buildRank(gd, s.p, s.cfg.objective, s.profile, s.constraints, frags, s.model);
  };
  const toBuild = (cid: string, itemIds: Partial<Record<SlotId, string>>, setup: Setup): RosterBuild => {
    const frags = SLOT_IDS.map((s) => itemIds[s]).filter((x): x is string => !!x).map((id) => byId.get(id)!).filter(Boolean);
    return { slots: itemIds, rank: rankOf(cid, frags, setup), kept: frags.filter((f) => f.equippedBy === cid).length };
  };

  const search = async (cid: string, excluded: Set<string>, topN: number, timeSec?: number): Promise<RosterBuild[]> => {
    const options = choices.get(cid)!;
    const own = originalSetups.get(cid)!.cfg.timeLimitSec;
    // Main searches share an overall time when one is given; repair searches keep their own short limit.
    const limit = timeSec === undefined ? rosterShareSec(own, ctx.totalTimeSec, searchedSec, ids.length - ids.indexOf(cid)) : own;
    const budget = Math.min(timeSec ?? Infinity, limit) / options.length;
    let winner: { setup: Setup; builds: RosterBuild[]; best: BuildRank } | null = null;
    for (const s of options) {
      if (ctx.isCancelled?.()) { cancelled = true; break; }
      ctx.onProgress?.({ step: timeSec ? 'repair' : 'search', characterId: cid, recommendation: s.profile?.name, done: ids.indexOf(cid), total: ids.length, searches });
      const cfg = { ...s.cfg, diversityMinDiff: 0, timeLimitSec: budget, pool: { ...s.cfg.pool, takeFrom: 'anyone' as const, includeEquippedByOthers: true } };
      const pool = buildCandidatePool(account.inventory, cid, cfg.pool, excluded, owners);
      const req = buildSearchRequest(gd, cid, account.characters[cid], account.settings, cfg, pool, ctx.newId(), { topN, soft: true, partners: account.partners, layer: ctx.layer });
      searches++;
      const report = await ctx.run(req);
      if (timeSec === undefined) searchedSec += (report.elapsedMs ?? 0) / 1000;
      // A search ended by "Finish now" still gives its best build so far; only a real cancel throws the plan away.
      if (report.status === 'cancelled') {
        if (ctx.finishEarly?.() && !ctx.isCancelled?.()) finishedEarly = true;
        else cancelled = true;
      }
      if (report.status === 'time-limit' || report.status === 'node-limit' || (report.status === 'complete' && !report.proven)) {
        searchLimited = true;
        const note = `${gd.characterById[cid].name}: a recommendation search was incomplete or limited; selection uses the best builds found, not a guaranteed optimal build for this preset.`;
        if (!notes.includes(note)) notes.push(note);
      }
      const builds = report.results.map(r => toBuild(cid, r.itemIds, s)).filter(b => b.rank.pieces > 0);
      const best = builds.reduce<BuildRank | null>((best, b) => !best || betterRecommendationRank(b.rank, best) ? b.rank : best, null);
      if (best && (!winner || betterRecommendationRank(best, winner.best))) winner = { setup: s, builds, best };
      if (cancelled) break;
    }
    if (winner) setups.set(cid, winner.setup);
    return winner?.builds ?? [];
  };

  // 1. Candidates.
  const members: RosterMember[] = [];
  for (const [i, cid] of ids.entries()) {
    if (cancelled || ctx.isCancelled?.()) {
      cancelled = true;
      break;
    }
    if (finishedEarly || ctx.finishEarly?.()) {
      finishedEarly = true;
      notes.push(`Finished early: ${ids.length - i} character${ids.length - i === 1 ? ' was' : 's were'} not searched (${ids.slice(i).map((x) => gd.characterById[x]?.name ?? x).join(', ')}) and keep what the others leave them. Search again for them if you want a plan for everyone.`);
      break;
    }
    ctx.onProgress?.({ step: 'search', characterId: cid, done: i, total: ids.length, searches });
    members.push({ characterId: cid, builds: await search(cid, new Set(), ROSTER_TOP_K) });
    if (finishedEarly) {
      const left = ids.slice(i + 1);
      notes.push(`Finished early while searching ${gd.characterById[cid]?.name ?? cid}: the plan uses the best build found for that character${left.length ? `, and ${left.length} character${left.length === 1 ? ' was' : 's were'} not searched (${left.map((x) => gd.characterById[x]?.name ?? x).join(', ')}); they keep what the others leave them` : ''}.`);
      break;
    }
  }

  // 2-3. Combine, then repair characters left without a build.
  let combo: RosterCombination = { picks: members.map(() => null), value: 0, status: 'complete', nodes: 0 };
  if (!cancelled) {
    for (let round = 0; round <= REPAIR_ROUNDS; round++) {
      ctx.onProgress?.({ step: 'combine', done: round, total: REPAIR_ROUNDS + 1, searches });
      combo = ctx.combine ? await ctx.combine(members, ctx.combineMs ?? 15000) : combineRoster(members, ctx.combineMs ?? 15000);
      if (round === REPAIR_ROUNDS || ctx.isCancelled?.()) break;
      const weak = members.map((m, i) => ({ m, i })).filter(({ i }) => combo.picks[i] === null);
      if (!weak.length) break;
      let added = 0;
      for (const { m, i } of weak) {
      if (ctx.isCancelled?.() || cancelled) { cancelled = true; break; }
        ctx.onProgress?.({ step: 'repair', characterId: m.characterId, done: round, total: REPAIR_ROUNDS, searches });
        const taken = new Set<string>();
        members.forEach((o, j) => {
          if (j !== i && combo.picks[j] !== null) for (const id of Object.values(o.builds[combo.picks[j]!].slots)) if (id) taken.add(id);
        });
        const previous = setups.get(m.characterId)!.profile?.id;
        const found = await search(m.characterId, taken, 5, REPAIR_TIME_SEC);
        if (setups.get(m.characterId)!.profile?.id !== previous) m.builds = [];
        const keys = new Set(m.builds.map((b) => SLOT_IDS.map((s) => b.slots[s] ?? '').join('|')));
        for (const b of found) {
          const key = SLOT_IDS.map((s) => b.slots[s] ?? '').join('|');
          if (!keys.has(key)) {
            m.builds.push(b);
            keys.add(key);
            added++;
          }
        }
      }
      if (!added) break;
    }
    if (combo.status === 'time-limit') notes.push('The combination step ran out of time; the plan is the best one found, not proven the best possible.');
  }

  // The plan.
  const worn = new Map<string, Fragment[]>();
  for (const f of account.inventory) if (f.equippedBy) worn.set(f.equippedBy, [...(worn.get(f.equippedBy) ?? []), f]);
  const usedBy = new Map<string, string>();
  members.forEach((m, i) => {
    const p = combo.picks[i];
    if (p !== null) for (const id of Object.values(m.builds[p].slots)) if (id) usedBy.set(id, m.characterId);
  });
  const entries: RosterEntry[] = ids.map((cid) => {
    const i = members.findIndex((m) => m.characterId === cid);
    const pick = i >= 0 ? combo.picks[i] : null;
    const mine = worn.get(cid) ?? [];
    const before = mine.length ? rankOf(cid, mine, originalSetups.get(cid)!) : null;
    const loses = mine.filter((f) => usedBy.has(f.id) && usedBy.get(f.id) !== cid).length;
    if (pick === null || pick === undefined) {
      // No build from the plan: the character keeps whatever nobody else takes.
      const left = mine.filter((f) => !usedBy.has(f.id));
      return { characterId: cid, before, after: left.length ? rankOf(cid, left, originalSetups.get(cid)!) : null, slots: null, changes: 0, loses };
    }
    const b = members[i].builds[pick];
    const slots: Partial<Record<SlotId, string | null>> = {};
    let changes = 0;
    for (const s of SLOT_IDS) {
      slots[s] = b.slots[s] ?? null;
      const cur = mine.find((f) => f.slot === s)?.id ?? null;
      if (cur !== slots[s]) changes++;
    }
    const selected = setups.get(cid)!;
    const recommendation = selected.profile ? { profileId: selected.profile.id, name: selected.profile.name, automatic: !account.characters[cid]?.activeProfileId, config: selected.cfg } : undefined;
    return { characterId: cid, before, after: b.rank, slots, changes, loses, recommendation };
  });
  const count = (f: (r: BuildRank) => boolean) => [entries.filter((e) => e.before && f(e.before)).length, entries.filter((e) => e.after && f(e.after)).length] as [number, number];
  return {
    entries,
    locked,
    skipped,
    counts: { a: count(reachesA), s: count(reachesS) },
    status: cancelled || ctx.isCancelled?.() ? 'cancelled' : searchLimited || finishedEarly ? 'time-limit' : combo.status,
    searches,
    notes,
  };
}
