import { checkConstraints, conditionalFromSets, makeEvaluator, maxHit, weightedBasis, type ObjectiveConfig } from '../calc/objectives';
import { buildCritValue } from '../calc/critValue';
import { critChanceCounts } from '../calc/scoreExplain';
import { computeBuildStats, type PreparedCharacter } from '../calc/stats';
import type { GameData } from '../gameData';
import { SLOT_IDS, type FinalStatId, type Fragment, type SlotId } from '../types';
import { enabledConstraints, type OptimizerConfig, type StatLayer } from './prepare';
import type { SearchReport } from './types';

/**
 * 5.0.137: one flat row per optimizer result, computed once per run (not once per render, and with no React hooks per row).
 * The numbers are the ones the old result cards showed: every result is scored again through the shared calculator
 * (the search score except that "closest" results carry an internal shortfall penalty that is not worth showing).
 */
export interface ResultRow {
  /** Position in the search order, 0-based. */
  index: number;
  /** Search rank, 1-based (the search's order by score). */
  rank: number;
  itemIds: Partial<Record<SlotId, string>>;
  sets: { setId: string; count: number }[];
  score: number;
  /** Score minus the current build's score. */
  delta: number;
  /** Percent against the current build; null when the unit is not comparable (weighted rolls) or the current score is 0. */
  deltaPct: number | null;
  /** True when every piece is the one the character wears now. */
  same: boolean;
  /** The six stats the cards showed. */
  stats: Record<FinalStatId, number>;
  /** One 100% card hit, average and crit (a max hit with combat-only bonuses on, as the Damage goal counts it; kit goals only, null otherwise). */
  avgHit: number | null;
  critHit: number | null;
  /** 5.0.138: Build CV = the six pieces' Crit Value added up (null unless Crit Chance counts for the goal, see critChanceCounts). */
  buildCv: number | null;
  goalsMet: number;
  goalsTotal: number;
  /** Pieces that are worn by another character. */
  takes: number;
  /** A piece of this result is no longer in the inventory. */
  missing: boolean;
}

export interface ResultRowsCtx {
  gd: GameData;
  characterId: string;
  /** The character as the run scored it (partner override applied). */
  prepared: PreparedCharacter;
  objective: ObjectiveConfig;
  cfg: OptimizerConfig;
  inventory: Fragment[];
  /** The pieces worn now, by slot. */
  equipped: Partial<Record<SlotId, Fragment | undefined>>;
  currentScore: number;
  /** 5.0.141: the stat view: the stat columns and the player's own goals read this layer (default In combat). The score is always In combat. */
  layer?: StatLayer;
}

export function keyStatsOf(attribute: string): FinalStatId[] {
  return ['atk', 'critRate', 'critDmg', `${attribute}Dmg` as FinalStatId, 'def', 'hp'];
}

/** True when the objective is a kit damage goal, so hit numbers mean something. */
export function hasHitNumbers(objective: ObjectiveConfig): boolean {
  return objective.kind === 'damage' || (objective.kind === 'weighted' && weightedBasis(objective) === 'kit');
}

const cache = new WeakMap<SearchReport, { ctx: ResultRowsCtx; rows: ResultRow[] }>();

const SAME_CTX: (keyof ResultRowsCtx)[] = ['gd', 'characterId', 'prepared', 'objective', 'cfg', 'inventory', 'equipped', 'currentScore', 'layer'];

/** Rows for a run, memoised per report object while the inputs are the same objects. */
export function resultRows(report: SearchReport, ctx: ResultRowsCtx, unit?: string): ResultRow[] {
  const hit = cache.get(report);
  if (hit && SAME_CTX.every((k) => hit.ctx[k] === ctx[k])) return hit.rows;
  const rows = computeRows(report, ctx, unit);
  cache.set(report, { ctx, rows });
  return rows;
}

function computeRows(report: SearchReport, ctx: ResultRowsCtx, unitIn?: string): ResultRow[] {
  const { gd, prepared, objective } = ctx;
  const ev = makeEvaluator(gd.formulas, prepared, objective);
  const unit = unitIn ?? ev.unitLabel;
  const byId = new Map(ctx.inventory.map((f) => [f.id, f]));
  const layer = ctx.layer ?? 'combat';
  const constraints = enabledConstraints(ctx.cfg, layer);
  const hits = hasHitNumbers(objective);
  const withCv = critChanceCounts(objective);
  const keys = keyStatsOf(gd.characterById[ctx.characterId].attribute);
  return report.results.map((b, index) => {
    const pieces: Fragment[] = [];
    let missing = false;
    for (const s of SLOT_IDS) {
      const id = b.itemIds[s];
      if (!id) continue;
      const f = byId.get(id);
      if (f) pieces.push(f);
      else missing = true;
    }
    const st = computeBuildStats(gd, prepared, pieces);
    const cond = conditionalFromSets(st.sets.active, objective);
    const score = ev.score(st.finals, cond);
    const hit = hits ? maxHit(gd.formulas, prepared, objective, st.finals, st.sets.active) : null;
    const cons = checkConstraints(st.finals, constraints, st.screenFinals);
    const delta = score - ctx.currentScore;
    const stats = {} as Record<FinalStatId, number>;
    for (const k of keys) stats[k] = (layer === 'screen' ? st.screenFinals : st.finals)[k];
    return {
      index,
      rank: index + 1,
      itemIds: b.itemIds,
      sets: st.sets.active.filter((s) => s.multiplicity > 0).map((s) => ({ setId: s.setId, count: s.equipped })),
      score,
      delta,
      deltaPct: ctx.currentScore > 0 && unit !== 'weighted rolls' ? (delta / ctx.currentScore) * 100 : null,
      same: SLOT_IDS.every((s) => (b.itemIds[s] ?? null) === (ctx.equipped[s]?.id ?? null)),
      stats,
      avgHit: hit ? hit.average : null,
      critHit: hit ? hit.crit : null,
      buildCv: withCv ? buildCritValue(pieces) : null,
      goalsMet: cons.details.filter((d) => d.ok).length,
      goalsTotal: cons.details.length,
      takes: SLOT_IDS.filter((s) => {
        const f = b.itemIds[s] ? byId.get(b.itemIds[s]!) : undefined;
        return !!f?.equippedBy && f.equippedBy !== ctx.characterId;
      }).length,
      missing,
    };
  });
}

/**
 * Heat strength per value, 0..1 by rank of the value among the distinct values of a column (better = stronger;
 * equal values share a strength). Null values and columns with a single distinct value give null (no heat).
 */
export function columnHeat(values: (number | null)[], better: 'high' | 'low' = 'high'): (number | null)[] {
  const distinct = [...new Set(values.filter((v): v is number => v !== null && Number.isFinite(v)))].sort((a, b) => (better === 'high' ? a - b : b - a));
  if (distinct.length < 2) return values.map(() => null);
  const level = new Map(distinct.map((v, i) => [v, i / (distinct.length - 1)]));
  return values.map((v) => (v === null || !Number.isFinite(v) ? null : level.get(v) ?? null));
}
