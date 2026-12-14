import type { GameData } from '../gameData';
import type { BuildProfile, Fragment, StatId } from '../types';
import { averageRoll, gradePercent, maxMain, recommendedSubstats, type BuildTier, type StatValueModel } from './buildRank';

/**
 * Piece rating for ONE character, in the spirit of the Fribbels optimizers' relic score (the owner, 2026-10-22):
 * the sub-stats decide, the set does not (a rainbow piece with sub-stats that fit is a good piece).
 *
 *  - Weight of a sub-stat = what one average roll of it is worth to this character (StatValueModel: their
 *    kit damage or their guide's Stats Priority, from Sproot / Prydwen), scaled so that the three sub-stats
 *    of the standard build (the guides' recommended ones worth the most) average 1. A stat the character
 *    does not use weighs 0; a better one than those three can weigh more than 1. When the guides list
 *    sub-stats for the build (Sproot, then Prydwen), only those count: a stat the guides leave out weighs 0
 *    even if the character's numbers like it a little (e.g. Crit Chance on Cassius, listed only as a main stat).
 *  - Weighted rolls = sum over the sub-stats of weight x (value / average roll): a high roll counts a bit
 *    more than an average one, a low roll a bit less.
 *  - Main stat: slots I-III are fixed (1); for IV-VI, the main stat's worth to the character relative to
 *    the standard build's main stat for that slot (the recommended one worth the most), at most 1.
 *  - Score = main x weighted rolls. A +5 Legendary has 8 rolls; the standard piece (three useful sub-stats,
 *    two average rolls each) scores 6.
 *
 * The score maps onto the build-rank scale, so one grade ladder fits pieces and builds alike:
 * 1 = D 50%, 2 = C 60%, 3 = B 70%, 4 = A 80%, 5 = S 90%, 6 = SS 100% (the standard), 7 = SSS 113%,
 * 8 = WTF 130% (straight lines in between; below 1, 50% per roll).
 */

const SCORE_TO_PERCENT: [number, number][] = [
  [0, 0],
  [1, 50],
  [2, 60],
  [3, 70],
  [4, 80],
  [5, 90],
  [6, 100],
  [7, 113],
  [8, 130],
  [10, 160],
];

export function ratingPercent(score: number): number {
  for (let i = 1; i < SCORE_TO_PERCENT.length; i++) {
    const [s0, p0] = SCORE_TO_PERCENT[i - 1];
    const [s1, p1] = SCORE_TO_PERCENT[i];
    if (score <= s1) return p0 + ((Math.max(0, score) - s0) / (s1 - s0)) * (p1 - p0);
  }
  return SCORE_TO_PERCENT[SCORE_TO_PERCENT.length - 1][1];
}

/** The inverse of ratingPercent: the piece score (weighted rolls) that reads as this percent on the ladder. */
export function ratingScoreFor(percent: number): number {
  for (let i = 1; i < SCORE_TO_PERCENT.length; i++) {
    const [s0, p0] = SCORE_TO_PERCENT[i - 1];
    const [s1, p1] = SCORE_TO_PERCENT[i];
    if (percent <= p1) return s0 + ((percent - p0) / (p1 - p0)) * (s1 - s0);
  }
  return SCORE_TO_PERCENT[SCORE_TO_PERCENT.length - 1][0];
}

/** Sub-stat weights for this character (see the file comment). */
export function substatWeights(gd: GameData, model: StatValueModel, recommended?: Set<StatId> | null): Partial<Record<StatId, number>> {
  const value = (s: StatId) => (recommended && !recommended.has(s) ? 0 : Math.max(0, (model.perUnit[s] ?? 0) * averageRoll(gd, s)));
  const raw = gd.substatPool.map((s) => [s, value(s)] as const);
  // The standard build's three useful sub-stats per piece (its fourth is the junk one).
  const stdSubs = model.standard.flatMap((f) => f.substats.slice(0, 3).map((x) => value(x.stat)));
  const top = stdSubs.length ? stdSubs : [...raw].map(([, v]) => v).sort((a, b) => b - a).slice(0, 3);
  const norm = top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
  const out: Partial<Record<StatId, number>> = {};
  for (const [s, v] of raw) out[s] = norm > 0 ? v / norm : 0;
  return out;
}

/** How well a main stat suits this character in its slot, 0-1 (1 for the fixed slots I-III). */
export function mainFit(gd: GameData, model: StatValueModel, f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity'>): number {
  const def = gd.slotById[f.slot];
  if (def.fixedMainStat) return 1;
  const worth = (s: StatId) => (model.perUnit[s] ?? 0) * maxMain(gd, s, 'legendary');
  const ref = worth(model.mains[f.slot]) || Math.max(...def.mainStats.map(worth));
  return ref > 0 ? Math.max(0, Math.min(1, worth(f.mainStat.stat) / ref)) : 1;
}

export interface PieceRating {
  /** Main stat fit (0-1) x weighted rolls. */
  score: number;
  /** The score on the build-rank scale (100 = the standard piece). */
  percent: number;
  rank: BuildTier;
  modifier: '+' | '';
  label: string;
  main: number;
  /** Weighted rolls before the main stat factor. */
  rolls: number;
}

export type RatingContext = { weights: Partial<Record<StatId, number>>; model: StatValueModel };

/** `profile`: the build whose guides' recommended sub-stats count (recommendedSubstats); none = every stat by value. */
export function ratingContext(gd: GameData, model: StatValueModel, profile?: BuildProfile | null): RatingContext {
  return { weights: substatWeights(gd, model, profile ? recommendedSubstats(gd, profile) : null), model };
}

export function ratePiece(gd: GameData, ctx: RatingContext, f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity' | 'substats'>): PieceRating {
  // Rolls are measured against Legendary rolls, so a lower-rarity piece (smaller rolls) rates lower.
  let rolls = 0;
  for (const s of f.substats) {
    const avg = averageRoll(gd, s.stat, 'legendary');
    if (avg > 0) rolls += (ctx.weights[s.stat] ?? 0) * (s.value / avg);
  }
  const main = mainFit(gd, ctx.model, f);
  const score = main * rolls;
  const percent = ratingPercent(score);
  const g = gradePercent(percent);
  return { score, percent, rank: g.rank, modifier: g.modifier, label: `${g.rank.toUpperCase()}${g.modifier}`, main, rolls };
}
