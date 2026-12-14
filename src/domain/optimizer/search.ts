import { constraintValue, checkConstraints, damageBonusShare, emptyConditional, kitComponents, kitMode, makeEvaluator, NO_CONDITIONAL, uptimeFor, type ConditionalState, type ObjectiveEvaluator, type StatConstraint } from '../calc/objectives';
import { potential7Stats } from '../calc/kit';
import { multiplicityFor } from '../calc/sets';
import { finalStatsFromVec, screenFinalsFromVec, screenRoundingMargin, withoutCombatBonuses, type FinalStats } from '../calc/stats';
import { DIMS, I } from '../calc/vectors';
import type { FinalStatId, SetStacking, SlotId, StatId } from '../types';
import { argsortDesc } from './argsort';
import { affineFinals, buildBoundModel, linearizeLogDamage, ZD, Z_CD, Z_CDD, Z_CR, type Affine, type BoundModel } from './linearBound';
import { namedPieces } from './setRules';
import { SEARCH_ORDER, type BuildResult, type CandidateItem, type SearchProgress, type SearchReport, type SearchRequest, type SearchStatus } from './types';

const NSLOT = 6;
/** Re-linearise the damage bound at every node with at most this many slots assigned (3 measured fastest). */
const LIN_DEPTH = 3;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Gear dimensions that feed each character-screen stat (all with positive coefficients). */
export const DIMS_FOR_FINAL: Record<FinalStatId, number[]> = {
  atk: [I.atkFlat, I.atkPct],
  def: [I.defFlat, I.defPct],
  hp: [I.hpFlat, I.hpPct],
  critRate: [I.critRate],
  critDmg: [I.critDmg],
  egoRecovery: [I.egoRecovery],
  extraDmg: [I.extraDmg],
  dotDmg: [I.dotDmg],
  passionDmg: [I.passionDmg],
  orderDmg: [I.orderDmg],
  justiceDmg: [I.justiceDmg],
  voidDmg: [I.voidDmg],
  instinctDmg: [I.instinctDmg],
};

export function finalStatOfStat(stat: StatId): FinalStatId {
  if (stat === 'atkFlat' || stat === 'atkPct') return 'atk';
  if (stat === 'defFlat' || stat === 'defPct') return 'def';
  if (stat === 'hpFlat' || stat === 'hpPct') return 'hp';
  return stat as FinalStatId;
}

/** Character-screen stats that can change the objective or a constraint. */
export function relevantFinalStats(req: Pick<SearchRequest, 'objective' | 'constraints' | 'prepared'>): Set<FinalStatId> {
  const o = req.objective;
  const out = new Set<FinalStatId>();
  const elem = `${req.prepared.attribute}Dmg` as FinalStatId;
  const addDamage = () => {
    out.add('atk');
    if (o.scaling === 'def') out.add('def');
    out.add('critRate');
    out.add('critDmg');
    out.add(elem);
    if (o.damageMix.extraAttack > 0) out.add('extraDmg');
    if (o.damageMix.dot > 0) out.add('dotDmg');
  };
  const mode = kitMode(o);
  switch (o.kind) {
    case 'damage':
    case 'weighted':
      if (mode) {
        // Kit damage: the stats of every damage part, plus whatever Potential 7 checks or raises.
        addDamage();
        for (const c of kitComponents(o, req.prepared)) {
          if (c.extra) out.add('extraDmg');
          if (c.dot) out.add('dotDmg');
        }
        for (const s of potential7Stats(req.prepared.potential7 ?? [])) out.add(s);
      } else for (const [k, w] of Object.entries(o.weights) as [FinalStatId, number][]) if (w > 0) out.add(k);
      break;
    case 'shield':
      out.add('def');
      break;
    case 'hp':
      out.add('hp');
      break;
  }
  for (const c of req.constraints) out.add(c.stat);
  return out;
}

interface SetInfo {
  id: string;
  pieces: number;
  statVec: Float64Array;
  critRate: number;
  /** Crit Chance effects one by one: [uptime, full value, ...] (see ConditionalState.critFx). */
  critFx: number[];
  critDmg: number;
  critDmgDot: number;
  /** "+X% damage" multipliers at their uptimes, by what they lift (see ConditionalState). */
  ampAll: number;
  ampExtra: number;
  ampDot: number;
  /** Damage Amount % at its uptime (weighted goal, guide basis). */
  dmgPct: number;
  relevant: boolean;
}

/** Add `m` activations of a set's combat-only effects to a conditional state. */
function addSetCond(c: ConditionalState, set: SetInfo, m: number): void {
  c.critRate += set.critRate * m;
  for (let i = 0; i < set.critFx.length; i += 2) c.critFx.push(set.critFx[i], set.critFx[i + 1] * m);
  c.critDmg += set.critDmg * m;
  c.critDmgDot += set.critDmgDot * m;
  c.ampAll *= set.ampAll ** m;
  c.ampExtra *= set.ampExtra ** m;
  c.ampDot *= set.ampDot ** m;
  c.dmgPct += set.dmgPct * m;
}

interface SlotData {
  slot: SlotId;
  n: number;
  ids: (string | null)[];
  vecs: Float64Array;
  setIdx: Int32Array;
  groupMax: Float64Array[];
  max: Float64Array;
  min: Float64Array;
  has: Uint8Array;
}

interface Picked {
  score: number;
  picks: Int32Array;
}

/**
 * Exact branch-and-bound search for the top-N builds. All pruning is safe (never removes a build
 * that belongs in the top-N) except the optional per-slot candidate cap, which is reported.
 */
export class BranchAndBoundSearch {
  private readonly req: SearchRequest;
  private readonly ev: ObjectiveEvaluator;
  private readonly stacking: SetStacking;
  private readonly sets: SetInfo[] = [];
  private readonly setIndex = new Map<string, number>();
  private nSets = 0;
  private readonly slots: SlotData[] = [];
  private remHas!: Int16Array;
  /** Required set options (see setRules.ts): named pieces per set, "+ any 2pc" count, bonuses the names use per set. */
  private reqOptions: { need: { setIdx: number; pieces: number }[]; flex: number; namedAct: Int16Array }[] | null = null;
  /** Every piece must count toward a set effect (no broken pieces). */
  private strictSets = false;
  /** Indices of 2-piece sets (what "+ any 2pc" can use). */
  private twoPiece: number[] = [];
  private readonly capacity: number;
  private readonly penaltyK: number;
  private readonly minCons: { stat: FinalStatId; min: number; basis?: StatConstraint['basis'] }[];
  private readonly maxCons: { stat: FinalStatId; max: number; basis?: StatConstraint['basis'] }[];
  private readonly hasMinTargets: boolean;
  private readonly hasScreenTargets: boolean;
  private readonly soft: boolean;

  private depth = 0;
  private readonly idx = new Int32Array(NSLOT).fill(-1);
  private readonly prefix = new Float64Array((NSLOT + 1) * DIMS);
  private counts!: Int16Array;
  private readonly results: Picked[] = [];
  private readonly tmp = new Float64Array(DIMS);
  private readonly optVec = new Float64Array(DIMS);
  private optCond: ConditionalState = emptyConditional();
  /** Reused for every leaf (the evaluator does not keep it). */
  private readonly leafCond: ConditionalState = emptyConditional();

  // Separable (linearised) bound data, per linearisation level (see linearBound.ts).
  private model: BoundModel | null = null;
  private readonly linG: Float64Array[] = Array.from({ length: NSLOT + 1 }, () => new Float64Array(ZD));
  private readonly linTc = new Float64Array(NSLOT + 1);
  private readonly linSuffix: Float64Array[] = Array.from({ length: NSLOT + 1 }, () => new Float64Array(NSLOT + 1));
  private readonly linArg: Int32Array[] = Array.from({ length: NSLOT + 1 }, () => new Int32Array(NSLOT));
  /** linDots[level][slot][item] = g·v for that level's weights; linOrder sorts items by it (best first). */
  private linDots: Float64Array[][] = [];
  private linOrder: Int32Array[][] = [];
  /** Per node prefix k: bound of its best possible child before adding that child's own g·v. */
  private readonly breakBase = new Float64Array(NSLOT + 1);
  /** Chosen item index at each depth (idx[] holds positions in the visiting order). */
  private readonly cur = new Int32Array(NSLOT);
  /** Pruning threshold in the bound's domain (log score for damage), updated when results change. */
  private thr = -Infinity;
  /** Per level: value of one activation of each set under that level's linear weights (≥ 0). */
  private setVal: Float64Array[] = [];
  private readonly knap = new Float64Array(NSLOT + 1);
  private readonly z0 = new Float64Array(ZD);
  // Separable feasibility bounds; screen goals include a conservative displayed-rounding margin.
  private consAff: { stat: FinalStatId; aff: Affine; maxSuffix: Float64Array; minSuffix: Float64Array; min?: number; max?: number; margin: number }[] = [];

  private nodes = 0;
  private leaves = 0;
  private prunedByBound = 0;
  private prunedByFeasibility = 0;
  private startedAt = 0;
  private elapsedMs = 0;
  private status: SearchStatus | null = null;
  private cancelled = false;
  private capApplied = false;
  private readonly notes: string[] = [];
  private readonly skippedBySlot: Partial<Record<SlotId, number>> = {};
  private readonly emptySlots: SlotId[] = [];
  private readonly inputCounts: Record<SlotId, number> = { shock: 0, suppression: 0, denial: 0, ideal: 0, desire: 0, imagination: 0 };

  constructor(req: SearchRequest) {
    this.req = req;
    this.ev = makeEvaluator(req.formulas, req.prepared, req.objective);
    this.stacking = req.prepared.stacking;
    this.soft = req.softConstraints;
    this.minCons = req.constraints.filter((c) => c.min !== undefined).map((c) => ({ stat: c.stat, min: c.min as number, basis: c.basis }));
    this.maxCons = req.constraints.filter((c) => c.max !== undefined).map((c) => ({ stat: c.stat, max: c.max as number, basis: c.basis }));
    this.hasMinTargets = this.minCons.length > 0;
    this.hasScreenTargets = req.constraints.some(c => c.basis === 'screen');
    const diverse = req.diversityMinDiff > 0;
    this.capacity = Math.max(1, diverse ? Math.min(400, Math.max(req.topN * 10, req.topN)) : req.topN);
    const baseScore = this.ev.score(this.ev.baseline, NO_CONDITIONAL);
    this.penaltyK = this.soft ? 1e6 * (1 + Math.abs(baseScore)) : 0;
    this.setup();
  }

  private setup(): void {
    const req = this.req;
    const relevant = relevantFinalStats(req);
    const relevantDims = [...new Set([...relevant].flatMap((f) => DIMS_FOR_FINAL[f]))].sort((a, b) => a - b);
    const objectiveUsesConditional = req.objective.kind === 'damage' || req.objective.kind === 'weighted';
    const setOptions = req.setRequirement.mode === 'options' ? req.setRequirement.options : [];
    const requiredSets = new Set(setOptions.flatMap((o) => o.sets.map((s) => s.setId)));
    this.strictSets = setOptions.length > 0 && !(req.setRequirement.mode === 'options' && req.setRequirement.allowBroken);
    // With "no broken pieces" or "+ any 2pc", which set a piece belongs to always matters.
    const allSetsMatter = this.strictSets || setOptions.some((o) => (o.flexPairs ?? 0) > 0);

    for (const def of req.sets) {
      if (this.setIndex.has(def.id)) continue;
      const statVec = new Float64Array(DIMS);
      let critRate = 0;
      const critFx: number[] = [];
      let critDmg = 0;
      let critDmgDot = 0;
      let ampAll = 1;
      let ampExtra = 1;
      let ampDot = 1;
      let dmgPct = 0;
      let relevantSet = requiredSets.has(def.id) || allSetsMatter;
      def.effects.forEach((e, i) => {
        if (e.kind === 'stat') {
          statVec[I[e.stat]] += e.value;
          if (relevant.has(finalStatOfStat(e.stat))) relevantSet = true;
          return;
        }
        if (!objectiveUsesConditional) return;
        const u = uptimeFor(req.objective, def.id, i, e.defaultUptime);
        if (u <= 0) return;
        if (e.kind === 'conditionalStat') {
          if (e.stat === 'critRate') {
            critRate += e.value * u;
            critFx.push(u, e.value);
          } else if (e.stat === 'critDmg') {
            if (e.appliesTo === 'dot') critDmgDot += e.value * u;
            else critDmg += e.value * u;
          }
          relevantSet = true;
        } else {
          const share = damageBonusShare(req.objective.damageMix, e.appliesTo);
          if (share > 0) {
            const amp = 1 + (u * e.value) / 100;
            if (e.appliesTo === 'extraAttack') ampExtra *= amp;
            else if (e.appliesTo === 'dot') ampDot *= amp;
            else ampAll *= amp;
            dmgPct += u * share * e.value;
            relevantSet = true;
          }
        }
      });
      this.setIndex.set(def.id, this.sets.length);
      this.sets.push({ id: def.id, pieces: def.pieces, statVec, critRate, critFx, critDmg, critDmgDot, ampAll, ampExtra, ampDot, dmgPct, relevant: relevantSet });
    }
    this.nSets = this.sets.length;
    this.counts = new Int16Array((NSLOT + 1) * Math.max(1, this.nSets));
    this.twoPiece = this.sets.flatMap((s, i) => (s.pieces === 2 ? [i] : []));

    if (setOptions.length) {
      this.reqOptions = setOptions.map((o) => {
        const need = [...namedPieces(o)].map(([setId, pieces]) => ({ setIdx: this.setIndex.get(setId) ?? -1, pieces }));
        const namedAct = new Int16Array(Math.max(1, this.nSets));
        for (const { setIdx, pieces } of need) if (setIdx >= 0) namedAct[setIdx] = Math.ceil(pieces / this.sets[setIdx].pieces);
        return { need, flex: o.flexPairs ?? 0, namedAct };
      });
    }

    // Candidate lists per slot, in search order. A piece of a set the app does not know can never
    // complete a set effect, so it cannot be part of a build without broken pieces.
    const bySlot = new Map<SlotId, CandidateItem[]>(SEARCH_ORDER.map((s) => [s, []]));
    for (const c of req.candidates) if (!this.strictSets || this.setIndex.has(c.setId)) bySlot.get(c.slot)?.push(c);
    for (const s of SEARCH_ORDER) this.inputCounts[s] = bySlot.get(s)!.length;

    // Exact N-dominance filtering (only valid when every constraint is a minimum).
    const keep = this.capacity;
    // (Not for the Score goal: a piece's score is not a function of the stats alone.)
    const dominanceAllowed = req.useDominance && this.maxCons.length === 0;
    if (req.useDominance && !dominanceAllowed) this.notes.push('Dominance filtering was skipped because a maximum-value constraint is set.');
    if (dominanceAllowed) {
      let removed = 0;
      for (const s of SEARCH_ORDER) {
        const list = bySlot.get(s)!;
        const filtered = dominanceFilter(list, relevantDims, (c) => {
          const si = this.setIndex.get(c.setId);
          return si !== undefined && this.sets[si].relevant ? si : -1;
        }, keep);
        removed += list.length - filtered.length;
        this.skippedBySlot[s] = list.length - filtered.length;
        bySlot.set(s, filtered);
      }
      if (removed > 0) this.notes.push(`${removed} fragment(s) were skipped because at least ${keep} other fragments of the same slot and set are equal or better in every stat that matters for this search (this cannot change the top results).`);
    }

    // Heuristic ordering (and optional cap) per slot.
    const means = SEARCH_ORDER.map((s) => meanVec(bySlot.get(s)!));
    const ref = new Float64Array(DIMS);
    for (const m of means) for (let k = 0; k < DIMS; k++) ref[k] += m[k];
    const heuristic = (c: CandidateItem, slotPos: number): number => {
      const v = new Float64Array(DIMS);
      for (let k = 0; k < DIMS; k++) v[k] = ref[k] - means[slotPos][k] + c.vec[k];
      return this.ev.score(finalStatsFromVec(req.prepared, v), NO_CONDITIONAL);
    };

    SEARCH_ORDER.forEach((slot, pos) => {
      let list = bySlot.get(slot)!;
      const scored = list.map((c) => ({ c, h: heuristic(c, pos) }));
      scored.sort((a, b) => b.h - a.h || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0));
      list = scored.map((x) => x.c);
      if (req.maxCandidatesPerSlot > 0 && list.length > req.maxCandidatesPerSlot) {
        const kept = new Set(list.slice(0, req.maxCandidatesPerSlot));
        for (const setId of requiredSets) list.filter((c) => c.setId === setId).slice(0, 5).forEach((c) => kept.add(c));
        list = list.filter((c) => kept.has(c));
        this.capApplied = true;
      }
      bySlot.set(slot, list);
    });
    if (this.capApplied) this.notes.push(`A candidate cap of ${req.maxCandidatesPerSlot} fragments per slot was applied, so results are the best within the reduced pool, not a proven optimum.`);

    for (const slot of SEARCH_ORDER) {
      let list: (CandidateItem | null)[] = bySlot.get(slot)!;
      if (list.length === 0) {
        if (req.emptySlotsAllowed.includes(slot)) {
          list = [null];
          this.emptySlots.push(slot);
          this.notes.push(`No eligible ${slot} fragment: that slot is left empty in every result.`);
        } else {
          this.status = 'infeasible';
          this.notes.push(`No eligible fragment for slot ${slot}.`);
        }
      }
      const n = list.length;
      const vecs = new Float64Array(Math.max(1, n) * DIMS);
      const setIdx = new Int32Array(Math.max(1, n)).fill(-1);
      const groupOf = new Map<string, Float64Array>();
      const max = new Float64Array(DIMS).fill(n ? -Infinity : 0);
      const min = new Float64Array(DIMS).fill(n ? Infinity : 0);
      const has = new Uint8Array(Math.max(1, this.nSets));
      list.forEach((c, i) => {
        const v = c ? c.vec : new Array(DIMS).fill(0);
        for (let k = 0; k < DIMS; k++) {
          vecs[i * DIMS + k] = v[k];
          if (v[k] > max[k]) max[k] = v[k];
          if (v[k] < min[k]) min[k] = v[k];
        }
        if (c) {
          const si = this.setIndex.get(c.setId);
          if (si !== undefined) {
            setIdx[i] = si;
            has[si] = 1;
          }
        }
        const gk = c ? c.mainStat : '(empty)';
        let g = groupOf.get(gk);
        if (!g) {
          g = new Float64Array(DIMS).fill(-Infinity);
          groupOf.set(gk, g);
        }
        for (let k = 0; k < DIMS; k++) if (v[k] > g[k]) g[k] = v[k];
      });
      for (let k = 0; k < DIMS; k++) {
        if (!Number.isFinite(max[k])) max[k] = 0;
        if (!Number.isFinite(min[k])) min[k] = 0;
      }
      this.slots.push({ slot, n, ids: list.map((c) => (c ? c.id : null)), vecs, setIdx, groupMax: [...groupOf.values()], max, min, has });
    }

    this.remHas = new Int16Array((NSLOT + 1) * Math.max(1, this.nSets));
    for (let k = NSLOT - 1; k >= 0; k--) {
      for (let s = 0; s < this.nSets; s++) this.remHas[k * this.nSets + s] = this.remHas[(k + 1) * this.nSets + s] + this.slots[k].has[s];
    }
    if (this.reqOptions && this.status !== 'infeasible' && !this.setsFeasible(0)) {
      this.status = 'infeasible';
      this.notes.push('None of the required set combinations can be completed with the eligible fragments.');
    }

    // Combat stats and unrounded screen stats are affine. Bound rounded screen goals conservatively.
    if (req.constraints.length) {
      const A = affineFinals(req.prepared);
      const S = this.hasScreenTargets ? affineFinals(withoutCombatBonuses(req.prepared)) : A;
      for (const c of req.constraints) {
        const aff = (c.basis === 'screen' ? S : A)[c.stat];
        const maxSuffix = new Float64Array(NSLOT + 1);
        const minSuffix = new Float64Array(NSLOT + 1);
        for (let r = NSLOT - 1; r >= 0; r--) {
          const s = this.slots[r];
          let mx = -Infinity;
          let mn = Infinity;
          for (let i = 0; i < s.n; i++) {
            let v = 0;
            for (let d = 0; d < DIMS; d++) v += aff.c[d] * s.vecs[i * DIMS + d];
            if (v > mx) mx = v;
            if (v < mn) mn = v;
          }
          maxSuffix[r] = maxSuffix[r + 1] + (Number.isFinite(mx) ? mx : 0);
          minSuffix[r] = minSuffix[r + 1] + (Number.isFinite(mn) ? mn : 0);
        }
        this.consAff.push({ stat: c.stat, aff, maxSuffix, minSuffix, min: c.min, max: c.max, margin: c.basis === 'screen' ? screenRoundingMargin(c.stat) : 0 });
      }
    }

    // Separable bound model (exact LP-style bound for linear objectives, tangent bound for damage).
    if (this.status !== 'infeasible') {
      this.model = buildBoundModel(req, this.ev);
      if (this.model) {
        this.linDots = Array.from({ length: NSLOT + 1 }, () => this.slots.map((s) => new Float64Array(s.n)));
        this.linOrder = Array.from({ length: NSLOT + 1 }, () => this.slots.map((s) => new Int32Array(s.n)));
        this.setVal = Array.from({ length: NSLOT + 1 }, () => new Float64Array(Math.max(1, this.nSets)));
        this.computeOptimisticSets(0);
        if (this.model.kind === 'linear') {
          this.linG[0].set(this.model.g);
          this.linTc[0] = this.model.c0;
          this.fillSuffix(0, 0);
        } else this.linearizeAt(0);
        this.computeBreakBase(0);
      }
    }
  }

  /** Per remaining slot (from k): gÂ·v for every item, items sorted best-first, suffix sums of the best values. */
  private fillSuffix(level: number, k: number): void {
    const g = this.linG[level];
    const suf = this.linSuffix[level];
    suf[NSLOT] = 0;
    // Value of one activation of each set under these weights (stat part + conditional part + log multiplier).
    const sv = this.setVal[level];
    const logDamage = this.model?.kind === 'logDamage';
    // Weighted goal: combat-only set effects add linearly (see objectives.ts ConditionalWeights).
    const cw = this.model?.kind === 'linear' ? this.ev.condWeights : null;
    for (let s = 0; s < this.nSets; s++) {
      const set = this.sets[s];
      let v = 0;
      for (let d = 0; d < DIMS; d++) v += g[d] * set.statVec[d];
      // Kit damage: every part's multiplier is at most the product of all three (each is at least 1).
      if (logDamage) v += g[Z_CR] * set.critRate + g[Z_CD] * set.critDmg + g[Z_CDD] * set.critDmgDot + Math.log(set.ampAll * set.ampExtra * set.ampDot);
      else if (cw) v += cw.critRate * set.critRate + cw.critDmg * set.critDmg + cw.critDmgDot * set.critDmgDot + cw.dmgPct * set.dmgPct;
      sv[s] = Math.max(0, v);
    }
    // Only dimensions with a non-zero weight matter for the dot products.
    const nz: number[] = [];
    for (let d = 0; d < DIMS; d++) if (g[d] !== 0) nz.push(d);
    const nzLen = nz.length;
    // Children of this node iterate slot k in sorted order; at the deepest linearisation level (and for
    // the constant linear model) deeper slots are iterated with this level's order too.
    const sortAll = this.model?.kind === 'linear' || level >= LIN_DEPTH;
    for (let r = NSLOT - 1; r >= k; r--) {
      const s = this.slots[r];
      const dots = this.linDots[level][r];
      let best = -Infinity;
      let arg = 0;
      for (let i = 0; i < s.n; i++) {
        const off = i * DIMS;
        let v = 0;
        for (let q = 0; q < nzLen; q++) v += g[nz[q]] * s.vecs[off + nz[q]];
        dots[i] = v;
        if (v > best) {
          best = v;
          arg = i;
        }
      }
      if (r === k || sortAll) argsortDesc(dots, this.linOrder[level][r], s.n);
      suf[r] = suf[r + 1] + (s.n ? best : 0);
      this.linArg[level][r] = arg;
    }
  }

  /**
   * Largest possible set-bonus contribution (under level lvl's linear weights) for completions of the
   * node with prefix k: sets already active count fully; other reachable sets compete for the
   * remaining slots, which is a 0/1 knapsack with capacity = remaining slots (at most 6).
   */
  private setTerm(k: number, lvl: number): number {
    const sv = this.setVal[lvl];
    const R = NSLOT - k;
    const dp = this.knap;
    for (let c = 0; c <= R; c++) dp[c] = 0;
    let base = 0;
    const cOff = k * this.nSets;
    for (let s = 0; s < this.nSets; s++) {
      const val = sv[s];
      if (val <= 0) continue;
      const pieces = this.sets[s].pieces;
      const have = this.counts[cOff + s];
      const reach = have + this.remHas[cOff + s];
      const activeNow = multiplicityFor(have, pieces, this.stacking);
      base += activeNow * val;
      // Further activations reachable from the remaining slots.
      let copies = multiplicityFor(Math.min(reach, have + R), pieces, this.stacking) - activeNow;
      let need = activeNow > 0 && this.stacking === 'once' ? Infinity : (activeNow + 1) * pieces - have;
      while (copies > 0 && need <= R) {
        for (let c = R; c >= need; c--) {
          const cand = dp[c - need] + val;
          if (cand > dp[c]) dp[c] = cand;
        }
        copies--;
        need = pieces;
      }
    }
    return base + dp[R];
  }

  /** Bound of the best possible child of node k, minus that child's own g·v. */
  private computeBreakBase(k: number): void {
    const m = this.model;
    if (!m || k >= NSLOT) return;
    const lvl = this.levelFor(k);
    const g = this.linG[lvl];
    const pOff = k * DIMS;
    let v = this.linTc[lvl] + this.linSuffix[lvl][k + 1] + this.setTerm(k, lvl);
    for (let d = 0; d < DIMS; d++) v += g[d] * this.prefix[pOff + d];
    this.breakBase[k] = v;
  }

  /**
   * External cut-off from parallel searches over other parts of the same problem: a build scoring
   * below another part's N-th best cannot be in the overall top N. -Infinity = none.
   */
  private extWorst = -Infinity;

  setExternalCutoff(score: number): void {
    if (score > this.extWorst) {
      this.extWorst = score;
      this.updateThreshold();
    }
  }

  /** True when there is a score to prune against (own top N is full, or an external cut-off). */
  private hasCutoff(): boolean {
    return this.results.length >= this.capacity || this.extWorst > -Infinity;
  }

  /** The score a build must beat to matter (only meaningful when hasCutoff()). */
  private cutoff(): number {
    const own = this.results.length >= this.capacity ? this.results[this.results.length - 1].score : -Infinity;
    return Math.max(own, this.extWorst);
  }

  /** This search's own N-th best score once it has N results (shared with parallel searches). */
  ownCutoff(): number | null {
    return this.results.length >= this.capacity ? this.results[this.results.length - 1].score : null;
  }

  private updateThreshold(): void {
    if (!this.hasCutoff()) {
      this.thr = -Infinity;
      return;
    }
    const worst = this.cutoff();
    if (this.model?.kind === 'logDamage') this.thr = worst > 0 ? Math.log(worst) - 1e-9 : -Infinity;
    else this.thr = worst - 1e-9 * Math.max(1, Math.abs(worst));
  }

  /** Linearise the damage bound at the node with k assigned slots (optimistic sets must be computed for k). */
  private linearizeAt(k: number): void {
    const m = this.model;
    if (!m || m.kind !== 'logDamage') return;
    const z0 = this.z0;
    const pOff = k * DIMS;
    for (let d = 0; d < DIMS; d++) z0[d] = this.prefix[pOff + d] + this.optVec[d];
    z0[Z_CR] = this.optCond.critRate;
    z0[Z_CD] = this.optCond.critDmg;
    z0[Z_CDD] = this.optCond.critDmgDot;
    let crMin = 0;
    let crMax = 0;
    let cdMin = 0;
    let cdMax = 0;
    for (let r = k; r < NSLOT; r++) {
      const s = this.slots[r];
      const arg = k === 0 ? 0 : this.linArg[k - 1][r];
      const off = Math.min(arg, Math.max(0, s.n - 1)) * DIMS;
      for (let d = 0; d < DIMS; d++) z0[d] += s.vecs[off + d];
      crMin += s.min[I.critRate];
      crMax += s.max[I.critRate];
      cdMin += s.min[I.critDmg];
      cdMax += s.max[I.critDmg];
    }
    const box = {
      crLo: m.cr0 + this.prefix[pOff + I.critRate] + crMin,
      crHi: m.cr0 + this.prefix[pOff + I.critRate] + this.optVec[I.critRate] + this.optCond.critRate + crMax,
      cdLo: m.cd0 + this.prefix[pOff + I.critDmg] + cdMin,
      cdHi: m.cd0 + this.prefix[pOff + I.critDmg] + this.optVec[I.critDmg] + this.optCond.critDmg + m.mixDot * this.optCond.critDmgDot + cdMax,
    };
    const g = this.linG[k];
    const val = linearizeLogDamage(m, z0, box, g);
    let gz = 0;
    for (let d = 0; d < ZD; d++) gz += g[d] * z0[d];
    this.linTc[k] = val - gz;
    this.fillSuffix(k, k);
  }

  private levelFor(parentPrefix: number): number {
    return this.model?.kind === 'linear' ? 0 : Math.min(parentPrefix, LIN_DEPTH);
  }

  /**
   * True when the separable bound proves that no completion of the node with prefix k (whose
   * optimistic set data is current) can beat the worst result kept. Uses a small tolerance so
   * rounding can never prune a build that belongs in the results.
   */
  private separablePrunes(k: number, lvl: number): boolean {
    const g = this.linG[lvl];
    const pOff = k * DIMS;
    let v = this.linTc[lvl] + this.linSuffix[lvl][k] + this.setTerm(k, lvl);
    for (let d = 0; d < DIMS; d++) v += g[d] * this.prefix[pOff + d];
    return v < this.thr;
  }

  get combinations(): number {
    return this.slots.reduce((p, s) => p * Math.max(1, s.n), 1);
  }

  cancel(): void {
    this.cancelled = true;
  }

  isFinished(): boolean {
    return this.status !== null;
  }

  /** Run for up to budgetMs. Returns true when the search has finished (for any reason). */
  step(budgetMs: number): boolean {
    if (this.status) return true;
    const sliceStart = now();
    if (this.startedAt === 0) this.startedAt = sliceStart;
    const deadline = sliceStart + budgetMs;
    const { timeMs, maxNodes } = this.req.limits;
    const prefix = this.prefix;
    const counts = this.counts;
    const nSets = this.nSets;
    const idx = this.idx;
    let d = this.depth;
    let check = 0;
    for (;;) {
      if (++check >= 256) {
        check = 0;
        const t = now();
        this.elapsedMs = t - this.startedAt;
        if (this.cancelled) return this.finish('cancelled');
        if (timeMs > 0 && this.elapsedMs > timeMs) return this.finish('time-limit');
        if (maxNodes > 0 && this.nodes >= maxNodes) return this.finish('node-limit');
        if (t >= deadline) {
          this.depth = d;
          return false;
        }
      }
      const s = this.slots[d];
      const pos = ++idx[d];
      if (pos >= s.n) {
        idx[d] = -1;
        if (d === 0) return this.finish('complete');
        d--;
        continue;
      }
      let i = pos;
      if (this.model) {
        const lvl = this.levelFor(d);
        i = this.linOrder[lvl][d][pos];
        // Children are visited best-first under the separable bound; once one cannot beat the
        // current top results, none of the remaining (worse) siblings can either.
        if (this.breakBase[d] + this.linDots[lvl][d][i] < this.thr) {
          this.prunedByBound += s.n - pos;
          idx[d] = s.n;
          continue;
        }
      }
      this.cur[d] = i;
      const pOff = d * DIMS;
      const nOff = pOff + DIMS;
      const iOff = i * DIMS;
      for (let k = 0; k < DIMS; k++) prefix[nOff + k] = prefix[pOff + k] + s.vecs[iOff + k];
      const cOff = d * nSets;
      const cnOff = cOff + nSets;
      for (let k = 0; k < nSets; k++) counts[cnOff + k] = counts[cOff + k];
      const si = s.setIdx[i];
      if (si >= 0) counts[cnOff + si]++;
      this.nodes++;
      if (d === NSLOT - 1) {
        if (this.model && this.hasCutoff() && this.separablePrunes(NSLOT, this.levelFor(d))) {
          this.prunedByBound++;
          continue;
        }
        this.evaluateLeaf();
        continue;
      }
      const k1 = d + 1;
      // The "every reachable set" optimistic vector is only needed for min targets, the generic
      // bound and re-linearisation; deeper nodes rely on the exact set knapsack instead.
      if (!this.model || k1 <= LIN_DEPTH || this.hasMinTargets) this.computeOptimisticSets(k1);
      if (!this.feasible(k1)) {
        this.prunedByFeasibility++;
        continue;
      }
      if (this.hasCutoff()) {
        if (this.model && this.separablePrunes(k1, this.levelFor(d))) {
          this.prunedByBound++;
          continue;
        }
        if ((!this.model || k1 < LIN_DEPTH) && this.bound(k1) < this.cutoff() - 1e-9 * Math.max(1, Math.abs(this.cutoff()))) {
          this.prunedByBound++;
          continue;
        }
      }
      d = k1;
      if (this.model) {
        if (this.model.kind === 'logDamage' && d <= LIN_DEPTH) this.linearizeAt(d);
        this.computeBreakBase(d);
      }
    }
  }

  private finish(status: SearchStatus): boolean {
    this.elapsedMs = now() - (this.startedAt || now());
    this.status = status === 'complete' && this.results.length === 0 ? 'infeasible' : status;
    return true;
  }

  private computeOptimisticSets(k: number): void {
    const v = this.optVec;
    v.fill(0);
    const c = emptyConditional();
    const cOff = k * this.nSets;
    for (let s = 0; s < this.nSets; s++) {
      const set = this.sets[s];
      const possible = this.counts[cOff + s] + this.remHas[cOff + s];
      const m = multiplicityFor(possible, set.pieces, this.stacking);
      if (!m) continue;
      for (let d = 0; d < DIMS; d++) v[d] += set.statVec[d] * m;
      addSetCond(c, set, m);
    }
    this.optCond = c;
  }

  /** 2-piece set effects at prefix cOff beyond the ones the option names. */
  private spare(opt: { namedAct: Int16Array }, cOff: number): number {
    let spare = 0;
    for (const t of this.twoPiece) {
      const c = this.counts[cOff + t];
      if (c >= 2) spare += Math.max(0, multiplicityFor(c, 2, this.stacking) - opt.namedAct[t]);
    }
    return spare;
  }

  /**
   * Necessary conditions (never prunes a valid build) for the node with k assigned slots to still
   * reach the set requirement: enough remaining slots with the needed sets, and, without broken
   * pieces allowed, every started set can still be completed.
   */
  private setsFeasible(k: number): boolean {
    if (!this.reqOptions) return true;
    const remaining = NSLOT - k;
    const cOff = k * this.nSets;
    if (this.strictSets) {
      let sum = 0;
      for (let s = 0; s < this.nSets; s++) {
        const c = this.counts[cOff + s];
        if (!c) continue;
        const p = this.sets[s].pieces;
        let need: number;
        if (this.stacking === 'once') {
          if (c > p) return false;
          need = p - c;
        } else need = (p - (c % p)) % p;
        if (need > this.remHas[cOff + s]) return false;
        sum += need;
      }
      if (sum > remaining) return false;
    }
    return this.reqOptions.some((opt) => {
      let need = 0;
      for (const { setIdx, pieces } of opt.need) {
        if (setIdx < 0) return false;
        const have = this.counts[cOff + setIdx];
        if (have + this.remHas[cOff + setIdx] < pieces) return false;
        need += Math.max(0, pieces - have);
      }
      // Each missing "+ any 2pc" bonus needs at least one more piece.
      if (opt.flex > 0) need += Math.max(0, opt.flex - this.spare(opt, cOff));
      return need <= remaining;
    });
  }

  /** Exact set requirement check for a complete build. */
  private leafSetsOk(cOff: number): boolean {
    if (this.strictSets) {
      for (let s = 0; s < this.nSets; s++) {
        const c = this.counts[cOff + s];
        if (c && c !== multiplicityFor(c, this.sets[s].pieces, this.stacking) * this.sets[s].pieces) return false;
      }
    }
    return this.reqOptions!.some((opt) => opt.need.every(({ setIdx, pieces }) => setIdx >= 0 && this.counts[cOff + setIdx] >= pieces) && (opt.flex === 0 || this.spare(opt, cOff) >= opt.flex));
  }

  private feasible(k: number): boolean {
    if (!this.setsFeasible(k)) return false;
    if (this.soft) return true;
    const pOff = k * DIMS;
    // Bound the affine layer using the best/worst remaining items, with rounding margins for
    // screen goals. This may retain extra branches but cannot discard a rounded feasible build.
    for (const c of this.consAff) {
      if (c.min !== undefined) {
        let v = c.aff.c0 + c.maxSuffix[k];
        for (let d = 0; d < DIMS; d++) v += c.aff.c[d] * (this.prefix[pOff + d] + this.optVec[d]);
        if (v + c.margin < c.min - 1e-9) return false;
      }
      if (c.max !== undefined) {
        let v = c.aff.c0 + c.minSuffix[k];
        for (let d = 0; d < DIMS; d++) v += c.aff.c[d] * this.prefix[pOff + d];
        if (v - c.margin > c.max + 1e-9) return false;
      }
    }
    return true;
  }

  private minShortfall(f: FinalStats, screen?: FinalStats): number {
    let s = 0;
    for (const c of this.minCons) s += Math.max(0, c.min - constraintValue(f, c, screen)) / unitOf(c.stat);
    return s;
  }

  /** Optimistic (never too low) score of any completion of the current partial build. */
  private bound(k: number): number {
    const base = new Float64Array(DIMS);
    const pOff = k * DIMS;
    for (let d = 0; d < DIMS; d++) base[d] = this.prefix[pOff + d] + this.optVec[d];
    const multi: number[] = [];
    for (let r = k; r < NSLOT; r++) {
      const gm = this.slots[r].groupMax;
      if (gm.length === 1) for (let d = 0; d < DIMS; d++) base[d] += gm[0][d];
      else multi.push(r);
    }
    let best = -Infinity;
    const cond = this.optCond;
    const evalVec = (v: Float64Array) => {
      const f = finalStatsFromVec(this.req.prepared, v);
      let sc = this.ev.score(f, cond);
      if (this.soft && this.minCons.length) sc -= this.penaltyK * this.minShortfall(f, this.hasScreenTargets ? screenFinalsFromVec(this.req.prepared, v) : undefined);
      if (sc > best) best = sc;
    };
    if (multi.length === 0) {
      evalVec(base);
      return best;
    }
    const v = new Float64Array(DIMS);
    const rec = (j: number, acc: Float64Array) => {
      if (j === multi.length) {
        evalVec(acc);
        return;
      }
      for (const g of this.slots[multi[j]].groupMax) {
        const next = j === multi.length - 1 ? v : new Float64Array(DIMS);
        for (let d = 0; d < DIMS; d++) next[d] = acc[d] + g[d];
        rec(j + 1, next);
      }
    };
    rec(0, base);
    return best;
  }

  private evaluateLeaf(): void {
    this.leaves++;
    const nSets = this.nSets;
    const cOff = NSLOT * nSets;
    if (this.reqOptions && !this.leafSetsOk(cOff)) {
      this.prunedByFeasibility++;
      return;
    }
    const v = this.tmp;
    const pOff = NSLOT * DIMS;
    for (let d = 0; d < DIMS; d++) v[d] = this.prefix[pOff + d];
    const cond = this.leafCond;
    cond.critRate = 0;
    cond.critFx.length = 0;
    cond.critDmg = 0;
    cond.critDmgDot = 0;
    cond.ampAll = 1;
    cond.ampExtra = 1;
    cond.ampDot = 1;
    cond.dmgPct = 0;
    for (let s = 0; s < nSets; s++) {
      const cnt = this.counts[cOff + s];
      if (!cnt) continue;
      const set = this.sets[s];
      const m = multiplicityFor(cnt, set.pieces, this.stacking);
      if (!m) continue;
      for (let d = 0; d < DIMS; d++) v[d] += set.statVec[d] * m;
      addSetCond(cond, set, m);
    }
    const f = finalStatsFromVec(this.req.prepared, v);
    let score = this.ev.score(f, cond);
    if (this.minCons.length || this.maxCons.length) {
      let shortfall = 0;
      const screen = this.hasScreenTargets ? screenFinalsFromVec(this.req.prepared, v) : undefined;
      for (const c of this.minCons) {
        const value = constraintValue(f, c, screen);
        if (value < c.min - 1e-9) shortfall += (c.min - value) / unitOf(c.stat);
      }
      for (const c of this.maxCons) {
        const value = constraintValue(f, c, screen);
        if (value > c.max + 1e-9) shortfall += (value - c.max) / unitOf(c.stat);
      }
      if (shortfall > 0) {
        if (!this.soft) {
          this.prunedByFeasibility++;
          return;
        }
        score -= this.penaltyK * shortfall;
      }
    }
    this.insert(score);
  }

  private insert(score: number): void {
    const res = this.results;
    if (res.length >= this.capacity && score <= res[res.length - 1].score) return;
    if (score < this.extWorst) return;
    const entry: Picked = { score, picks: Int32Array.from(this.cur) };
    let lo = 0;
    let hi = res.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (res[mid].score >= score) lo = mid + 1;
      else hi = mid;
    }
    res.splice(lo, 0, entry);
    if (res.length > this.capacity) res.pop();
    this.updateThreshold();
  }

  progress(): SearchProgress {
    const n0 = this.slots[0]?.n ?? 1;
    const n1 = this.slots[1]?.n ?? 1;
    const i0 = Math.max(0, this.idx[0]);
    const i1 = Math.max(0, this.idx[1]);
    const fraction = this.status ? 1 : Math.min(0.999, (i0 + i1 / Math.max(1, n1)) / Math.max(1, n0));
    return {
      requestId: this.req.requestId,
      fraction,
      nodes: this.nodes,
      elapsedMs: this.elapsedMs,
      bestScore: this.results[0]?.score ?? null,
      found: this.results.length,
      cutoff: this.ownCutoff(),
    };
  }

  report(): SearchReport {
    const req = this.req;
    const status: SearchStatus = this.status ?? 'cancelled';
    const built = this.results.map((r) => this.describe(r));
    let results = built;
    if (req.diversityMinDiff > 0) {
      const chosen: BuildResult[] = [];
      for (const b of built) {
        if (chosen.length >= req.topN) break;
        if (chosen.every((c) => slotDifference(c, b) >= req.diversityMinDiff)) chosen.push(b);
      }
      results = chosen;
      this.notes.push(`Diverse results: chosen in score order from the exact top ${this.capacity} builds, skipping builds that share more than ${NSLOT - req.diversityMinDiff} pieces with a better pick.`);
    } else {
      results = built.slice(0, req.topN);
    }
    const proven = status === 'complete' && !this.capApplied;
    const candidates = Object.fromEntries(SEARCH_ORDER.map((s, i) => [s, { input: this.inputCounts[s], afterFilters: this.slots[i]?.ids.filter((x) => x !== null).length ?? 0 }])) as SearchReport['candidates'];
    return {
      requestId: req.requestId,
      status,
      proven: proven || (status === 'infeasible' && !this.capApplied && this.status !== null),
      results,
      nodes: this.nodes,
      leaves: this.leaves,
      prunedByBound: this.prunedByBound,
      prunedByFeasibility: this.prunedByFeasibility,
      elapsedMs: Math.round(this.elapsedMs),
      candidates,
      combinations: this.combinations,
      notes: [...this.notes],
      skippedBySlot: { ...this.skippedBySlot },
      emptySlots: [...this.emptySlots],
    };
  }

  private describe(r: Picked): BuildResult {
    const req = this.req;
    const itemIds: Partial<Record<SlotId, string>> = {};
    const v = new Float64Array(DIMS);
    const counts = new Map<number, number>();
    for (let d = 0; d < NSLOT; d++) {
      const s = this.slots[d];
      const id = s.ids[r.picks[d]];
      if (id) itemIds[s.slot] = id;
      for (let k = 0; k < DIMS; k++) v[k] += s.vecs[r.picks[d] * DIMS + k];
      const si = s.setIdx[r.picks[d]];
      if (si >= 0) counts.set(si, (counts.get(si) ?? 0) + 1);
    }
    const cond = emptyConditional();
    const sets: BuildResult['sets'] = [];
    for (const [si, cnt] of counts) {
      const set = this.sets[si];
      const m = multiplicityFor(cnt, set.pieces, this.stacking);
      sets.push({ setId: set.id, count: cnt, multiplicity: m });
      if (!m) continue;
      for (let k = 0; k < DIMS; k++) v[k] += set.statVec[k] * m;
      addSetCond(cond, set, m);
    }
    sets.sort((a, b) => b.count - a.count || a.setId.localeCompare(b.setId));
    const finals = finalStatsFromVec(req.prepared, v);
    return { itemIds, score: r.score, finals, sets, constraints: checkConstraints(finals, req.constraints, this.hasScreenTargets ? screenFinalsFromVec(req.prepared, v) : undefined), conditional: cond };
  }
}

function unitOf(stat: FinalStatId): number {
  const units: Record<FinalStatId, number> = {
    atk: 6.5,
    def: 4,
    hp: 11,
    critRate: 1.6,
    critDmg: 3.2,
    egoRecovery: 3.5,
    extraDmg: 3.05,
    dotDmg: 3.05,
    passionDmg: 2.2,
    orderDmg: 2.2,
    justiceDmg: 2.2,
    voidDmg: 2.2,
    instinctDmg: 2.2,
  };
  return units[stat];
}

function meanVec(list: CandidateItem[]): Float64Array {
  const m = new Float64Array(DIMS);
  if (!list.length) return m;
  for (const c of list) for (let k = 0; k < DIMS; k++) m[k] += c.vec[k];
  for (let k = 0; k < DIMS; k++) m[k] /= list.length;
  return m;
}

export function slotDifference(a: Pick<BuildResult, 'itemIds'>, b: Pick<BuildResult, 'itemIds'>): number {
  let diff = 0;
  for (const s of SEARCH_ORDER) if ((a.itemIds[s] ?? null) !== (b.itemIds[s] ?? null)) diff++;
  return diff;
}

/**
 * Remove items that are dominated by at least `keep` other items of the same set class.
 * Item A dominates B when A >= B in every relevant dimension, with ties broken by list order
 * so that identical items keep their first `keep` copies. Removing such items never changes the
 * exact top-`keep` results: each build using B is matched or beaten by `keep` distinct builds.
 */
export function dominanceFilter(items: CandidateItem[], dims: number[], setClass: (c: CandidateItem) => number, keep: number): CandidateItem[] {
  const n = items.length;
  if (n <= keep || dims.length === 0) return items.slice();
  const cls = items.map(setClass);
  const dominatedBy = new Int32Array(n);
  for (let b = 0; b < n; b++) {
    const vb = items[b].vec;
    for (let a = 0; a < n && dominatedBy[b] < keep; a++) {
      if (a === b || cls[a] !== cls[b]) continue;
      const va = items[a].vec;
      let geq = true;
      let strict = false;
      for (const d of dims) {
        if (va[d] < vb[d] - 1e-12) {
          geq = false;
          break;
        }
        if (va[d] > vb[d] + 1e-12) strict = true;
      }
      if (geq && (strict || a < b)) dominatedBy[b]++;
    }
  }
  return items.filter((_, i) => dominatedBy[i] < keep);
}

/** Convenience: run a search to completion synchronously (tests, small problems). */
export function runSearch(req: SearchRequest): SearchReport {
  const s = new BranchAndBoundSearch(req);
  while (!s.step(10_000)) {
    /* keep going */
  }
  return s.report();
}
