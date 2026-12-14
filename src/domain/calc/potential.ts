import type { GameData } from '../gameData';
import type { Fragment, RarityId, StatId, Substat } from '../types';
import { averageRoll, maxMain, type StatValueModel } from './buildRank';
import { conditionalFromSets, makeEvaluator, type ObjectiveConfig } from './objectives';
import { computeBuildStats, type PreparedCharacter } from './stats';

/**
 * Piece potential for one character, out of 100, in the spirit of the Fribbels optimizers' relic
 * potential. A piece is compared with a PERFECT piece for the same slot and main stat: +5 Legendary
 * with the four sub-stats worth the most to the character, every roll at the maximum, and every
 * upgrade on the best of them.
 *
 *   sub-stats: value to the character of the piece's sub-stats / value of the perfect piece's;
 *   main stat: 1 for slots I-III (fixed) and for the best main stat of the slot, otherwise its value
 *              to the character relative to the best main stat (a main stat they do not use gives 0);
 *   potential = 100 x main x sub-stats.
 *
 * Three numbers: NOW (the piece as it is), AVERAGE (expected after the remaining upgrades: new
 * sub-stats drawn from those it can still get with the game's own odds (game-tables.json
 * substatWeights: flat stats more likely than Crit), each upgrade on a random sub-stat with an
 * average roll) and BEST (new sub-stats are the most valuable ones it can get, every upgrade lands
 * on its best sub-stat with a maximum roll). For a maxed piece the three are equal.
 *
 * Values come from what each stat is worth to the character (StatValueModel), so they follow the
 * same profile and settings as the Optimizer. Set effects are not part of the score.
 */
export interface PiecePotential {
  now: number;
  /** `now` before rounding (for the Score goal). */
  nowExact: number;
  average: number;
  best: number;
  /** Main stat suitability, 0-1. */
  main: number;
  /** Upgrades left until the piece is maxed. */
  upgradesLeft: number;
}

/** Potential across several characters: the highest of each number, and who gets the highest average. */
export interface PotentialSummary {
  now: number;
  average: number;
  best: number;
  characterId: string | null;
}

type PieceLike = Pick<Fragment, 'slot' | 'rarity' | 'level' | 'mainStat' | 'substats'>;

function maxRoll(gd: GameData, stat: StatId, rarity: RarityId): number {
  return gd.substatRolls[stat]?.[rarity]?.max ?? 0;
}

/** Rolls per sub-stat on a perfect +5 Legendary: the most valuable one takes every upgrade. */
export function perfectRolls(gd: GameData): number[] {
  const r = gd.rarityById.legendary;
  const total = r.startingSubstats + r.maxLevel;
  return Array.from({ length: r.maxSubstats }, (_, i) => (i === 0 ? total - (r.maxSubstats - 1) : 1));
}

/** Scores pieces for one character. Per-slot and per-main-stat work is cached, so scoring a whole inventory is cheap. */
export function potentialScorer(gd: GameData, model: StatValueModel): (f: PieceLike) => PiecePotential {
  const v = (s: StatId) => model.perUnit[s] ?? 0;
  const rolls = perfectRolls(gd);
  const perfectCache = new Map<StatId, number>();
  const mainCache = new Map<string, number>();
  const rankedCache = new Map<string, StatId[]>();

  const perfect = (main: StatId): number => {
    let p = perfectCache.get(main);
    if (p === undefined) {
      const top = gd.substatPool
        .filter((s) => s !== main)
        .map((s) => v(s) * maxRoll(gd, s, 'legendary'))
        .sort((a, b) => b - a)
        .slice(0, rolls.length);
      p = top.reduce((sum, x, i) => sum + x * rolls[i], 0);
      perfectCache.set(main, p);
    }
    return p;
  };
  const mainFactor = (f: PieceLike): number => {
    const slot = gd.slotById[f.slot];
    if (!slot || slot.fixedMainStat) return 1;
    const key = `${f.slot}|${f.mainStat.stat}`;
    let m = mainCache.get(key);
    if (m === undefined) {
      const worth = (s: StatId) => v(s) * maxMain(gd, s);
      const bestMain = Math.max(0, ...slot.mainStats.map(worth));
      m = bestMain > 1e-12 ? Math.max(0, Math.min(1, worth(f.mainStat.stat) / bestMain)) : 1;
      mainCache.set(key, m);
    }
    return m;
  };
  /** Sub-stats a piece with this main stat can get, most valuable first (for this rarity's rolls). */
  const ranked = (main: StatId, rarity: RarityId): StatId[] => {
    const key = `${main}|${rarity}`;
    let r = rankedCache.get(key);
    if (!r) {
      r = gd.substatPool.filter((s) => s !== main).sort((a, b) => v(b) * maxRoll(gd, b, rarity) - v(a) * maxRoll(gd, a, rarity));
      rankedCache.set(key, r);
    }
    return r;
  };

  return (f) => {
    const rarity = gd.rarityById[f.rarity];
    const main = mainFactor(f);
    const perfectValue = perfect(f.mainStat.stat);
    const has = new Set(f.substats.map((s) => s.stat));
    const open = ranked(f.mainStat.stat, f.rarity).filter((s) => !has.has(s));

    const subsNow = f.substats.reduce((sum, s) => sum + v(s.stat) * s.value, 0);
    const upgradesLeft = rarity ? Math.max(0, rarity.maxLevel - f.level) : 0;
    const newSubs = Math.min(upgradesLeft, Math.max(0, (rarity?.maxSubstats ?? 4) - f.substats.length), open.length);
    const rollUps = upgradesLeft - newSubs;

    // Average: a new sub-stat is an open one, weighted by the game's odds (equal without them);
    // an upgrade lands on any of the sub-stats.
    const weight = (s: StatId) => gd.gameTables?.substatWeights[s] ?? 1;
    const openWeight = open.reduce((sum, s) => sum + weight(s), 0);
    const avgNew = openWeight > 0 ? open.reduce((sum, s) => sum + weight(s) * v(s) * averageRoll(gd, s, f.rarity), 0) / openWeight : 0;
    const perRoll = [...f.substats.map((s) => v(s.stat) * averageRoll(gd, s.stat, f.rarity)), ...Array<number>(newSubs).fill(avgNew)];
    const avgUpgrade = perRoll.length ? perRoll.reduce((a, b) => a + b, 0) / perRoll.length : 0;
    const subsAverage = subsNow + newSubs * avgNew + rollUps * avgUpgrade;

    // Best: the most valuable new sub-stats, every upgrade a maximum roll on the best sub-stat.
    const bestNew = open.slice(0, newSubs);
    const bestNewValue = bestNew.reduce((sum, s) => sum + v(s) * maxRoll(gd, s, f.rarity), 0);
    const bestRoll = Math.max(0, ...[...has, ...bestNew].map((s) => v(s) * maxRoll(gd, s, f.rarity)));
    const subsBest = subsNow + bestNewValue + rollUps * bestRoll;

    const exact = (x: number) => (perfectValue > 1e-12 ? Math.max(0, Math.min(100, 100 * main * (x / perfectValue))) : 0);
    const pct = (x: number) => Math.round(exact(x));
    return { now: pct(subsNow), nowExact: exact(subsNow), average: pct(subsAverage), best: pct(subsBest), main, upgradesLeft };
  };
}

/** A build's score under a goal, from its stats. */
export function scoreBuild(gd: GameData, p: PreparedCharacter, objective: ObjectiveConfig, frags: Fragment[]): number {
  const st = computeBuildStats(gd, p, frags);
  return makeEvaluator(gd.formulas, p, objective).score(st.finals, conditionalFromSets(st.sets.active, objective));
}

export function piecePotential(gd: GameData, model: StatValueModel, f: PieceLike): PiecePotential {
  return potentialScorer(gd, model)(f);
}

/** Highest potential over these characters' scorers. */
export function potentialAcross(scorers: Map<string, (f: PieceLike) => PiecePotential>, f: PieceLike): PotentialSummary {
  const out: PotentialSummary = { now: 0, average: 0, best: 0, characterId: null };
  let topBest = -1;
  for (const [cid, score] of scorers) {
    const p = score(f);
    out.now = Math.max(out.now, p.now);
    out.best = Math.max(out.best, p.best);
    if (out.characterId === null || p.average > out.average || (p.average === out.average && p.best > topBest)) {
      out.average = p.average;
      out.characterId = cid;
      topBest = p.best;
    }
  }
  return out;
}

/** Small seeded random numbers (mulberry32), so a piece's upgrade chance is the same every time. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The piece's sub-stats after its remaining upgrades, played out `trials` times (seeded by the piece, so the
 * same piece always gives the same outcomes): an upgrade adds a new sub-stat while the piece has fewer than the
 * maximum (picked with the game's odds among those it can get), else adds a roll to one of its sub-stats at
 * random; each roll is a random step of that stat's roll range. Null for a maxed piece.
 */
export function simulateUpgrades(gd: GameData, f: PieceLike & { id?: string }, trials = 300): Substat[][] | null {
  const rarity = gd.rarityById[f.rarity];
  const upgrades = rarity ? Math.max(0, rarity.maxLevel - f.level) : 0;
  if (!rarity || upgrades === 0) return null;
  const rand = seeded(hash(f.id ?? JSON.stringify([f.slot, f.mainStat, f.substats, f.level])));
  const roll = (stat: StatId) => {
    const r = gd.substatRolls[stat]?.[f.rarity];
    if (!r) return 0;
    const steps = r.step > 0 ? Math.round((r.max - r.min) / r.step) : 0;
    return r.min + r.step * Math.floor(rand() * (steps + 1));
  };
  const weight = (s: StatId) => gd.gameTables?.substatWeights[s] ?? 1;
  const out: Substat[][] = [];
  for (let t = 0; t < trials; t++) {
    const subs = f.substats.map((s) => ({ ...s }));
    for (let u = 0; u < upgrades; u++) {
      if (subs.length < rarity.maxSubstats) {
        const open = gd.substatPool.filter((s) => s !== f.mainStat.stat && !subs.some((x) => x.stat === s));
        const total = open.reduce((sum, s) => sum + weight(s), 0);
        let pick = rand() * total;
        const stat = open.find((s) => (pick -= weight(s)) < 0) ?? open[open.length - 1];
        if (stat) subs.push({ stat, value: roll(stat), rolls: 1 });
      } else {
        const s = subs[Math.floor(rand() * subs.length)];
        s.value += roll(s.stat);
        s.rolls = (s.rolls ?? 1) + 1;
      }
    }
    out.push(subs);
  }
  return out;
}

/**
 * Enhancement Recommendation (Fragment Analysis phase 3, the owner 2026-10-25): the chance, 0-1, that the piece's
 * potential for this character reaches `bar` once fully upgraded (see simulateUpgrades). Null for a maxed piece.
 */
export function upgradeChance(gd: GameData, score: (f: PieceLike) => PiecePotential, f: PieceLike & { id?: string }, bar: number, trials = 300): number | null {
  const outcomes = simulateUpgrades(gd, f, trials);
  if (!outcomes) return null;
  const max = gd.rarityById[f.rarity].maxLevel;
  return outcomes.filter((subs) => score({ ...f, level: max, substats: subs }).nowExact >= bar).length / outcomes.length;
}
