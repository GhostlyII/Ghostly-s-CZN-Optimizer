/**
 * Separable upper bounds for the branch-and-bound search.
 *
 * Every character-screen stat is an affine function of the gear vector x (see calc/stats.ts), so
 *  - the weighted / shield / HP objectives are affine in x: F(x) = c0 + g·x exactly;
 *  - the damage objective is D = k · S(x) · E(x) · M(x) · C(x) · dmgMult with S, E, M positive affine
 *    and C = 1 + u·w (u = crit rate share, w = crit multiplier - 1). log S, log E, log M are concave.
 *    The bilinear u·w is replaced by its McCormick concave envelope over the box of reachable
 *    (u, w) values, giving a concave over-estimator log D̂ ≥ log D. The tangent plane of a concave
 *    function lies above it, so for any expansion point z0:
 *        log D(z) ≤ log D̂(z0) + g·(z - z0)          (g = gradient of log D̂ at z0, g ≥ 0)
 *    which is linear in z and therefore separable over slots: each remaining slot contributes
 *    max_i g·v_i. This bound is valid for every completion whose (u, w) lies in the box.
 *
 * z extends x with three conditional dimensions (combat-only Crit Chance, Crit DMG, DoT Crit DMG from sets).
 *
 * Kit damage (Weighted stats on the kit basis, and Damage) is a sum over damage parts with Potential 7
 * thresholds, so it is bounded by an optimistic product of the same shape: every Potential 7 bonus at
 * its largest value, every part with the largest crit bonus, DoT crit damage and "+X% damage" multiplier
 * of any part, and E[min(1, Crit Chance)] <= min(1, E[Crit Chance]) for the averaged combat-only crit (Jensen).
 * Damage (one hit) is a critical hit, so its crit factor is 1 + w (assumeCrit).
 */
import { kitComponents, kitMode, makeEvaluator, NO_CONDITIONAL, type ObjectiveEvaluator } from '../calc/objectives';
import { REFERENCE_HIT, skillMultiplierMax, statBonusMax } from '../calc/kit';
import { finalStatsFromVec, type FinalStats, type PreparedCharacter } from '../calc/stats';
import { DIMS, I } from '../calc/vectors';
import type { FinalStatId, StatId } from '../types';
import type { SearchRequest } from './types';

export const ZD = DIMS + 3;
export const Z_CR = DIMS;
export const Z_CD = DIMS + 1;
export const Z_CDD = DIMS + 2;

export interface Affine {
  c0: number;
  c: Float64Array;
}

/** Affine coefficients of every character-screen stat, derived from the one stat formula. */
export function affineFinals(p: PreparedCharacter): Record<FinalStatId, Affine> {
  const zero = finalStatsFromVec(p, new Float64Array(DIMS));
  const out = {} as Record<FinalStatId, Affine>;
  for (const k of Object.keys(zero) as FinalStatId[]) out[k] = { c0: zero[k], c: new Float64Array(DIMS) };
  const unit = new Float64Array(DIMS);
  for (let d = 0; d < DIMS; d++) {
    unit.fill(0);
    unit[d] = 1;
    const f = finalStatsFromVec(p, unit);
    for (const k of Object.keys(zero) as FinalStatId[]) out[k].c[d] = f[k] - zero[k];
  }
  return out;
}

export type BoundModel =
  | { kind: 'linear'; c0: number; g: Float64Array }
  | {
      kind: 'logDamage';
      k: number;
      S: Affine;
      E: Affine;
      M: Affine;
      cr0: number;
      cd0: number;
      mixDot: number;
      critModel: 'displayedIsTotalMultiplier' | 'bonusAddedToOne';
      /** Every hit crits (the Damage goal's one hit): the crit factor is 1 + w. */
      assumeCrit?: boolean;
    };

function affineCombo(parts: [number, Affine][]): Affine {
  const c = new Float64Array(DIMS);
  let c0 = 0;
  for (const [w, a] of parts) {
    c0 += w * a.c0;
    for (let d = 0; d < DIMS; d++) c[d] += w * a.c[d];
  }
  return { c0, c };
}

/** Build the bound model for a request, or null when only the generic bound can be used. */
export function buildBoundModel(req: SearchRequest, ev: ObjectiveEvaluator): BoundModel | null {
  if (req.softConstraints) return null;
  const o = req.objective;
  const p = req.prepared;
  const mode = kitMode(o);
  if (mode) return kitBoundModel(req, ev, mode);
  if (o.kind === 'weighted' || o.kind === 'shield' || o.kind === 'hp') {
    // Affine in x: derive c0 and g by finite differences of the evaluator, then verify affinity. Guide
    // priorities cap Crit Chance at 100%, which is concave: the same score without the cap is affine and
    // never below it, so it is a valid upper bound (the leaves are still scored with the cap).
    const evB = o.kind === 'weighted' ? makeEvaluator(req.formulas, p, o, { uncappedCrit: true }) : ev;
    const zero = new Float64Array(DIMS);
    const score = (x: Float64Array) => evB.score(finalStatsFromVec(p, x), NO_CONDITIONAL);
    const c0 = score(zero);
    const g = new Float64Array(ZD);
    const unit = new Float64Array(DIMS);
    for (let d = 0; d < DIMS; d++) {
      unit.fill(0);
      unit[d] = 1;
      g[d] = score(unit) - c0;
      if (g[d] < -1e-12) return null;
      if (g[d] < 0) g[d] = 0;
    }
    const probe = new Float64Array(DIMS).map((_, d) => 3 + ((d * 7) % 11));
    let lin = c0;
    for (let d = 0; d < DIMS; d++) lin += g[d] * probe[d];
    const actual = score(probe);
    if (Math.abs(actual - lin) > 1e-6 * Math.max(1, Math.abs(actual))) return null;
    return { kind: 'linear', c0, g };
  }
  return null;
}

/** Optimistic log-damage model for kit damage (see the file comment). */
function kitBoundModel(req: SearchRequest, ev: ObjectiveEvaluator, mode: 'expected' | 'peak'): BoundModel | null {
  const o = req.objective;
  const p = req.prepared;
  const effects = p.potential7 ?? [];
  // Potential 7 ATK/DEF/HP % bonuses at their largest, in the same bracket as the other Potential % nodes.
  const opt = {
    ...p,
    potential: {
      ...p.potential,
      atkPct: p.potential.atkPct + statBonusMax(effects, 'atkPct'),
      defPct: p.potential.defPct + statBonusMax(effects, 'defPct'),
      hpPct: p.potential.hpPct + statBonusMax(effects, 'hpPct'),
    },
  };
  const A = affineFinals(opt);
  const dmg = req.formulas.damage;
  const S = o.scaling === 'def' ? affineCombo([[dmg.defBased.atkCoefficient, A.atk], [dmg.defBased.defCoefficient, A.def]]) : A.atk;
  const elemKey = `${p.attribute}Dmg` as FinalStatId;
  const E = affineCombo([[0.01, A[elemKey]]]);
  E.c0 += 1 + statBonusMax(effects, elemKey as StatId) / 100;
  const all = kitComponents(o, p);
  const parts = mode === 'peak' ? [REFERENCE_HIT] : all;
  const extraMax = statBonusMax(effects, 'extraDmg');
  const dotMax = statBonusMax(effects, 'dotDmg');
  // M = sum over parts of share x card-bonus multiplier x (1 + Extra / DoT DMG%), affine in x.
  const terms: [number, Affine][] = [];
  let c0 = 0;
  for (const part of parts) {
    const w = part.share * skillMultiplierMax(part, effects);
    c0 += w * (1 + (part.extra ? extraMax : 0) / 100 + (part.dot ? dotMax : 0) / 100);
    if (part.extra) terms.push([w / 100, A.extraDmg]);
    if (part.dot) terms.push([w / 100, A.dotDmg]);
  }
  const M = affineCombo(terms);
  M.c0 += c0;
  const critBonus = Math.max(0, ...parts.map((x) => (x.crit ? x.critRateBonus : 0)));
  const cr0 = A.critRate.c0 + ev.partner.critRate + statBonusMax(effects, 'critRate') + critBonus;
  const cd0 = A.critDmg.c0 + ev.partner.critDmg + statBonusMax(effects, 'critDmg');
  if (!(S.c0 > 0) || [...S.c].some((v) => v < 0) || !(E.c0 > 0) || !(M.c0 > 0) || cr0 < 0 || cd0 < 0) return null;
  // 5.0.141: the chosen relics' Damage Amount is a constant multiplier of every build (the evaluator's partner state), so the bound keeps it.
  return { kind: 'logDamage', k: dmg.atkCoefficient * ev.partner.ampAll, S, E, M, cr0, cd0, mixDot: parts.some((x) => x.dot) ? 1 : 0, critModel: p.critModel, assumeCrit: mode === 'peak' };
}

export interface CritBox {
  crLo: number;
  crHi: number;
  cdLo: number;
  cdHi: number;
}

function dot(a: Float64Array, z: Float64Array, n = DIMS): number {
  let s = 0;
  for (let d = 0; d < n; d++) s += a[d] * z[d];
  return s;
}

/**
 * Linearise log D̂ at z0 (length ZD). Writes the gradient into gOut and returns log D̂(z0)
 * (without the set damage multiplier, which callers add as a separate optimistic constant).
 */
export function linearizeLogDamage(m: Extract<BoundModel, { kind: 'logDamage' }>, z0: Float64Array, box: CritBox, gOut: Float64Array): number {
  gOut.fill(0);
  const S0 = m.S.c0 + dot(m.S.c, z0);
  const E0 = m.E.c0 + dot(m.E.c, z0);
  const M0 = m.M.c0 + dot(m.M.c, z0);
  for (let d = 0; d < DIMS; d++) gOut[d] += m.S.c[d] / S0 + m.E.c[d] / E0 + m.M.c[d] / M0;

  const toU = (cr: number) => (m.assumeCrit ? 1 : Math.min(1, Math.max(0, cr / 100)));
  const toW = (cd: number) => (m.critModel === 'displayedIsTotalMultiplier' ? Math.max(0, cd / 100 - 1) : Math.max(0, cd / 100));
  const uL = toU(box.crLo);
  const uH = toU(box.crHi);
  const wL = toW(box.cdLo);
  const wH = toW(box.cdHi);
  const cr = m.cr0 + z0[I.critRate] + z0[Z_CR];
  const cd = m.cd0 + z0[I.critDmg] + z0[Z_CD] + m.mixDot * z0[Z_CDD];
  const u = toU(cr);
  const w = toW(cd);
  const p1 = uH * w + u * wL - uH * wL;
  const p2 = u * wH + uL * w - uL * wH;
  const usePieceOne = p1 <= p2;
  const Chat = 1 + Math.max(0, Math.min(p1, p2));
  const dCdu = usePieceOne ? wL : wH;
  const dCdw = usePieceOne ? uH : uL;
  const dudCR = !m.assumeCrit && cr < 100 ? 1 / 100 : 0; // supergradient of min(1, cr/100)
  const dwdCD = m.critModel === 'displayedIsTotalMultiplier' && cd < 100 ? 0 : 1 / 100;
  const gCR = (dCdu * dudCR) / Chat;
  const gCD = (dCdw * dwdCD) / Chat;
  gOut[I.critRate] += gCR;
  gOut[Z_CR] += gCR;
  gOut[I.critDmg] += gCD;
  gOut[Z_CD] += gCD;
  gOut[Z_CDD] += m.mixDot * gCD;
  return Math.log(m.k) + Math.log(S0) + Math.log(E0) + Math.log(M0) + Math.log(Chat);
}

/** Exact log-damage (without set multiplier) for testing the bound. */
export function exactLogDamage(m: Extract<BoundModel, { kind: 'logDamage' }>, z: Float64Array): number {
  const S0 = m.S.c0 + dot(m.S.c, z);
  const E0 = m.E.c0 + dot(m.E.c, z);
  const M0 = m.M.c0 + dot(m.M.c, z);
  const cr = m.assumeCrit ? 1 : Math.min(1, Math.max(0, (m.cr0 + z[I.critRate] + z[Z_CR]) / 100));
  const cdv = m.cd0 + z[I.critDmg] + z[Z_CD] + m.mixDot * z[Z_CDD];
  const w = m.critModel === 'displayedIsTotalMultiplier' ? Math.max(0, cdv / 100 - 1) : Math.max(0, cdv / 100);
  return Math.log(m.k) + Math.log(S0) + Math.log(E0) + Math.log(M0) + Math.log(1 + cr * w);
}

export type { FinalStats };
