import statTablesJson from '@data/game/stat-tables.json';
import type { GameData } from '../gameData';
import type { Fragment, RarityId, RollRange, StatId } from '../types';

/**
 * 5.0.137 exact mean roll: the mean of one roll's published range (min..max in equal steps, equal chance per step).
 * Cleaned only of floating-point noise (1e-9), never rounded to the step. The one table behind piece grades and guide scores.
 */
export function meanRollOf(range: Pick<RollRange, 'min' | 'max'>): number {
  return Math.round(((range.min + range.max) / 2) * 1e9) / 1e9;
}

/** Mean legendary roll of a sub-stat from the game's stat table (0 for stats that are not sub-stats). */
export function meanRoll(stat: StatId): number {
  const r = (statTablesJson.substatRolls.values as Record<string, Record<string, RollRange> | undefined>)[stat]?.legendary;
  return r ? meanRollOf(r) : 0;
}

/**
 * Max number of rolls a single sub-stat can have: its first roll plus every upgrade that does not have to add a new line.
 * Max levels come from rarities.json (Uncommon +3, Rare +4, Legendary +5, the same as the owner's values). A Legendary that
 * starts with 4 lines can put all its upgrades on one line.
 */
export function maxRollsPerSubstat(gd: GameData, rarity: RarityId): number {
  const r = gd.rarityById[rarity];
  const hi = initialSubstatRange(gd, rarity)[1];
  return Math.max(1, 1 + r.maxLevel - (r.maxSubstats - hi));
}

/**
 * Sub-stat lines a fragment can start with, [fewest, most], per rarity: the ONE place to change this rule.
 * Stove's official "Memory Fragment Upgrade Probabilities" page (11/11): Uncommon 1, Rare 2, Legendary 3 (crafted Legendaries
 * are fixed at 3); confirmed by the owner 2026-12-03. Every fragment starts with exactly that many lines; each upgrade adds one until 4.
 * The game tables (item_piece fix_1..4 slots) agree: Legendary has 3 starting slots.
 */
export const INITIAL_LINES: Record<RarityId, [number, number]> = {
  uncommon: [1, 1],
  rare: [2, 2],
  legendary: [3, 3],
};

export function initialSubstatRange(_gd: GameData, rarity: RarityId): [number, number] {
  return INITIAL_LINES[rarity];
}

/** Lowest and highest number of lines a fragment can have at a level (each upgrade adds a line until there are 4). */
export function substatCountRange(gd: GameData, rarity: RarityId, level: number): [number, number] {
  const r = gd.rarityById[rarity];
  const [lo, hi] = initialSubstatRange(gd, rarity);
  return [Math.min(r.maxSubstats, lo + level), Math.min(r.maxSubstats, hi + level)];
}

/** Number of sub-stats a fragment usually has at a given level (each level adds one until there are 4). */
export function expectedSubstatCount(gd: GameData, rarity: RarityId, level: number): number {
  return substatCountRange(gd, rarity, level)[0];
}

/** Usual total sub-stat rolls at a given level: starting sub-stats + one per level. */
export function expectedTotalRolls(gd: GameData, rarity: RarityId, level: number): number {
  return gd.rarityById[rarity].startingSubstats + level;
}

/**
 * Roll totals a piece with `lines` sub-stat lines can have at a level: initial lines (within the rarity's range) plus
 * one roll per upgrade, where the first upgrades add lines until there are 4 and the rest add a roll to an existing line.
 */
export function allowedRollTotals(gd: GameData, rarity: RarityId, level: number, lines: number): number[] {
  const max = gd.rarityById[rarity].maxSubstats;
  const [lo, hi] = initialSubstatRange(gd, rarity);
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) if (Math.min(max, i + level) === lines) out.push(i + level);
  return out;
}

function units(value: number, step: number): number {
  return Math.round(value / step);
}

/** Roll counts k for which `value` is reachable as the sum of k rolls of this stat. */
export function possibleRollCounts(gd: GameData, stat: StatId, rarity: RarityId, value: number): number[] {
  const roll = gd.substatRolls[stat]?.[rarity];
  if (!roll) return [];
  const vU = units(value, roll.step);
  const minU = units(roll.min, roll.step);
  const maxU = units(roll.max, roll.step);
  // Values in game are shown on the published grid (whole numbers or 0.1%); anything else is a typo.
  if (Math.abs(vU * roll.step - value) > 1e-6) return [];
  const out: number[] = [];
  for (let k = 1; k <= maxRollsPerSubstat(gd, rarity); k++) {
    if (k * minU <= vU && vU <= k * maxU) out.push(k);
  }
  return out;
}

function fmtStat(gd: GameData, stat: StatId, v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return gd.statById[stat]?.percent ? `${r}%` : `${r}`;
}

/** Lowest and highest total that `n` rolls of this stat can add up to (null for stats without a roll table). */
export function rollSumBounds(gd: GameData, stat: StatId, rarity: RarityId, n: number): { min: number; max: number } | null {
  const roll = gd.substatRolls[stat]?.[rarity];
  if (!roll) return null;
  const f = 1e6;
  return { min: Math.round(n * roll.min * f) / f, max: Math.round(n * roll.max * f) / f };
}

/** The usual value of `n` rolls: n x the mean roll, rounded to the stat's display step. Null without a roll table. */
export function usualValueForRolls(gd: GameData, stat: StatId, rarity: RarityId, n: number): number | null {
  const roll = gd.substatRolls[stat]?.[rarity];
  if (!roll || n < 1) return null;
  const mean = meanRollOf(roll);
  const steps = Math.round((n * mean) / roll.step);
  return Math.round(steps * roll.step * 1e6) / 1e6;
}

/** Smallest roll count that can produce `value` (null when no count can). */
export function smallestRollCountFor(gd: GameData, stat: StatId, rarity: RarityId, value: number): number | null {
  return possibleRollCounts(gd, stat, rarity, value)[0] ?? null;
}

/**
 * Hard check of one sub-stat line. `rolls` is the line's roll count when known. Returns a plain reason
 * when the value cannot come from the game's roll table, otherwise null. Stats without a table pass.
 */
export function substatLineProblem(gd: GameData, stat: StatId, rarity: RarityId, value: number, rolls?: number | null): string | null {
  const roll = gd.substatRolls[stat]?.[rarity];
  if (!roll || !Number.isFinite(value)) return null;
  const maxN = maxRollsPerSubstat(gd, rarity);
  const label = gd.statById[stat]?.label ?? stat;
  const vU = units(value, roll.step);
  if (Math.abs(vU * roll.step - value) > 1e-6) return `${label} ${value} is not a value the game shows (steps of ${roll.step}).`;
  if (rolls != null) {
    if (!Number.isInteger(rolls) || rolls < 1 || rolls > maxN) return `A ${gd.rarityById[rarity].name} sub-stat has 1 to ${maxN} rolls.`;
    const b = rollSumBounds(gd, stat, rarity, rolls)!;
    if (value > b.max + 1e-9) return `Max for ${rolls} roll${rolls === 1 ? '' : 's'} is ${fmtStat(gd, stat, b.max)}.`;
    if (value < b.min - 1e-9) return `Min for ${rolls} roll${rolls === 1 ? '' : 's'} is ${fmtStat(gd, stat, b.min)}.`;
    return null;
  }
  if (possibleRollCounts(gd, stat, rarity, value).length > 0) return null;
  const top = rollSumBounds(gd, stat, rarity, maxN)!;
  if (value > top.max + 1e-9) return `Max for ${maxN} rolls is ${fmtStat(gd, stat, top.max)}.`;
  const one = rollSumBounds(gd, stat, rarity, 1)!;
  if (value < one.min - 1e-9) return `Min for 1 roll is ${fmtStat(gd, stat, one.min)}.`;
  for (let k = 1; k < maxN; k++) {
    const a = rollSumBounds(gd, stat, rarity, k)!;
    const c = rollSumBounds(gd, stat, rarity, k + 1)!;
    if (value > a.max && value < c.min) return `${fmtStat(gd, stat, value)} falls between ${k} roll${k === 1 ? '' : 's'} (max ${fmtStat(gd, stat, a.max)}) and ${k + 1} rolls (min ${fmtStat(gd, stat, c.min)}).`;
  }
  return `${label} ${fmtStat(gd, stat, value)} cannot be made from ${gd.rarityById[rarity].name} rolls.`;
}

export interface RollAnalysis {
  expectedTotal: number;
  perSubstat: { stat: StatId; value: number; possible: number[]; inferred: number | null; quality: number | null }[];
  /** Every combination of roll counts that is consistent with the level. */
  solutions: number[][];
  consistent: boolean;
}

export function analyzeRolls(gd: GameData, f: Pick<Fragment, 'rarity' | 'level' | 'substats'>): RollAnalysis {
  const allowed = allowedRollTotals(gd, f.rarity, f.level, f.substats.length);
  const expectedTotal = allowed[0] ?? expectedTotalRolls(gd, f.rarity, f.level);
  const mostRolls = allowed.length ? Math.max(...allowed) : expectedTotal;
  const per = f.substats.map((s) => ({ stat: s.stat, value: s.value, possible: possibleRollCounts(gd, s.stat, f.rarity, s.value) }));
  const solutions: number[][] = [];
  const walk = (i: number, acc: number[], sum: number) => {
    if (solutions.length > 50) return;
    if (i === per.length) {
      if (allowed.includes(sum)) solutions.push([...acc]);
      return;
    }
    for (const k of per[i].possible) {
      if (sum + k > mostRolls) break;
      acc.push(k);
      walk(i + 1, acc, sum + k);
      acc.pop();
    }
  };
  walk(0, [], 0);
  // Starting with 4 lines is rare (Legendary only): when the usual start also fits, only that reading counts, so marks and grades stay as before.
  if (allowed.length > 1) {
    const usual = solutions.filter((sol) => sol.reduce((x, y) => x + y, 0) === allowed[0]);
    if (usual.length > 0) solutions.splice(0, solutions.length, ...usual);
  }
  const perSubstat = per.map((p, i) => {
    const ks = new Set(solutions.map((s) => s[i]));
    const inferred = ks.size === 1 ? [...ks][0] : null;
    let quality: number | null = null;
    const roll = gd.substatRolls[p.stat]?.[f.rarity];
    if (inferred && roll && roll.max > roll.min) quality = Math.max(0, Math.min(1, (p.value - inferred * roll.min) / (inferred * (roll.max - roll.min))));
    return { ...p, inferred, quality };
  });
  return { expectedTotal, perSubstat, solutions, consistent: solutions.length > 0 };
}

export interface RollQuality {
  /** 0-100, or null when the sub-stats cannot be matched to the roll tables. */
  score: number | null;
  /** True when every roll count is known (imported per-roll data, or the only count consistent with the level). */
  exact: boolean;
  rolls: number;
}

/**
 * Equipment roll quality (0-100): how lucky the sub-stat rolls were, independent of which stats
 * they are or who uses the piece. Each roll is rated 0 (lowest possible roll) to 100 (highest),
 * using the published roll range for the piece's rarity, and the score is the average over all
 * rolls: 100 x sum(value - k*min) / sum(k*(max - min)), where k is the stat's roll count.
 * Roll counts come from imported data when present, otherwise they are inferred from the level;
 * when several counts fit, the smallest is used and the score is marked as not exact.
 */
export function rollQuality(gd: GameData, f: Pick<Fragment, 'rarity' | 'level' | 'substats'>): RollQuality {
  if (f.substats.length === 0) return { score: null, exact: true, rolls: 0 };
  const analysis = analyzeRolls(gd, f);
  let num = 0;
  let den = 0;
  let rolls = 0;
  let exact = true;
  for (let i = 0; i < f.substats.length; i++) {
    const s = f.substats[i];
    const roll = gd.substatRolls[s.stat]?.[f.rarity];
    if (!roll || roll.max <= roll.min) return { score: null, exact: false, rolls };
    let k = s.rolls ?? analysis.perSubstat[i].inferred ?? null;
    if (k === null) {
      exact = false;
      k = analysis.perSubstat[i].possible[0] ?? Math.max(1, Math.round(s.value / ((roll.min + roll.max) / 2)));
    }
    num += Math.max(0, Math.min(k * (roll.max - roll.min), s.value - k * roll.min));
    den += k * (roll.max - roll.min);
    rolls += k;
  }
  return { score: den > 0 ? Math.round((1000 * num) / den) / 10 : null, exact, rolls };
}

export type PieceRank = 'sss' | 'ss' | 's' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

/**
 * Rank badge (F to SSS) of one piece: roll quality weighted by how many rolls the piece has compared
 * with a maxed Legendary, so luck and upgrades both count (a +0 piece cannot reach the top ranks,
 * and a maxed Rare tops out below a maxed Legendary). The cut-offs were set from the owner's real
 * inventory (497 pieces, 2026-10-13) so that SSS is about the top 5%, SS the top 12%, S the top 20%,
 * A 30%, B 45%, C 60%, D 75%, E 90%.
 */
export const RANK_CUTOFFS: [PieceRank, number][] = [
  ['sss', 67],
  ['ss', 58],
  ['s', 51],
  ['a', 44],
  ['b', 34],
  ['c', 27],
  ['d', 19],
  ['e', 12],
  ['f', 0],
];

export function pieceRankScore(gd: GameData, f: Pick<Fragment, 'rarity' | 'level' | 'substats'>): number | null {
  const q = rollQuality(gd, f);
  if (q.score === null) return null;
  const r = gd.rarityById[f.rarity];
  const legendary = gd.rarityById.legendary;
  const full = legendary ? legendary.startingSubstats + legendary.maxLevel : r.startingSubstats + r.maxLevel;
  return q.score * (Math.min(q.rolls, r.startingSubstats + r.maxLevel) / full);
}

export function pieceRank(gd: GameData, f: Pick<Fragment, 'rarity' | 'level' | 'substats'>): { rank: PieceRank; score: number } | null {
  const score = pieceRankScore(gd, f);
  if (score === null) return null;
  return { rank: RANK_CUTOFFS.find(([, min]) => score >= min)![0], score };
}

export function mainStatRange(gd: GameData, stat: StatId, rarity: RarityId): [number, number] | null {
  return gd.mainStatRanges[stat]?.[rarity] ?? null;
}

/**
 * Main-stat value for a level. With the game's tables: exact at every level (base + gain per upgrade).
 * Without them: exact at +0 and max level (published endpoints), linear in between and flagged.
 */
export function mainStatValueAt(gd: GameData, stat: StatId, rarity: RarityId, level: number): { value: number; exact: boolean } | null {
  // The game's own rule (game-tables.json): base + gain per upgrade x level, shown rounded.
  const g = gd.gameTables?.mainStats[stat]?.[rarity];
  if (g) {
    const f = gd.statById[stat].percent ? 10 : 1;
    const lvl = Math.max(0, Math.min(gd.rarityById[rarity].maxLevel, level));
    return { value: Math.round((g.base + g.perLevel * lvl) * f) / f, exact: true };
  }
  const range = mainStatRange(gd, stat, rarity);
  if (!range) return null;
  const maxLevel = gd.rarityById[rarity].maxLevel;
  if (level <= 0) return { value: range[0], exact: true };
  if (level >= maxLevel) return { value: range[1], exact: true };
  const v = range[0] + ((range[1] - range[0]) * level) / maxLevel;
  const decimals = gd.statById[stat].percent ? 1 : 0;
  const f = 10 ** decimals;
  return { value: Math.round(v * f) / f, exact: false };
}

export interface FragmentValidation {
  /** Everything that blocks Save in the editor (includes rollErrors). */
  errors: string[];
  /** The roll-check part of errors: imports and reads keep such pieces but mark them (valueCheck). */
  rollErrors: string[];
  warnings: string[];
  rolls: RollAnalysis | null;
}

export type FragmentDraft = Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'>;

/** Hard errors break game rules and block saving; warnings flag values that do not match published tables. */
export function validateFragment(gd: GameData, f: FragmentDraft): FragmentValidation {
  const errors: string[] = [];
  const rollErrors: string[] = [];
  const warnings: string[] = [];
  const slot = gd.slotById[f.slot];
  const rarity = gd.rarityById[f.rarity];
  if (!slot) errors.push(`Unknown slot "${f.slot}".`);
  if (!gd.setById[f.setId]) errors.push(`Unknown set "${f.setId}".`);
  if (!rarity) errors.push(`Unknown rarity "${f.rarity}".`);
  if (!Number.isInteger(f.level) || f.level < 0 || (rarity && f.level > rarity.maxLevel)) {
    errors.push(`Level must be a whole number from 0 to ${rarity?.maxLevel ?? '?'}.`);
  }
  if (slot && !slot.mainStats.includes(f.mainStat.stat)) {
    errors.push(`${slot.name} (${slot.numeral}) cannot have ${gd.statById[f.mainStat.stat]?.label ?? f.mainStat.stat} as its main stat.`);
  }
  if (!(f.mainStat.value > 0)) errors.push('Main stat value must be greater than 0.');
  if (f.substats.length > 4) errors.push('A fragment has at most 4 sub-stats.');
  else if (rarity && Number.isInteger(f.level) && f.level >= 0 && f.level <= rarity.maxLevel) {
    const hi = substatCountRange(gd, f.rarity, f.level)[1];
    if (f.substats.length > hi) {
      const m = `A +${f.level} ${rarity.name} fragment has at most ${hi} sub-stat${hi === 1 ? '' : 's'}.`;
      errors.push(m);
      rollErrors.push(m);
    }
  }
  const seen = new Set<StatId>();
  for (const s of f.substats) {
    const label = gd.statById[s.stat]?.label ?? s.stat;
    if (!gd.substatPool.includes(s.stat)) errors.push(`${label} cannot appear as a sub-stat.`);
    if (s.stat === f.mainStat.stat) errors.push(`${label} cannot be both the main stat and a sub-stat.`);
    if (seen.has(s.stat)) errors.push(`${label} appears twice; sub-stats cannot repeat.`);
    seen.add(s.stat);
    if (!(s.value > 0)) errors.push(`${label} value must be greater than 0.`);
  }
  if (errors.length || !rarity || !slot) return { errors, rollErrors, warnings, rolls: null };

  const [minSubs, maxSubs] = substatCountRange(gd, f.rarity, f.level);
  const countFits = f.substats.length >= minSubs && f.substats.length <= maxSubs;
  if (!countFits) {
    const want = minSubs === maxSubs ? `${minSubs}` : `${minSubs} or ${maxSubs}`;
    warnings.push(`A ${rarity.name} fragment at +${f.level} normally has ${want} sub-stat${maxSubs === 1 ? '' : 's'}; you entered ${f.substats.length}. Double-check the fragment in game.`);
  }
  const range = mainStatRange(gd, f.mainStat.stat, f.rarity);
  if (range) {
    const tol = gd.statById[f.mainStat.stat].percent ? 0.05 : 0.5;
    if (f.mainStat.value < range[0] - tol || f.mainStat.value > range[1] + tol) {
      warnings.push(`Main stat ${f.mainStat.value} is outside the game's ${rarity.name} range ${range[0]}-${range[1]}.`);
    } else if (f.level === 0 && Math.abs(f.mainStat.value - range[0]) > tol) {
      warnings.push(`A +0 ${rarity.name} fragment's main stat is ${range[0]} in the game; you entered ${f.mainStat.value}.`);
    } else if (f.level === rarity.maxLevel && Math.abs(f.mainStat.value - range[1]) > tol) {
      warnings.push(`A max-level ${rarity.name} fragment's main stat is ${range[1]} in the game; you entered ${f.mainStat.value}.`);
    }
  }
  const rolls = analyzeRolls(gd, f);
  // Hard check: every value must be reachable from the game's per-roll range, and the roll total must fit the level.
  let minTotal = 0;
  f.substats.forEach((s, i) => {
    const problem = substatLineProblem(gd, s.stat, f.rarity, s.value, s.rolls ?? null);
    if (problem) {
      errors.push(problem);
      rollErrors.push(problem);
    } else {
      const ks = rolls.perSubstat[i].possible;
      minTotal += s.rolls ?? ks[0] ?? 0;
    }
  });
  const mostTotal = initialSubstatRange(gd, f.rarity)[1] + f.level;
  if (errors.length === 0 && minTotal > mostTotal) {
    const m = `These sub-stats need at least ${minTotal} rolls, but a +${f.level} ${rarity.name} fragment has at most ${mostTotal}.`;
    errors.push(m);
    rollErrors.push(m);
  }
  if (rolls.perSubstat.every((p) => p.possible.length > 0) && countFits && !rolls.consistent) {
    warnings.push(`The sub-stat values do not add up to the ${rolls.expectedTotal} rolls a +${f.level} ${rarity.name} fragment should have.`);
  }
  return { errors, rollErrors, warnings, rolls };
}

/**
 * Marks (or clears) the "values look wrong" flag from the roll check. Used for pieces that come from Sync, files and the game readers,
 * which are kept even when a value cannot come from the game's tables; only values typed in the editor are refused.
 */
export function markValueCheck<T extends Fragment>(gd: GameData, f: T): T {
  const bad = validateFragment(gd, f).rollErrors.length > 0;
  if (bad) return f.valueCheck === 'failed' ? f : { ...f, valueCheck: 'failed' };
  if (!f.valueCheck) return f;
  const { valueCheck: _drop, ...rest } = f;
  void _drop;
  return rest as T;
}
