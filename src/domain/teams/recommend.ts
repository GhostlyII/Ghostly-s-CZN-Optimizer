import { TEAM_BUFFS } from '../calc/teamBuffs';
import type { GameData } from '../gameData';
import type { AttributeId, TeamDef, TeamRoleCategory } from '../types';
import { bossData } from './bosses';

/**
 * Team recommendations against enemy weaknesses, for the player's roster.
 *
 * Bosses are weak to one attribute or to all of them, so each selected weakness is a column. For a
 * column, a team needs a damage dealer (teams.json "damageDealers") of that attribute ("all": any):
 * the best-built one leads the team as its main DPS.
 *
 * Candidate teams:
 *  - Sproot's example teams (every member owned), best on the main DPS's own tab, higher on the tab
 *    better (Sproot lists them in order of preference);
 *  - Prydwen's teams (better tier better);
 *  - for a main DPS with a Sproot tab, a team built from that tab's role columns: the two owned
 *    characters that cover the most different roles (Draw, Buff/Debuff, AP, Shield, Sub DPS), best
 *    built first.
 *
 * Every candidate gets a score (TeamOption.score), compared strictly step by step: the main DPS's
 * place in Prydwen's DPS priority (active DPS, active DPS that also support, passive DPS), then how
 * recent the character is (newer first, the owner 2026-10-22), then how many of the guides' teams that
 * character leads, then the recommendation itself (Sproot's own tab in
 * his order > Sproot elsewhere > Prydwen by tier > built from roles); builds only break ties.
 * Without "no shared characters" a column lists the best team of each main DPS, then second-best
 * ones. With it, a single column is a set of teams that share no character; with several columns each
 * row is one team per column sharing no character (rows may reuse characters of other rows, but a
 * column never repeats a team). Both are found by branch and bound with a work limit.
 * the owner, 2026-10-29: "no repeats anywhere" (allDistinct) keeps one character set across every row and
 * column, filled row by row; locked cells stay as they are (their members are reserved), and "New
 * teams" skips teams already shown, so each cell offers the next team in the same ranking.
 */

export type Weakness = AttributeId | 'all';

export interface TeamQuery {
  weaknesses: Weakness[];
  /** Characters the player has. */
  owned: Set<string>;
  /** Build value of a character (percent of an S-rank build); 0 when not built. */
  value(characterId: string): number;
  /** Teams per weakness (no shared characters, one weakness) or rows (several weaknesses). */
  count: number;
  noShared: boolean;
  /** With noShared and several weaknesses: no character twice in any row or column. */
  allDistinct?: boolean;
  /** locked[r][c]: a team kept in that cell (null/undefined = search it). */
  locked?: (TeamOption | null | undefined)[][];
  /** skip[c]: team keys not to offer again in column c ("New teams"). */
  skip?: Set<string>[];
  /** Characters every suggested team must contain (1-2). A team that cannot is dropped; with none left, the teams with the most of them. Empty/absent = no change. */
  include?: string[];
}

export type TeamKind = 'sproot-own' | 'sproot' | 'prydwen' | 'game' | 'built';

/** A guide team's kind for its main DPS. 'game' (5.0.143): the game's own recommended boss teams. */
const kindOf = (team: TeamDef, main: string): TeamKind => (team.source === 'sproot-teams' ? (team.pages.includes(main) ? 'sproot-own' : 'sproot') : team.source === 'game-teams' ? 'game' : 'prydwen');

export interface MemberRole {
  characterId: string;
  /** Short role names, e.g. ["Main DPS"] or ["Buff/Debuff", "Draw"]. */
  roles: string[];
  /** The guide's own column names behind them, for a tooltip. */
  detail: string[];
}

/**
 * Where a party comes from (game round, 2026-12-05): the game's own boss recommendations (a boss party is NOT a general recommendation
 * for each member, so it is named by boss and phase) and the community lists that name the same members (credited).
 */
export interface TeamAttribution {
  game: { boss: string | null; phase: number | null }[];
  community: string[];
}
const COMMUNITY_NAME: Record<string, string> = { 'prydwen-teams': 'Prydwen', 'sproot-teams': 'Sproot' };
const memberKey = (members: readonly string[]) => [...members].sort().join('+');
const teamIndex = new WeakMap<readonly TeamDef[], Map<string, TeamDef[]>>();
/** Every listing of this member set in teams.json: the game's boss parties and the community teams, shown once with each attribution. */
export function attributionOf(gd: Pick<GameData, 'teams'>, members: readonly string[]): TeamAttribution {
  let idx = teamIndex.get(gd.teams);
  if (!idx) {
    idx = new Map();
    for (const t of gd.teams) {
      const k = memberKey(t.members);
      idx.set(k, [...(idx.get(k) ?? []), t]);
    }
    teamIndex.set(gd.teams, idx);
  }
  const list = idx.get(memberKey(members)) ?? [];
  const game = list.filter((t) => t.source === 'game-teams').map((t) => ({ boss: bossData.bosses.find((b) => b.id === t.bossId)?.name ?? null, phase: t.phase ?? null }));
  const community = [...new Set(list.filter((t) => t.source !== 'game-teams').map((t) => COMMUNITY_NAME[t.source] ?? t.source))];
  return { game, community };
}
/** The two lines a team card shows under the team: where it comes from, and the community credit. */
export function teamSourceLines(att: TeamAttribution, kind: TeamKind): { lead: string; credit: string | null } {
  if (att.game.length) {
    const parts = att.game.map((g) => [g.boss, g.phase ? `phase ${g.phase}` : null].filter(Boolean).join(' '));
    return { lead: ['Game recommendation', ...parts.filter(Boolean)].join(' · '), credit: att.community.length ? `Also listed by ${att.community.join(' and ')}` : null };
  }
  if (kind === 'built' || !att.community.length) return { lead: 'Built from recommended roles', credit: null };
  return { lead: 'Community alternative', credit: `Credit: ${att.community.join(' and ')}` };
}

export interface TeamOption {
  key: string;
  members: string[];
  main: string;
  kind: TeamKind;
  /** The guide team it comes from (none for a team built from roles). */
  team: TeamDef | null;
  /** The game boss parties and community lists that name this party. */
  attribution: TeamAttribution;
  score: number;
  /** Sum of the members' build values. */
  value: number;
  /** Generated teams only: how well the teammates fit the main DPS (higher first). */
  fit?: number;
  roles: MemberRole[];
}

export interface TeamResult {
  weaknesses: Weakness[];
  /** rows[r][c]: the team for weakness c in row r (null = no team possible). */
  rows: (TeamOption | null)[][];
  /** False when the no-shared-characters search hit its work limit (best found, not proven). */
  proven: boolean;
}

const ROLE_NAME: Record<TeamRoleCategory, string> = { dps: 'DPS', subdps: 'Sub DPS', draw: 'Draw', buff: 'Buff/Debuff', ap: 'AP', shield: 'Shield', heal: 'Heal', other: '' };
const SUPPORT_ROLES: TeamRoleCategory[] = ['subdps', 'buff', 'draw', 'ap', 'shield', 'heal'];
/**
 * Score weights, each step larger than everything below it can add: DPS priority tier, then guide
 * teams led (at most a few dozen), then the recommendation (kindBonus, 0-100), then builds (a few points).
 */
const TIER_STEP = 10_000_000;
/** Newer characters first (the owner, 2026-10-22): above guide teams led, below the DPS priority tier. */
const NEW_STEP = 5_000_000;
const LEAD_STEP = 10_000;
const KIND_STEP = 10;
/** Role tags shown per member. */
const MAX_ROLES = 3;
/** Candidates kept per column for the no-shared search. */
const MAX_CANDIDATES = 36;
export const UNIQUE_SEARCH_LIMIT = 200_000;

export const tierValue = (tier: string | null) => (tier ? Number(tier.replace(/^T/, '')) : 0);
const keyOf = (members: string[]) => [...members].sort().join('+');

export function isDamageDealer(gd: GameData, characterId: string): boolean {
  return gd.damageDealers.includes(characterId);
}

const recencyCache = new WeakMap<GameData, Map<string, number>>();

/**
 * How recent a character is, 0 (oldest) to 1 (newest), from the game's own ids: new combatants get higher
 * ids (the owner, 2026-10-22: "the higher the number, the more recent"), so newer characters are recommended first.
 */
export function recency(gd: GameData, characterId: string): number {
  let ranks = recencyCache.get(gd);
  if (!ranks) {
    const ids = gd.characters.map((c) => ({ id: c.id, gid: gd.assets.characters[c.id]?.gameId ?? 0 })).sort((a, b) => a.gid - b.gid);
    ranks = new Map(ids.map((x, i) => [x.id, ids.length > 1 ? i / (ids.length - 1) : 1]));
    recencyCache.set(gd, ranks);
  }
  return ranks.get(characterId) ?? 0;
}

const leadsCache = new WeakMap<GameData, Map<string, number>>();

/** How many of the guides' teams (Sproot and Prydwen) list this character first, as their damage dealer. */
export function guideLeads(gd: GameData, characterId: string): number {
  let counts = leadsCache.get(gd);
  if (!counts) {
    counts = new Map();
    for (const t of gd.teams) if (t.members[0]) counts.set(t.members[0], (counts.get(t.members[0]) ?? 0) + 1);
    leadsCache.set(gd, counts);
  }
  return counts.get(characterId) ?? 0;
}

/** The team's main DPS for a weakness: its damage dealer of that attribute, highest in the guides' priority. */
export function mainDps(gd: GameData, members: string[], w: Weakness, value: (id: string) => number): string | null {
  const fits = members.filter((m) => isDamageDealer(gd, m) && (w === 'all' || gd.characterById[m]?.attribute === w));
  // Prydwen's priority (active DPS, then active DPS that also support, then passive DPS), then how recent
  // the character is (newer first), then how many guide teams they lead; build only breaks ties.
  const tier = (id: string) => gd.mainDpsTier[id] ?? 3;
  fits.sort((a, b) => tier(a) - tier(b) || recency(gd, b) - recency(gd, a) || guideLeads(gd, b) - guideLeads(gd, a) || value(b) - value(a) || a.localeCompare(b));
  return fits[0] ?? null;
}

/**
 * Each member's role in a team led by `main`, from the guide's role columns: those on the main DPS's
 * tab and the team's own tabs; when they name nothing, the member's most frequent roles on any tab.
 */
export function memberRoles(gd: GameData, members: string[], main: string, tabs: string[]): MemberRole[] {
  const near = [...new Set([main, ...tabs])];
  return members.map((m) => {
    if (m === main) return { characterId: m, roles: ['Main DPS'], detail: [] };
    const cat = (c: TeamRoleCategory): TeamRoleCategory => (c === 'dps' ? 'subdps' : c);
    const local = near.flatMap((t) => (gd.teamRoles[t] ?? []).filter((col) => col.members.includes(m)));
    // Sproot's columns for this team first, then Prydwen's support roles, then Sproot's columns anywhere.
    let cats = SUPPORT_ROLES.filter((c) => local.some((col) => cat(col.category) === c));
    for (const c of gd.supportRoles[m] ?? []) if (!cats.includes(c)) cats.push(c);
    for (const c of SUPPORT_ROLES.filter((x) => unitCats(gd, m).has(x))) if (!cats.includes(c)) cats.push(c);
    if (!cats.length) {
      const counts = new Map<TeamRoleCategory, number>();
      for (const cols of Object.values(gd.teamRoles)) for (const col of cols) if (col.members.includes(m)) counts.set(cat(col.category), (counts.get(cat(col.category)) ?? 0) + 1);
      cats = SUPPORT_ROLES.filter((c) => counts.has(c)).sort((a, b) => counts.get(b)! - counts.get(a)!);
    }
    // A damage dealer next to the main DPS is a Sub DPS; one that can also support lists that first.
    if (isDamageDealer(gd, m) && !cats.includes('subdps')) cats = gd.supportRoles[m] ? [...cats, 'subdps'] : ['subdps', ...cats];
    const shown = cats.slice(0, MAX_ROLES);
    return { characterId: m, roles: shown.length ? shown.map((c) => ROLE_NAME[c]) : ['Support'], detail: [...new Set(local.map((col) => col.label))] };
  });
}

function kindBonus(kind: TeamKind, team: TeamDef | null, main: string): number {
  if (kind === 'sproot-own') return 100 - 5 * Math.min(12, team?.ranks?.[main] ?? team?.rank ?? 0);
  if (kind === 'sproot') return 70 - 5 * Math.min(12, team?.rank ?? 0);
  // A Prydwen team without a tier (copied from a page that shows none) ranks after every tiered one.
  if (kind === 'prydwen') return team?.tier ? 60 - 15 * tierValue(team.tier) : 5;
  // The game's own recommended team for a current boss (the owner, 2026-12-02; game first since 2026-12-05): above every community team.
  if (kind === 'game') return 110;
  return 0;
}

function option(gd: GameData, q: TeamQuery, members: string[], main: string, kind: TeamKind, team: TeamDef | null): TeamOption {
  const value = members.reduce((s, m) => s + q.value(m), 0);
  return {
    key: keyOf(members),
    members: [main, ...members.filter((m) => m !== main)],
    main,
    kind,
    team,
    attribution: attributionOf(gd, members),
    // Strictly in steps: Prydwen's DPS priority (an active DPS before one that also supports, before a
    // passive DPS), then guide teams led, then the recommendation (Sproot's order, then Prydwen, then
    // built from roles); builds only break ties (main DPS first, then teammates).
    score:
      // Characters the owner ranks last (Kayron) lead teams only after every other team.
      (gd.lastPriority.includes(main) ? -10 * TIER_STEP : 0) +
      TIER_STEP * (3 - (gd.mainDpsTier[main] ?? 3)) +
      NEW_STEP * recency(gd, main) +
      LEAD_STEP * guideLeads(gd, main) +
      KIND_STEP * kindBonus(kind, team, main) +
      0.05 * q.value(main) +
      0.01 * (value - q.value(main)),
    value,
    roles: memberRoles(gd, [main, ...members.filter((m) => m !== main)], main, team?.pages ?? []),
  };
}

/** A team for `main` from its Sproot tab's role columns: two owned teammates covering the most roles. */
function builtTeam(gd: GameData, q: TeamQuery, main: string): TeamOption | null {
  const cols = gd.teamRoles[main];
  if (!cols?.length) return null;
  const catsOf = new Map<string, Set<TeamRoleCategory>>();
  for (const col of cols) {
    const cat = col.category === 'dps' ? 'subdps' : col.category;
    if (!SUPPORT_ROLES.includes(cat)) continue;
    for (const m of col.members) if (m !== main && q.owned.has(m)) (catsOf.get(m) ?? catsOf.set(m, new Set()).get(m)!).add(cat);
  }
  const pool = [...catsOf.keys()];
  let best: { pair: [string, string]; score: number } | null = null;
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++) {
      const covered = new Set([...catsOf.get(pool[i])!, ...catsOf.get(pool[j])!]);
      const score = 60 * covered.size + 0.15 * (q.value(pool[i]) + q.value(pool[j]));
      if (!best || score > best.score) best = { pair: [pool[i], pool[j]], score };
    }
  return best ? option(gd, q, [main, ...best.pair], main, 'built', null) : null;
}


/** Sproot's unit-purpose columns (sproot-unit-roles.json) as support groups. */
const UNIT_SUPPORT: Record<string, TeamRoleCategory> = {
  Draw: 'draw', 'Clog Draw': 'draw', 'Discard Sup': 'draw',
  'AP/Discounts': 'ap', 'Divine AP': 'ap',
  Healing: 'heal',
  'Small Shield': 'shield', 'Large Shield': 'shield',
  Moral: 'buff', 'Moral EQ': 'buff', 'Nuke Buffer': 'buff', 'Basic Buffer': 'buff', Vulnerable: 'buff', 'Neg Fort': 'buff',
  'Retain Sup': 'buff', Attunement: 'buff', Inspiration: 'buff', InstinctWeak: 'buff', PassionWeak: 'buff', 'Extra Hit': 'buff',
};
/** A damage dealer's column -> the support column made for it (Sproot's pairs). */
const UNIT_PAIRS: Record<string, string[]> = {
  'Nuke DPS': ['Nuke Buffer'], 'Basic DPS': ['Basic Buffer'], 'Retain DPS': ['Retain Sup'], 'Discard DPS': ['Discard Sup'],
  'MultiHit DPS': ['Extra Hit', 'Vulnerable'], 'Extra Hit DPS': ['Extra Hit'], 'Extra Atk DPS': ['Vulnerable'], 'Create DPS': ['Vulnerable'],
  'Def Dmg DPS': ['Small Shield', 'Large Shield'], CounterAttack: ['Small Shield', 'Large Shield'], Moral: ['Moral EQ'],
};
const WEAKNESS_BUFF: Partial<Record<string, string>> = { instinct: 'InstinctWeak', passion: 'PassionWeak' };
/** What a team wants around its main DPS. */
const NEEDS: TeamRoleCategory[] = ['draw', 'ap', 'buff'];

function unitCats(gd: GameData, id: string): Set<TeamRoleCategory> {
  const out = new Set<TeamRoleCategory>();
  for (const col of gd.unitRoles[id] ?? []) if (UNIT_SUPPORT[col]) out.add(UNIT_SUPPORT[col]);
  for (const c of gd.supportRoles[id] ?? []) out.add(c);
  return out;
}

/** How many guide teams list these two together. */
function together(gd: GameData, a: string, b: string): number {
  return gd.teams.filter((t) => t.members.includes(a) && t.members.includes(b)).length;
}

/** How well one teammate suits `main`: Prydwen's named partners, the guides' pairings, Sproot's matching support columns. */
function mateFit(gd: GameData, main: string, mate: string): number {
  let s = 0;
  if (gd.synergies[main]?.includes(mate) || gd.synergies[mate]?.includes(main)) s += 40;
  s += 10 * Math.min(4, together(gd, main, mate));
  const mateCols = new Set(gd.unitRoles[mate] ?? []);
  for (const col of gd.unitRoles[main] ?? []) for (const want of UNIT_PAIRS[col] ?? []) if (mateCols.has(want)) s += 20;
  const weak = WEAKNESS_BUFF[gd.characterById[main]?.attribute ?? ''];
  if (weak && mateCols.has(weak)) s += 20;
  // Prydwen's reviews: what the main's kit needs that this teammate gives (review-kits.json), and what it avoids
  // (Rin's stance ends when an ally plays an Attack Card).
  const kit = gd.kits[main];
  const gives = gd.kits[mate]?.gives ?? [];
  if (kit) {
    s += 15 * kit.needs.filter((t) => gives.includes(t)).length;
    s -= 30 * kit.avoid.filter((t) => gives.includes(t)).length;
  }
  // A pure damage dealer can fill a slot as sub-DPS, but supports come first.
  if (isDamageDealer(gd, mate) && unitCats(gd, mate).size === 0) s -= 25;
  return s;
}

/**
 * More teams for `main` beyond the guides' own: two owned teammates that together cover Draw, AP, sustain
 * (heal or shield) and a buff, preferring Prydwen's named partners, pairs the guides already use, and
 * Sproot's support columns made for this kind of damage dealer. `mustInclude` keeps one member fixed.
 */
export function generatedTeams(gd: GameData, q: TeamQuery, main: string, max: number, mustInclude?: string | string[]): TeamOption[] {
  const need = (mustInclude === undefined ? [] : Array.isArray(mustInclude) ? mustInclude : [mustInclude]).filter((id) => id !== main);
  if (need.length > 2) return [];
  const pool = [...q.owned].filter((id) => id !== main && gd.characterById[id]);
  const fit = new Map(pool.map((id) => [id, mateFit(gd, main, id)]));
  const pairs: { pair: [string, string]; score: number }[] = [];
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++) {
      const [a, b] = [pool[i], pool[j]];
      if (need.some((n) => a !== n && b !== n)) continue;
      const cats = new Set([...unitCats(gd, a), ...unitCats(gd, b)]);
      const covered = NEEDS.filter((c) => cats.has(c)).length + (cats.has('heal') || cats.has('shield') ? 1 : 0);
      const score = 35 * covered + fit.get(a)! + fit.get(b)! + 0.1 * (q.value(a) + q.value(b));
      pairs.push({ pair: [a, b], score });
    }
  pairs.sort((x, y) => y.score - x.score || x.pair.join().localeCompare(y.pair.join()));
  return pairs.slice(0, max).map((p) => ({ ...option(gd, q, [main, ...p.pair], main, 'built', null), fit: p.score }));
}

/** How many of `include` a team has. */
export const includeCount = (o: Pick<TeamOption, 'members'>, include: readonly string[]) => include.filter((id) => o.members.includes(id)).length;

/**
 * Keeps the teams that contain every `include` character; when none does, the teams with the most of them (never none-of-them: with no team
 * having any, nothing is left). Order is kept. No include = the list as it was.
 */
export function applyInclude<T extends Pick<TeamOption, 'members'>>(options: T[], include: readonly string[] | undefined): T[] {
  if (!include?.length) return options;
  const best = Math.max(0, ...options.map((o) => includeCount(o, include)));
  return best === 0 ? [] : options.filter((o) => includeCount(o, include) === best);
}

/** True when a team has every include character (or there are none to have). */
export const hasAllIncluded = (o: Pick<TeamOption, 'members'>, include: readonly string[] | undefined) => !include?.length || includeCount(o, include) === include.length;

/** Every candidate team for one weakness, best first (one per member set). */
export function teamOptions(gd: GameData, q: TeamQuery, w: Weakness): TeamOption[] {
  const out = new Map<string, TeamOption>();
  const add = (o: TeamOption | null) => {
    if (!o) return;
    const prev = out.get(o.key);
    if (!prev || o.score > prev.score) out.set(o.key, o);
  };
  for (const team of gd.teams) {
    if (!team.members.every((m) => q.owned.has(m))) continue;
    const main = mainDps(gd, team.members, w, q.value);
    if (!main) continue;
    const kind = kindOf(team, main);
    add(option(gd, q, team.members, main, kind, team));
  }
  for (const id of q.owned) {
    if (!isDamageDealer(gd, id) || !(w === 'all' || gd.characterById[id]?.attribute === w)) continue;
    add(builtTeam(gd, q, id));
    // A few generated alternatives per damage dealer, after the guides' own.
    for (const o of generatedTeams(gd, q, id, 2)) add(o);
    if (q.include?.length) for (const o of generatedTeams(gd, q, id, 2, q.include)) add(o);
  }
  return applyInclude([...out.values()].sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)), q.include);
}

/** The best `count` options, the best team of each main DPS first. */
function spread(options: TeamOption[], count: number): TeamOption[] {
  const firsts: TeamOption[] = [];
  const rest: TeamOption[] = [];
  const mains = new Set<string>();
  for (const o of options) (mains.has(o.main) ? rest : (mains.add(o.main), firsts)).push(o);
  return [...firsts, ...rest].slice(0, count);
}

export function recommendTeams(gd: GameData, q: TeamQuery): TeamResult {
  const lockAt = (r: number, c: number) => q.locked?.[r]?.[c] ?? null;
  const lockedKeys = q.weaknesses.map((_, c) => new Set(Array.from({ length: q.count }, (_, r) => lockAt(r, c)?.key).filter(Boolean) as string[]));
  const cols = q.weaknesses.map((w, c) => teamOptions(gd, q, w).filter((o) => !q.skip?.[c]?.has(o.key) && !lockedKeys[c].has(o.key)));
  const rows: (TeamOption | null)[][] = Array.from({ length: q.count }, (_, r) => q.weaknesses.map((_, c) => lockAt(r, c)));
  const open = (c: number) => rows.flatMap((row, r) => row[c] ? [] : [r]);
  if (!q.noShared) {
    cols.forEach((o, c) => {
      const list = spread(o, q.count);
      open(c).forEach((r, i) => (rows[r][c] = list[i] ?? null));
    });
    return { weaknesses: q.weaknesses, rows, proven: true };
  }
  const membersOf = (ts: (TeamOption | null)[]) => new Set(ts.flatMap((t) => t?.members ?? []));
  if (cols.length === 1) {
    const free = open(0);
    const { teams, proven } = disjointSet(spread(cols[0], MAX_CANDIDATES), free.length, membersOf(rows.map((row) => row[0])));
    free.forEach((r, i) => (rows[r][0] = teams[i] ?? null));
    return { weaknesses: q.weaknesses, rows, proven };
  }
  // Several weaknesses: row by row, one team per column, no character twice in a row (or anywhere,
  // with allDistinct); a column never repeats a team from an earlier row.
  const usedInCol = cols.map(() => new Set<string>());
  const usedAll = q.allDistinct ? membersOf(rows.flat()) : new Set<string>();
  let proven = true;
  for (let r = 0; r < q.count; r++) {
    const taken = q.allDistinct ? usedAll : membersOf(rows[r]);
    const cands = cols.map((c, i) => (rows[r][i] ? [] : spread(c.filter((o) => !usedInCol[i].has(o.key)), MAX_CANDIDATES)));
    const { row, proven: p } = disjointRow(cands, taken);
    proven &&= p;
    row.forEach((t, i) => {
      if (!t) return;
      rows[r][i] = t;
      usedInCol[i].add(t.key);
      if (q.allDistinct) t.members.forEach((m) => usedAll.add(m));
    });
  }
  return { weaknesses: q.weaknesses, rows, proven };
}

type Score = [number, number];
const better = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1];

/** Up to `count` options sharing no character: as many as possible, then the highest total score. */
export function disjointSet(options: TeamOption[], count: number, taken: ReadonlySet<string> = new Set()): { teams: TeamOption[]; proven: boolean } {
  let best: TeamOption[] = [];
  let bestScore: Score = [0, 0];
  const chosen: TeamOption[] = [];
  const used = new Set<string>(taken);
  let steps = 0;
  let stopped = false;
  const walk = (from: number, total: number) => {
    if (++steps > UNIQUE_SEARCH_LIMIT) return void (stopped = true);
    const s: Score = [chosen.length, total];
    if (better(s, bestScore) > 0) {
      best = [...chosen];
      bestScore = s;
    }
    if (chosen.length === count) return;
    // Bound: the best remaining options that don't clash with the chosen ones.
    const left = options.slice(from).filter((o) => !o.members.some((m) => used.has(m)));
    const add = Math.min(count - chosen.length, left.length);
    const top = left.map((o) => o.score).sort((a, b) => b - a).slice(0, add).reduce((a, b) => a + b, 0);
    if (better([chosen.length + add, total + top], bestScore) <= 0) return;
    for (let i = from; i < options.length && !stopped; i++) {
      const o = options[i];
      if (o.members.some((m) => used.has(m))) continue;
      chosen.push(o);
      o.members.forEach((m) => used.add(m));
      walk(i + 1, total + o.score);
      chosen.pop();
      o.members.forEach((m) => used.delete(m));
    }
  };
  walk(0, 0);
  return { teams: best.sort((a, b) => b.score - a.score), proven: !stopped };
}

/** One option per column (or none), sharing no character: most columns filled, then highest total. */
export function disjointRow(cols: TeamOption[][], taken: ReadonlySet<string> = new Set()): { row: (TeamOption | null)[]; proven: boolean } {
  let best: (TeamOption | null)[] = cols.map(() => null);
  let bestScore: Score = [0, 0];
  const pick: (TeamOption | null)[] = cols.map(() => null);
  const used = new Set<string>(taken);
  const maxOf = cols.map((c) => Math.max(0, ...c.map((o) => o.score)));
  let steps = 0;
  let stopped = false;
  const walk = (c: number, filled: number, total: number) => {
    if (++steps > UNIQUE_SEARCH_LIMIT) return void (stopped = true);
    if (c === cols.length) {
      if (better([filled, total], bestScore) > 0) {
        best = [...pick];
        bestScore = [filled, total];
      }
      return;
    }
    const restFill = cols.slice(c).filter((x) => x.length).length;
    const restMax = maxOf.slice(c).reduce((a, b) => a + b, 0);
    if (better([filled + restFill, total + restMax], bestScore) <= 0) return;
    for (const o of cols[c]) {
      if (stopped) return;
      if (o.members.some((m) => used.has(m))) continue;
      pick[c] = o;
      o.members.forEach((m) => used.add(m));
      walk(c + 1, filled + 1, total + o.score);
      o.members.forEach((m) => used.delete(m));
      pick[c] = null;
    }
    walk(c + 1, filled, total);
  };
  walk(0, 0, 0);
  return { row: best, proven: !stopped };
}


/** Recommendation order for one character's teams: the game's own boss parties first, then the community's (Sproot's, then Prydwen's), then built from roles. */
const KIND_ORDER: Record<TeamKind, number> = { game: -1, 'sproot-own': 0, sproot: 1, prydwen: 2, built: 3 };

/**
 * "Find best teams for: X": the guides' teams that include this character (Sproot's first, in his
 * order, then Prydwen's by tier), then, for a damage dealer, the team built from their role columns.
 * Teammates must be owned; the character itself need not be. Builds only break ties.
 */
export function teamsFor(gd: GameData, characterId: string, owned: Set<string>, value: (id: string) => number, count: number, include: string[] = []): TeamOption[] {
  const q: TeamQuery = { weaknesses: ['all'], owned: new Set([...owned, characterId, ...include]), value, count, noShared: false };
  const out = new Map<string, TeamOption>();
  for (const team of gd.teams) {
    if (!team.members.includes(characterId) || !team.members.every((m) => q.owned.has(m))) continue;
    const main = isDamageDealer(gd, characterId) ? characterId : mainDps(gd, team.members, 'all', value);
    if (!main) continue;
    const kind = kindOf(team, main);
    const o = option(gd, q, team.members, main, kind, team);
    const prev = out.get(o.key);
    if (!prev || KIND_ORDER[o.kind] < KIND_ORDER[prev.kind] || (o.kind === prev.kind && kindBonus(o.kind, o.team, o.main) > kindBonus(prev.kind, prev.team, prev.main))) out.set(o.key, o);
  }
  if (isDamageDealer(gd, characterId)) {
    const built = builtTeam(gd, q, characterId);
    if (built && !out.has(built.key)) out.set(built.key, built);
  }
  // Include characters: teams with them too (this character as main DPS, or a support next to the damage dealers it suits best).
  if (include.length) {
    const want = [characterId, ...include];
    const gen = isDamageDealer(gd, characterId)
      ? generatedTeams(gd, q, characterId, count * 2, include)
      : [...q.owned].filter((id) => id !== characterId && isDamageDealer(gd, id)).flatMap((d) => generatedTeams(gd, q, d, 2, want));
    for (const o of gen) if (!out.has(o.key)) out.set(o.key, o);
  }
  // Not enough guide teams: generated ones (this character as main DPS, or a support next to the damage
  // dealers it suits best).
  if (out.size < count) {
    const gen = isDamageDealer(gd, characterId)
      ? generatedTeams(gd, q, characterId, count * 2)
      : [...q.owned]
          .filter((id) => id !== characterId && isDamageDealer(gd, id))
          .flatMap((d) => generatedTeams(gd, q, d, 1, characterId))
          .sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0));
    for (const o of gen) if (out.size < count && !out.has(o.key)) out.set(o.key, o);
  }
  const sorted = [...out.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || kindBonus(b.kind, b.team, b.main) - kindBonus(a.kind, a.team, a.main) || (b.fit ?? 0) - (a.fit ?? 0) || b.value - a.value || a.key.localeCompare(b.key));
  return applyInclude(sorted, include).slice(0, count);
}

/**
 * "All Attributes" for one character (the owner, 2026-11-27): the character's teams grouped by the attribute of the team's Main DPS, one team per
 * attribute where possible. With a weakness picked, only those attributes (up to `perAttribute` teams each); the weakness stays primary.
 */
export function teamsForByAttribute(gd: GameData, characterId: string, owned: Set<string>, value: (id: string) => number, attributes: AttributeId[] | null, perAttribute = 1, include: string[] = []): { attribute: AttributeId; teams: TeamOption[] }[] {
  const all = teamsFor(gd, characterId, owned, value, 60, include);
  const order = (attributes && attributes.length ? attributes : (gd.attributes.map((a) => a.id) as AttributeId[]));
  const out: { attribute: AttributeId; teams: TeamOption[] }[] = [];
  for (const a of order) {
    // The character as Main DPS first, then teams where they are the Sub DPS, then the other guide teams that include them (stable within each step).
    const rank = (t: TeamOption) => (t.main === characterId ? 0 : t.roles.find((m) => m.characterId === characterId)?.roles.some((r) => /sub/i.test(r)) ? 1 : 2);
    const ranked = all.filter((t) => gd.characterById[t.main]?.attribute === a).map((t, i) => ({ t, i })).sort((x, y) => rank(x.t) - rank(y.t) || x.i - y.i).map((x) => x.t);
    // The first team is the best one; each alternative is the next best that shares the fewest teammates with the teams already picked (a different
    // team where the roster allows; a repeat only when nothing more different exists). Ties keep the ranking above.
    const teams: TeamOption[] = [];
    const left = [...ranked];
    while (teams.length < perAttribute && left.length) {
      const shared = (t: TeamOption) => t.members.filter((m) => m !== characterId && teams.some((p) => p.members.includes(m))).length;
      let best = 0;
      if (teams.length) for (let k = 1; k < left.length; k++) if (shared(left[k]) < shared(left[best])) best = k;
      teams.push(left.splice(best, 1)[0]);
    }
    if (teams.length) out.push({ attribute: a, teams });
  }
  return out;
}

/**
 * Whether a support suits teams of every Main DPS attribute or is tied to certain ones. The game data carries no attribute field for supports,
 * so this is inferred from the team buffs in team-buffs.json: an effect on every ally = general, only effects on one attribute = specialised,
 * nothing recorded = unknown. Shown with the word "inferred".
 */
export function supportBreadth(characterId: string): 'general' | 'specialised' | 'unknown' {
  const mine = TEAM_BUFFS.filter((b) => b.characterId === characterId && b.counted === 'team');
  if (mine.some((b) => b.to === 'allies')) return 'general';
  if (mine.some((b) => b.to === 'attribute')) return 'specialised';
  return 'unknown';
}
