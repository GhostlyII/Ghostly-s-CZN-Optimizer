/**
 * Fragment Analysis (the owner, 2026-10-25; plan in the vault note "CZN - Feature Fragment Analysis"):
 * every unequipped piece gets a verdict (Keep / Enhance / Spare / Discard) with its reasons. The test is
 * "could this piece ever get into some character's build, compared with what the player already owns?"
 *
 *  - Candidates: the characters any of whose build profiles (guides, the game's own Equip Recommended,
 *    the player's custom ones) use the piece's set.
 *  - Worth: the piece's potential for each candidate (potential.ts: now, average and best after the
 *    remaining upgrades, 0-100 against a perfect piece, with that character's stat weights).
 *  - The bar: the potential of the piece the candidate wears in that slot now (an empty slot: EMPTY_SLOT_BAR).
 *  - A candidate rejects the piece outright for a main stat none of their profiles lists (slots IV-VI), or
 *    by the owner's rule: a 3-line piece with only 1 goal sub-stat that is not one of their top two, a 4-line
 *    piece with only 1 goal sub-stat (none at all fails too).
 *
 * Discard only when no candidate could realistically use the piece (decided 2026-10-25): pieces that fit
 * characters who are not built or not owned are Spare. Locked, equipped and saved-build pieces, and pieces
 * the player tagged "keep", are never Discard.
 */
import type { GameData } from '../gameData';
import { profileMainStats } from '../optimizer/prepare';
import type { AccountDocument } from '../../persistence/schema';
import type { BuildProfile, Fragment, SlotId, StatId } from '../types';
import { accountStatModels, characterSetup } from './accountRanks';
import { gradePercent, type BuildTier } from './buildRank';
import { ratePiece, ratingContext, type RatingContext } from './pieceRating';
import { potentialScorer, simulateUpgrades, upgradeChance, type PiecePotential } from './potential';

export type Verdict = 'keep' | 'enhance' | 'spare' | 'discard';

export interface PieceAssessment {
  verdict: Verdict;
  /** Plain-language reasons, most important first. */
  reasons: string[];
  /** The character the piece suits best (highest average potential among the candidates), if any. */
  bestFor: string | null;
  /** Potential for bestFor: now, average and best after the remaining upgrades (0-100). */
  now: number;
  average: number;
  best: number;
  /** Characters whose builds use the piece's set. */
  candidates: string[];
  /** Characters the piece suits (average potential within 25% of the best, at least 3 listed when that many fit), best first; bestFor is the first. */
  suits: string[];
  /** Locked, equipped, in a saved build or tagged "keep": never marked in the game. */
  protected: boolean;
  /**
   * Enhancement Recommendation (phase 3): the chance, 0-1, that upgrading it fully beats the piece bestFor
   * wears in that slot, and the advice from it (stop below STOP_BELOW). Null when there is nothing to
   * decide: maxed, already better, or no owned character to compare with.
   */
  chance: number | null;
  advice: 'upgrade' | 'stop' | null;
  /**
   * Piece grade now (round 2, R2): the best rating among the characters whose builds use its set, on the same
   * F-SSS scale as the build grades (pieceRating.ts: 4 good rolls = A, 5 S, 6 SS, 7 SSS). Null when no
   * character uses the set.
   */
  grade: { label: string; percent: number; rank: BuildTier; modifier: '+' | '' } | null;
  /** The character that grade is for (the one the piece rates highest for), null without a grade. */
  gradeBy: string | null;
  /**
   * Likely grade at +5: the middle outcome of the remaining upgrades played out with the game's odds, and the
   * chance of ending at A or better. Null for a maxed piece or without a grade.
   */
  likely: { label: string; percent: number; chanceA: number } | null;
}

/** The build grade A, on the rating's percent scale. */
export const GRADE_A = 80;
/** Upgrade while the chance of ending at A or better is at least this (the overlay's Upgrade / Stop). */
export const UPGRADE_MIN_CHANCE_A = 0.25;
const gradeLabel = (percent: number) => {
  const g = gradePercent(percent);
  return `${g.rank.toUpperCase()}${g.modifier}`;
};

/** Below this chance of beating the piece worn now, upgrading is not worth it. */
export const STOP_BELOW = 0.25;

/** Tag a player puts on a piece to keep it whatever the assessment says. */
export const KEEP_TAG = 'keep';
/** The bar for a candidate's empty slot: a usable piece. */
export const EMPTY_SLOT_BAR = 50;
/** A character who is not built or not owned can use a piece whose best outcome reaches this. */
export const SPARE_MIN_BEST = 55;

type Source = Pick<AccountDocument, 'inventory' | 'characters' | 'customProfiles' | 'optimizerConfigs' | 'settings' | 'partners' | 'loadouts'>;

const DECORATED: Record<string, string> = { ideal: 'ideal', desire: 'desire', imagination: 'imagination' };

/** Sub-stats the character aims for, most important first: their active profile's sub-stat priority, else their stat weights. */
function goalSubstats(profile: BuildProfile | null, ranked: StatId[], perUnit: Partial<Record<StatId, number>>): StatId[] {
  const fromProfile = profile?.substats ? [...new Set(profile.substats.tiers.flatMap((t) => t.stats))] : [];
  return fromProfile.length ? fromProfile : ranked.filter((s) => (perUnit[s] ?? 0) > 0).slice(0, 4);
}

/** the owner's rule (2026-10-25). Returns why the piece fails it for this character, or null when it passes. */
export function goalRule(gd: GameData, f: Pick<Fragment, 'substats'>, goals: StatId[]): string | null {
  const lines = f.substats.length;
  const hits = f.substats.filter((s) => goals.includes(s.stat)).map((s) => s.stat);
  const name = (s: StatId) => gd.statById[s]?.label ?? s;
  if (hits.length === 0) return lines ? 'none of its sub-stats is a goal for' : null;
  if (hits.length > 1) return null;
  if (lines >= 4) return `only 1 goal sub-stat of 4 (${name(hits[0])}) for`;
  if (lines === 3 && !goals.slice(0, 2).includes(hits[0])) return `only 1 goal sub-stat of 3 (${name(hits[0])}, not a top-two) for`;
  return null;
}

export function assessInventory(gd: GameData, account: Source): Map<string, PieceAssessment> {
  const ids = gd.characters.map((c) => c.id);
  const models = accountStatModels(gd, account, ids);
  const scorers = new Map([...models].map(([cid, m]) => [cid, potentialScorer(gd, m)] as const));
  // No roster entered yet: judge as if every character were owned (as the Inventory page's potential does).
  const ownedIds = ids.filter((id) => account.characters[id]?.owned);
  const owned = new Set(ownedIds.length ? ownedIds : ids);
  const name = (cid: string) => gd.characterById[cid]?.name ?? cid;
  const statName = (s: StatId) => gd.statById[s]?.label ?? s;

  // Per character: every profile (for set demand and allowed main stats), the active one (for goals).
  const profilesOf = new Map<string, BuildProfile[]>();
  const goalsOf = new Map<string, StatId[]>();
  const ratingOf = new Map<string, RatingContext>();
  for (const cid of ids) {
    profilesOf.set(cid, [...(gd.profilesByCharacter[cid] ?? []), ...account.customProfiles.filter((p) => p.characterId === cid)]);
    const m = models.get(cid);
    if (m) {
      const profile = characterSetup(gd, account, cid).profile;
      goalsOf.set(cid, goalSubstats(profile, m.ranked, m.perUnit));
      ratingOf.set(cid, ratingContext(gd, m, profile));
    }
  }
  const demand = new Map<string, string[]>();
  for (const [cid, profiles] of profilesOf)
    for (const setId of new Set(profiles.flatMap((p) => p.setOptions.flatMap((o) => o.sets.map((s) => s.setId))))) demand.set(setId, [...(demand.get(setId) ?? []), cid]);
  const mainsAllowed = (cid: string, slot: SlotId): Set<StatId> | null => {
    if (!DECORATED[slot]) return null;
    const all = (profilesOf.get(cid) ?? []).flatMap((p) => profileMainStats(p, slot as 'ideal' | 'desire' | 'imagination'));
    return all.length ? new Set(all) : null;
  };

  // The bar: what each character wears in each slot now.
  const worn = new Map<string, Fragment>();
  for (const f of account.inventory) if (f.equippedBy) worn.set(`${f.equippedBy}|${f.slot}`, f);
  const barCache = new Map<string, number | null>();
  const bar = (cid: string, slot: SlotId): number | null => {
    const key = `${cid}|${slot}`;
    if (!barCache.has(key)) {
      const w = worn.get(key);
      const score = scorers.get(cid);
      barCache.set(key, !owned.has(cid) ? null : w && score ? score(w).now : EMPTY_SLOT_BAR);
    }
    return barCache.get(key)!;
  };
  const inLoadout = new Set(account.loadouts.flatMap((l) => Object.values(l.slots).filter((x): x is string => !!x)));

  const out = new Map<string, PieceAssessment>();
  for (const f of account.inventory) {
    const candidates = demand.get(f.setId) ?? [];
    const why: string[] = [];
    const prot = f.locked ? 'Locked' : f.equippedBy ? `Worn by ${name(f.equippedBy)}` : inLoadout.has(f.id) ? 'In a saved build' : f.tags.includes(KEEP_TAG) ? 'You tagged it "keep"' : null;

    type Fit = { cid: string; p: PiecePotential; bar: number | null; reject: string | null };
    const fits: Fit[] = [];
    for (const cid of candidates) {
      const score = scorers.get(cid);
      if (!score) continue;
      const allowed = mainsAllowed(cid, f.slot);
      const reject = allowed && !allowed.has(f.mainStat.stat) ? `${statName(f.mainStat.stat)} main stat is not in the builds of` : goalRule(gd, f, goalsOf.get(cid) ?? []);
      fits.push({ cid, p: score(f), bar: bar(cid, f.slot), reject });
    }
    const usable = fits.filter((x) => !x.reject);

    const better = usable.filter((x) => x.bar !== null && x.p.now >= x.bar);
    const worthLeveling = usable.filter((x) => x.bar !== null && x.p.upgradesLeft > 0 && x.p.average >= x.bar);
    const later = usable.filter((x) => (x.bar === null ? x.p.best >= SPARE_MIN_BEST : x.p.best >= x.bar));
    const list = (xs: Fit[], n = 3) => xs.slice(0, n).map((x) => name(x.cid)).join(', ') + (xs.length > n ? ` and ${xs.length - n} others` : '');
    const slotName = gd.slotById[f.slot]?.name ?? f.slot;

    let verdict: Verdict;
    // The character the verdict is about (best average among them), else the best candidate overall.
    const lead = (xs: Fit[]) => [...xs].sort((a, b) => b.p.average - a.p.average)[0];
    const top = lead(better) ?? lead(worthLeveling) ?? lead(later) ?? lead(usable) ?? lead(fits);
    const ranked = [...(usable.length ? usable : fits)].sort((a, b) => b.p.average - a.p.average);
    const suits = ranked.filter((x, i) => i < 3 || x.p.average >= ranked[0].p.average * 0.75).map((x) => x.cid);
    const base = { bestFor: top?.cid ?? null, now: top?.p.now ?? 0, average: top?.p.average ?? 0, best: top?.p.best ?? 0, candidates, suits };
    if (!candidates.length) {
      verdict = 'spare';
      why.push(`No build guide covers ${gd.setById[f.setId]?.name ?? f.setId} yet; kept as Spare until recommendations are available.`);
    } else if (better.length) {
      verdict = 'keep';
      why.push(`Better now than the ${slotName} piece of ${list(better)}.`);
    } else if (worthLeveling.length) {
      verdict = 'enhance';
      why.push(`Upgrading should beat the ${slotName} piece of ${list(worthLeveling)} (average ${Math.max(...worthLeveling.map((x) => x.p.average))} after ${worthLeveling[0].p.upgradesLeft} upgrade${worthLeveling[0].p.upgradesLeft === 1 ? '' : 's'}).`);
    } else if (later.length) {
      verdict = 'spare';
      const unbuilt = later.filter((x) => x.bar === null);
      why.push(unbuilt.length ? `Could serve ${list(unbuilt)} (not owned yet).` : `Only its best rolls would beat the ${slotName} piece of ${list(later)}.`);
    } else {
      verdict = 'discard';
      if (!candidates.length) why.push(`No character's builds use ${gd.setById[f.setId]?.name ?? f.setId}.`);
      else {
        const rejected = fits.filter((x) => x.reject);
        const byReason = new Map<string, string[]>();
        for (const x of rejected) byReason.set(x.reject!, [...(byReason.get(x.reject!) ?? []), name(x.cid)]);
        for (const [r, who] of byReason) why.push(`${r[0].toUpperCase()}${r.slice(1)} ${who.slice(0, 3).join(', ')}${who.length > 3 ? ` and ${who.length - 3} others` : ''}.`);
        const short = usable.filter((x) => x.bar !== null);
        if (short.length) why.push(`Even its best (${Math.max(...short.map((x) => x.p.best))}) stays under the ${slotName} piece of ${list(short)}.`);
        const unowned = usable.filter((x) => x.bar === null);
        if (unowned.length) why.push(`Even its best (${Math.max(...unowned.map((x) => x.p.best))}) is too low for ${list(unowned)} (not owned).`);
      }
    }
    if (prot) {
      if (verdict === 'discard') {
        verdict = 'keep';
        why.unshift(`${prot}, so it is kept (it would otherwise be a discard).`);
      } else why.push(`${prot}.`);
    }
    // Enhancement Recommendation: for a piece still to upgrade that is not better yet, the chance it gets there.
    let chance: number | null = null;
    if ((verdict === 'enhance' || verdict === 'spare') && top && top.bar !== null && top.p.upgradesLeft > 0) chance = upgradeChance(gd, scorers.get(top.cid)!, f, top.bar);
    const advice = chance === null ? null : chance >= STOP_BELOW ? 'upgrade' : 'stop';
    if (chance !== null) why.push(`${Math.round(chance * 100)}% chance that upgrading it fully beats ${name(top!.cid)}'s piece: ${advice === 'upgrade' ? 'worth upgrading' : 'not worth upgrading'}.`);
    // Grade now and likely at +5, for the characters who could use it (all candidates when none can).
    const graders = (usable.length ? usable : fits).map((x) => ({ cid: x.cid, ctx: ratingOf.get(x.cid) })).filter((g): g is { cid: string; ctx: RatingContext } => !!g.ctx);
    const rate = (subs: Fragment['substats']) => Math.max(0, ...graders.map((g) => ratePiece(gd, g.ctx, { ...f, substats: subs }).percent));
    const currentPercent = graders.length ? rate(f.substats) : null;
    const currentTier = currentPercent === null ? null : gradePercent(currentPercent);
    const grade = currentTier && currentPercent !== null ? {
      label: `${currentTier.rank.toUpperCase()}${currentTier.modifier}`,
      percent: Math.round(currentPercent),
      rank: currentTier.rank,
      modifier: currentTier.modifier,
    } : null;
    const gradeBy = graders.length ? [...graders].sort((a, b) => ratePiece(gd, b.ctx, f).percent - ratePiece(gd, a.ctx, f).percent)[0].cid : null;
    let likely: PieceAssessment['likely'] = null;
    const outcomes = grade ? simulateUpgrades(gd, f) : null;
    if (outcomes) {
      const finals = outcomes.map(rate).sort((x, y) => x - y);
      const mid = finals[Math.floor(finals.length / 2)];
      likely = { label: gradeLabel(mid), percent: Math.round(mid), chanceA: finals.filter((x) => x >= GRADE_A).length / finals.length };
    }
    out.set(f.id, { verdict, reasons: why, protected: !!prot, chance, advice, grade, gradeBy, likely, ...base });
  }
  return out;
}

/**
 * The grade of one piece for ONE character (run 3, 2026-11-22; the owner: the overlay's SSS+ was the best of everyone, not Adelheid's own D): the same rating
 * and grade ladder as PieceAssessment.grade, but for the named character whether or not their builds use the piece's set.
 */
export function rateForCharacter(gd: GameData, account: Source, f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity' | 'substats'>, cid: string): { label: string; percent: number } | null {
  const m = accountStatModels(gd, account, [cid]).get(cid);
  if (!m) return null;
  const r = ratePiece(gd, ratingContext(gd, m, characterSetup(gd, account, cid).profile), f);
  return { label: gradeLabel(r.percent), percent: Math.round(r.percent) };
}

/** Number of pieces per verdict. */
export function verdictCounts(a: Map<string, PieceAssessment>): Record<Verdict, number> {
  const c: Record<Verdict, number> = { keep: 0, enhance: 0, spare: 0, discard: 0 };
  for (const x of a.values()) c[x.verdict]++;
  return c;
}
