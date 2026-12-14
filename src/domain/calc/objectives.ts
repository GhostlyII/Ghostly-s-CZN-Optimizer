import { damageScaleTerm } from './damageScale';
import { meanRoll } from './rolls';
import type { GameData } from '../gameData';
import type { BuildProfile, FinalStatId, Formulas, ObjectiveKind, Relation, StatId } from '../types';
import { componentsFromMix, REFERENCE_HIT, skillMultiplier, withPotential7, type KitComponent } from './kit';
import type { ActiveSetBonus } from './sets';
import { uptimeKey } from './sets';
import { elementStatFor, finalStatsFromVec, type FinalStats, type PreparedCharacter } from './stats';
import { emptyVec } from './vectors';

export interface ObjectiveConfig {
  kind: ObjectiveKind;
  /** Damage estimate: which stat scales the character's cards. */
  scaling: 'atk' | 'def';
  /**
   * Share of the character's damage dealt as Extra Attacks / DoT (only these benefit from Extra DMG% / DoT%).
   * `agony` is the part of `dot` that is Agony, which takes no "+X% damage" bonuses (absent = 0).
   */
  damageMix: { extraAttack: number; dot: number; agony?: number };
  /** Uptime/share (0..1) for each conditional set effect, keyed `${setId}#${effectIndex}`. */
  uptimes: Record<string, number>;
  /** Weighted objective: weight per character-screen stat (used when the basis is 'guide'). */
  weights: Partial<Record<FinalStatId, number>>;
  /**
   * What Weighted stats scores: 'kit' = the character's expected damage from their kit (damage dealers),
   * 'guide' = the guide's stat priorities as weights (supports). Absent in settings saved before 5.0.10:
   * see weightedBasis().
   */
  basis?: 'kit' | 'guide';
  /**
   * 5.0.141: how the chosen relics' in-combat lines count (relicCombat.ts), keyed `${relicId}#${effectIndex}`. Optional: a missing line
   * (or none saved) = the default, which relicLineState alone decides.
   */
  relicLines?: Record<string, { on?: boolean; stacks?: number }>;
  /**
   * 5.0.141 "Fully buffed": every condition met. Every combat-only set / partner bonus that counts at all counts at full uptime, every
   * relic condition is ticked and every relic stack counter is at its maximum. Optional, off when absent; the saved per-line settings stay.
   */
  fullyBuffed?: boolean;
}

/** Weighted stats' basis; settings saved before it existed count as kit damage when they value crit (a damage build). */
export function weightedBasis(cfg: Pick<ObjectiveConfig, 'basis' | 'weights'>): 'kit' | 'guide' {
  if (cfg.basis) return cfg.basis;
  return (cfg.weights.critRate ?? 0) > 0 || (cfg.weights.critDmg ?? 0) > 0 ? 'kit' : 'guide';
}

/**
 * Saved optimizer settings from before 5.0.10 have no Weighted basis: supports (the guides' team roles,
 * or a Support build) get guide priorities, everyone else kit damage. Returns null when nothing changes.
 */
export function fillWeightedBasis(
  gd: Pick<GameData, 'supportCharacters' | 'profilesByCharacter'>,
  account: { optimizerConfigs: Record<string, unknown>; characters: Record<string, { activeProfileId?: string | null } | undefined>; customProfiles: BuildProfile[] },
): Record<string, unknown> | null {
  let changed = false;
  const out = Object.fromEntries(
    Object.entries(account.optimizerConfigs).map(([cid, c]) => {
      const cfg = c as { objective?: Partial<ObjectiveConfig> } | null;
      if (!cfg?.objective || cfg.objective.basis) return [cid, c];
      const profiles = [...(gd.profilesByCharacter[cid] ?? []), ...account.customProfiles.filter((p) => p.characterId === cid)];
      const profile = profiles.find((p) => p.id === account.characters[cid]?.activeProfileId) ?? profiles[0];
      const support = gd.supportCharacters?.includes(cid) || profile?.role === 'support';
      changed = true;
      return [cid, { ...cfg, objective: { ...cfg.objective, basis: support ? 'guide' : 'kit' } }];
    }),
  );
  return changed ? out : null;
}

/** Which kit calculation an objective uses: expected damage (Weighted, kit basis), one hit (Damage), or none. */
export function kitMode(cfg: Pick<ObjectiveConfig, 'kind' | 'basis' | 'weights'>): 'expected' | 'peak' | null {
  if (cfg.kind === 'damage') return 'peak';
  if (cfg.kind === 'weighted' && weightedBasis(cfg) === 'kit') return 'expected';
  return null;
}

/** Conditional (combat-only) effects from active sets, already multiplied by uptime. */
export interface ConditionalState {
  critRate: number;
  /**
   * The same Crit Chance effects one by one, as flat pairs [uptime, full value, uptime, full value, ...],
   * so the 100% cap can apply while each is on (see cappedCritChance).
   */
  critFx: number[];
  critDmg: number;
  critDmgDot: number;
  /** "+X% damage" (Damage Amount) multipliers at their uptimes: for all damage except Agony, Extra Attacks only, DoT only. */
  ampAll: number;
  ampExtra: number;
  ampDot: number;
  /** The same bonuses added up in %, at the share of damage they lift (Weighted stats, guide basis). */
  dmgPct: number;
}

export const NO_CONDITIONAL: ConditionalState = Object.freeze({ critRate: 0, critFx: Object.freeze([]) as unknown as number[], critDmg: 0, critDmgDot: 0, ampAll: 1, ampExtra: 1, ampDot: 1, dmgPct: 0 });

/** A fresh, empty conditional state that may be changed (NO_CONDITIONAL is shared and frozen). */
export function emptyConditional(): ConditionalState {
  return { ...NO_CONDITIONAL, critFx: [] };
}

/**
 * Weighted goal: score per point of each combat-only bonus. Crit counts with the Crit weights, DoT
 * Crit DMG with the Crit DMG weight times the DoT share, and "Damage Amount" bonuses as the
 * character's attribute DMG% (an assumption: both add damage %).
 */
export interface ConditionalWeights {
  critRate: number;
  critDmg: number;
  critDmgDot: number;
  dmgPct: number;
}

/**
 * How often an effect counts. The Damage goal (one hit) counts every effect that can be on (uptime
 * above 0) in full; the other goals count it at its uptime.
 */
export function effectiveUptime(cfg: Pick<ObjectiveConfig, 'kind' | 'fullyBuffed'>, u: number): number {
  // Fully buffed (5.0.141): a bonus that counts at all counts in full; one switched off (or that does not apply to this character) stays off.
  return cfg.kind === 'damage' || cfg.fullyBuffed ? (u > 0 ? 1 : 0) : u;
}

/**
 * The equipped partner's combat-only crit bonuses at their uptimes (constant for a character), and (5.0.141) the chosen relics' Damage
 * Amount as an always-on "+X% damage" multiplier (the relics' other in-combat lines are already inside the In combat stats, see
 * PreparedCharacter.relicCombatVec).
 */
export function partnerCombat(p: Pick<PreparedCharacter, 'combatBonuses' | 'relicDamageAmount'>, cfg: Pick<ObjectiveConfig, 'uptimes' | 'kind' | 'fullyBuffed'> & Partial<Pick<ObjectiveConfig, 'damageMix'>>): ConditionalState {
  const out = emptyConditional();
  if (p.relicDamageAmount) {
    out.ampAll *= 1 + p.relicDamageAmount / 100;
    out.dmgPct += p.relicDamageAmount * damageBonusShare(cfg.damageMix ?? { extraAttack: 0, dot: 0 }, 'all');
  }
  for (const b of p.combatBonuses ?? []) {
    const v = cfg.uptimes[b.key];
    const u = effectiveUptime(cfg, v === undefined ? b.defaultUptime : Math.max(0, Math.min(1, v)));
    out[b.stat] += b.value * u;
    // Full value and uptime too, so the 100% Crit Chance cap applies while the effect is on (not to its average).
    if (b.stat === 'critRate' && u > 0) out.critFx.push(u, b.value);
  }
  return out;
}

/**
 * Crit chance (0..1) with the 100% cap applied per state. Each combat-only Crit Chance effect (sets and
 * partner) keeps its own uptime. How they overlap is not known, so they are taken as nested (REVIEW-010):
 * a shorter effect is only on while every longer one is on. That keeps each effect's own uptime (an
 * always-on effect is always on) and is the cautious choice, as overlapping effects waste the most above
 * 100%. States: between consecutive uptimes, the effects with at least that uptime are on.
 */
export function cappedCritChance(baseCr: number, c: ConditionalState, pc: ConditionalState): number {
  const clamp = (x: number) => Math.min(1, Math.max(0, x / 100));
  const n = (c.critFx.length + pc.critFx.length) / 2;
  if (n === 0) return clamp(baseCr + c.critRate + pc.critRate);
  const ups: number[] = [];
  const vals: number[] = [];
  for (const fx of [c.critFx, pc.critFx])
    for (let i = 0; i < fx.length; i += 2) {
      // insertion by uptime, longest first
      let k = ups.length;
      while (k > 0 && ups[k - 1] < fx[i]) k--;
      ups.splice(k, 0, fx[i]);
      vals.splice(k, 0, fx[i + 1]);
    }
  let chance = (1 - Math.min(1, ups[0])) * clamp(baseCr);
  let on = baseCr;
  for (let k = 0; k < ups.length; k++) {
    on += vals[k];
    chance += (Math.min(1, ups[k]) - (k + 1 < ups.length ? Math.min(1, ups[k + 1]) : 0)) * clamp(on);
  }
  return chance;
}

export function uptimeFor(cfg: Pick<ObjectiveConfig, 'uptimes' | 'kind' | 'fullyBuffed'>, setId: string, idx: number, fallback: number): number {
  const v = cfg.uptimes[uptimeKey(setId, idx)];
  return effectiveUptime(cfg, v === undefined ? fallback : Math.max(0, Math.min(1, v)));
}

/**
 * Share of the character's damage a "+X% damage" (Damage Amount) bonus lifts. Agony takes no such
 * bonuses (Vribbels CZN Optimizer, docs/game_formulas.md §3.4), so its share is left out.
 */
export function damageBonusShare(mix: ObjectiveConfig['damageMix'], appliesTo: 'all' | 'extraAttack' | 'dot' | undefined): number {
  const agony = Math.max(0, Math.min(mix.dot, mix.agony ?? 0));
  if (appliesTo === 'extraAttack') return mix.extraAttack;
  if (appliesTo === 'dot') return mix.dot - agony;
  return 1 - agony;
}

export function conditionalFromSets(active: Pick<ActiveSetBonus, 'setId' | 'effects' | 'multiplicity'>[], cfg: ObjectiveConfig): ConditionalState {
  const out = emptyConditional();
  for (const a of active) {
    a.effects.forEach((e, idx) => {
      if (e.kind === 'stat') return;
      const up = uptimeFor(cfg, a.setId, idx, e.defaultUptime);
      const u = up * a.multiplicity;
      if (e.kind === 'conditionalStat') {
        if (e.stat === 'critRate') {
          out.critRate += e.value * u;
          if (up > 0) out.critFx.push(up, e.value * a.multiplicity);
        } else if (e.stat === 'critDmg') {
          if (e.appliesTo === 'dot') out.critDmgDot += e.value * u;
          else out.critDmg += e.value * u;
        }
      } else {
        const amp = 1 + (u * e.value) / 100;
        if (e.appliesTo === 'extraAttack') out.ampExtra *= amp;
        else if (e.appliesTo === 'dot') out.ampDot *= amp;
        else out.ampAll *= amp;
        out.dmgPct += u * damageBonusShare(cfg.damageMix, e.appliesTo) * e.value;
      }
    });
  }
  return out;
}

/** One "average legendary roll" of each stat, expressed in character-screen units. Used to normalise weighted scores. */
export const ROLL_UNITS: Record<FinalStatId, number> = {
  // 5.0.137: derived from the one exact-mean roll table (rolls.ts meanRoll); element DMG is a main stat only, so it keeps its own unit.
  atk: meanRoll('atkFlat'),
  def: meanRoll('defFlat'),
  hp: meanRoll('hpFlat'),
  critRate: meanRoll('critRate'),
  critDmg: meanRoll('critDmg'),
  egoRecovery: meanRoll('egoRecovery'),
  extraDmg: meanRoll('extraDmg'),
  dotDmg: meanRoll('dotDmg'),
  passionDmg: 2.2,
  orderDmg: 2.2,
  justiceDmg: 2.2,
  voidDmg: 2.2,
  instinctDmg: 2.2,
};

export interface ObjectiveEvaluator {
  kind: ObjectiveKind;
  /** Score for character-screen stats plus conditional state. Higher is better. Monotone non-decreasing in every gear stat. */
  score(f: FinalStats, cond: ConditionalState): number;
  /** Component values used for explanation: expected kit damage, one-hit damage, shield, HP and the guide-weights score. */
  components(f: FinalStats, cond: ConditionalState): { damage: number; peak: number; shield: number; hp: number; weighted: number };
  baseline: FinalStats;
  unitLabel: string;
  exact: boolean;
  description: string;
  /** Weighted goal only: how combat-only bonuses add to the score (linear, see ConditionalWeights). */
  condWeights: ConditionalWeights | null;
  /** The partner's combat-only crit at its uptimes, already inside score(). */
  partner: ConditionalState;
}

export type EvaluatorFormulas = Pick<Formulas, 'damage' | 'shieldHeal'>;

/** The damage parts the kit goals use: from the damage mix, with Potential 7 card bonuses matched to them. */
export function kitComponents(cfg: Pick<ObjectiveConfig, 'damageMix'>, p: Pick<PreparedCharacter, 'potential7'>): KitComponent[] {
  return componentsFromMix(cfg.damageMix, p.potential7 ?? []);
}

/**
 * opts.uncappedCrit: score Crit Chance without the 100% cap (guide priorities only). The optimizer uses it
 * for its linear upper bound: the capped score is never above the uncapped one.
 */
export function makeEvaluator(formulas: EvaluatorFormulas, p: PreparedCharacter, cfg: ObjectiveConfig, opts: { uncappedCrit?: boolean } = {}): ObjectiveEvaluator {
  const dmgK = formulas.damage;
  const elemKey = elementStatFor(p.attribute);
  const baseline = finalStatsFromVec(p, emptyVec());
  const shieldK = formulas.shieldHeal;
  const pc = partnerCombat(p, cfg);
  const parts = kitComponents(cfg, p);
  const effects = p.potential7 ?? [];
  const totalMult = p.critModel === 'displayedIsTotalMultiplier';

  /**
   * Kit damage per 100% card before enemy defense (Prydwen's formula, the game's 0.36 coefficient).
   * 'expected': every damage part at its share, crit averaged; combat-only Crit Chance is treated as one
   * block that is either on or off (on as often as its average says), with the 100% cap applied in each
   * state. 'peak': one hit of the main damage part, as a critical hit, with every effect that can be on.
   */
  const kitDamage = (f0: FinalStats, c: ConditionalState, mode: 'expected' | 'peak'): number => {
    const { finals: f, skill } = withPotential7(p, f0, effects);
    const scaleTerm = damageScaleTerm(cfg.scaling === 'def', f.atk, f.def, dmgK.defBased);
    const elem = 1 + f[elemKey] / 100;
    const cdAll = f.critDmg + c.critDmg + pc.critDmg;
    let total = 0;
    for (const part of mode === 'peak' ? [REFERENCE_HIT] : parts) {
      const bonus = 1 + (part.extra ? f.extraDmg : 0) / 100 + (part.dot ? f.dotDmg : 0) / 100;
      const amp = (part.agony ? 1 : c.ampAll * pc.ampAll) * (part.extra ? c.ampExtra : 1) * (part.dot && !part.agony ? c.ampDot : 1) * skillMultiplier(part, skill);
      let crit = 1;
      if (part.crit) {
        const cd = cdAll + (part.dot ? c.critDmgDot : 0);
        const w = Math.max(0, totalMult ? cd / 100 - 1 : cd / 100);
        const u = mode === 'expected' ? cappedCritChance(f.critRate + part.critRateBonus, c, pc) : 1;
        crit = 1 + u * w;
      }
      total += (mode === 'peak' ? 1 : part.share) * bonus * amp * crit;
    }
    return scaleTerm * dmgK.atkCoefficient * elem * total;
  };
  const shield = (f: FinalStats): number => shieldK.coefficient * (p.base.def + shieldK.additionalDefEfficiency * Math.max(0, f.def - p.base.def));
  const weighted = (f: FinalStats): number => {
    let s = 0;
    for (const [k, w] of Object.entries(cfg.weights) as [FinalStatId, number][]) {
      // Negative weights are ignored: every objective must be non-decreasing in every stat, which the
      // optimizer's pruning relies on (and "less of a stat is better" is never true for gear stats here).
      if (!(w > 0)) continue;
      s += (w * (f[k] - baseline[k])) / ROLL_UNITS[k];
    }
    return s;
  };
  const wPos = (k: FinalStatId) => Math.max(0, cfg.weights[k] ?? 0) / ROLL_UNITS[k];
  const mixDot = parts.reduce((s, x) => s + (x.dot ? x.share : 0), 0);
  const cw: ConditionalWeights = { critRate: wPos('critRate'), critDmg: wPos('critDmg'), critDmgDot: mixDot * wPos('critDmg'), dmgPct: wPos(elemKey as FinalStatId) };
  const condTerm = (c: ConditionalState) => cw.critRate * c.critRate + cw.critDmg * c.critDmg + cw.critDmgDot * c.critDmgDot + cw.dmgPct * c.dmgPct;
  const partnerTerm = condTerm(pc);
  /**
   * Guide priorities with Crit Chance above 100% worth nothing (the owner, 2026-10-18): the Crit Chance part of the
   * score counts the capped crit chance (gear, sets and partner together, capped per state) instead of
   * adding each source linearly.
   */
  const guideScore = (f: FinalStats, c: ConditionalState): number => {
    const linear = weighted(f) + condTerm(c) + partnerTerm;
    if (opts.uncappedCrit || !(cw.critRate > 0)) return linear;
    const linearCr = cw.critRate * (f.critRate - baseline.critRate + c.critRate + pc.critRate);
    const cappedCr = cw.critRate * (cappedCritChance(f.critRate, c, pc) * 100 - baseline.critRate);
    return linear - linearCr + cappedCr;
  };

  const components = (f: FinalStats, c: ConditionalState) => ({
    damage: kitDamage(f, c, 'expected'),
    peak: kitDamage(f, c, 'peak'),
    shield: shield(f),
    hp: f.hp,
    weighted: guideScore(f, c),
  });
  const scaling = cfg.scaling === 'def' ? 'DEF-based (0.3 x ATK + 2.1 x DEF)' : 'ATK-based';

  switch (cfg.kind) {
    case 'damage':
      return {
        kind: 'damage',
        score: (f, c) => kitDamage(f, c, 'peak'),
        components,
        baseline,
        unitLabel: 'damage of one 100% hit (crit)',
        exact: false,
        description: `Damage of a basic damage card with a 100% coefficient (${scaling}), as a critical hit, before the enemy's damage reduction: a direct hit (no Extra Attack or DoT bonuses), every combat-only bonus that can be on counted in full, and Potential 7 stat bonuses at your stats. Prydwen's damage formula with the game's own coefficient. The crit chance is shown with the stats; this value assumes the hit crits.`,
        condWeights: null,
        partner: pc,
      };
    case 'shield':
      return {
        kind: 'shield',
        score: (f) => shield(f),
        components,
        baseline,
        unitLabel: 'shield/heal per 100% card',
        exact: true,
        description: "Shield/heal value of a 100% card: 0.3 x (Base DEF + 0.5 x Additional DEF).",
        condWeights: null,
        partner: pc,
      };
    case 'hp':
      return { kind: 'hp', score: (f) => f.hp, components, baseline, unitLabel: 'HP', exact: true, description: 'Maximum HP on the character screen.', condWeights: null, partner: pc };
    case 'weighted':
    default:
      if (weightedBasis(cfg) === 'kit') {
        return {
          kind: 'weighted',
          score: (f, c) => kitDamage(f, c, 'expected'),
          components,
          baseline,
          unitLabel: 'expected damage per 100% card',
          exact: false,
          description: `Expected damage of a 100% ${scaling} card over a fight, before enemy defense (the enemy is treated as having 0 defense), from this character's kit: ${parts.map((x) => `${x.label.toLowerCase()} ${Math.round(x.share * 100)}%`).join(', ')}; crit averaged (Crit Chance capped at 100%), combat-only bonuses at how often they apply, and Potential 7 at your stats. An estimate from the damage mix below, not a game value.`,
          condWeights: null,
          partner: pc,
        };
      }
      return {
        kind: 'weighted',
        score: guideScore,
        components,
        baseline,
        unitLabel: 'preset score',
        exact: false,
        description: "The guide's stat priorities as weights: sum of (weight x stat gained from gear), each stat measured in average legendary sub-stat rolls, plus combat-only set and partner bonuses at how often they apply (damage bonuses count as attribute DMG%). The default for Support builds. A guide-match heuristic, not a game damage value.",
        condWeights: cw,
        partner: pc,
      };
  }
}

export interface StatConstraint {
  stat: FinalStatId;
  /** Absent in legacy/custom targets: use in-combat stats. Guide goals use the game screen. */
  basis?: 'screen' | 'combat';
  min?: number;
  max?: number;
  /** An optional goal: needed for S and up, not for A. 5.0.133: it only ranks builds; searchConstraints leaves it out of the search. */
  optional?: boolean;
}

export interface ConstraintResult {
  ok: boolean;
  /** Sum of misses measured in roll units (0 when every constraint is met). */
  shortfall: number;
  details: { stat: FinalStatId; basis: 'screen' | 'combat'; value: number; min?: number; max?: number; ok: boolean; nearThreshold: boolean; optional?: boolean }[];
}

export function constraintValue(f: FinalStats, c: StatConstraint, screen?: FinalStats): number {
  if (c.basis !== 'screen') return f[c.stat];
  if (!screen) throw new Error('Game-screen stat goals require screen values.');
  return screen[c.stat];
}

/**
 * 5.0.137: one 100% card hit (the reference hit the Damage goal scores: no Extra Attack or DoT bonuses, enemy defense
 * not counted) as a normal hit, a crit hit and the average at the capped crit chance. Read-only; `crit` is exactly what the
 * Damage goal scores for the same build.
 */
export function referenceHit(formulas: EvaluatorFormulas, p: PreparedCharacter, cfg: ObjectiveConfig, f0: FinalStats, c: ConditionalState): { normal: number; crit: number; average: number; critChance: number } {
  const dmgK = formulas.damage;
  const elemKey = elementStatFor(p.attribute);
  const pc = partnerCombat(p, cfg);
  const totalMult = p.critModel === 'displayedIsTotalMultiplier';
  const { finals: f, skill } = withPotential7(p, f0, p.potential7 ?? []);
  const part = REFERENCE_HIT;
  const scaleTerm = damageScaleTerm(cfg.scaling === 'def', f.atk, f.def, dmgK.defBased);
  const elem = 1 + f[elemKey] / 100;
  const cd = f.critDmg + c.critDmg + pc.critDmg;
  const w = Math.max(0, totalMult ? cd / 100 - 1 : cd / 100);
  const bonus = 1 + (part.extra ? f.extraDmg : 0) / 100 + (part.dot ? f.dotDmg : 0) / 100;
  const amp = (part.agony ? 1 : c.ampAll * pc.ampAll) * (part.extra ? c.ampExtra : 1) * (part.dot && !part.agony ? c.ampDot : 1) * skillMultiplier(part, skill);
  const at = (crit: number) => scaleTerm * dmgK.atkCoefficient * elem * (1 * bonus * amp * crit);
  const u = cappedCritChance(f.critRate + part.critRateBonus, c, pc);
  return { normal: at(1), crit: at(1 + 1 * w), average: at(1 + u * w), critChance: u };
}

/**
 * The hit numbers shown in the grid and in Details: a hypothetical max hit, as the Damage goal counts it (every combat-only bonus that can be on
 * is fully on). Always scored with the Damage goal's semantics, whatever goal the build is searched with; `crit` equals that goal's score.
 */
export function maxHit(formulas: EvaluatorFormulas, p: PreparedCharacter, cfg: ObjectiveConfig, finals: FinalStats, active: Pick<ActiveSetBonus, 'setId' | 'effects' | 'multiplicity'>[]): ReturnType<typeof referenceHit> {
  const d: ObjectiveConfig = { ...cfg, kind: 'damage' };
  return referenceHit(formulas, p, d, finals, conditionalFromSets(active, d));
}

export interface DamagePart {
  id: string;
  label: string;
  /** Share of the card damage that is this part in the damage mix the objective uses (the mix itself, before any bonus). */
  mix: number;
  /** This part's share of the expected damage (value / the sum of all values), 0..1. */
  share: number;
  /** This part's damage, in the units of components().damage; the values add up to it. */
  value: number;
  /** A DoT part (Fracture or Agony), shown under one DoT row. */
  dot?: boolean;
}

/**
 * 5.0.137: the expected damage (components().damage) split by the damage mix parts (direct hits, Extra Attacks, DoT, Agony), read-only.
 * The same arithmetic as kitDamage's 'expected' mode, one part at a time; the values add up to components().damage (tested).
 */
export function damageParts(formulas: EvaluatorFormulas, p: PreparedCharacter, cfg: ObjectiveConfig, f0: FinalStats, c: ConditionalState): DamagePart[] {
  const dmgK = formulas.damage;
  const elemKey = elementStatFor(p.attribute);
  const pc = partnerCombat(p, cfg);
  const totalMult = p.critModel === 'displayedIsTotalMultiplier';
  const { finals: f, skill } = withPotential7(p, f0, p.potential7 ?? []);
  const scale = damageScaleTerm(cfg.scaling === 'def', f.atk, f.def, dmgK.defBased) * dmgK.atkCoefficient * (1 + f[elemKey] / 100);
  const cdAll = f.critDmg + c.critDmg + pc.critDmg;
  const raw = kitComponents(cfg, p).map((part) => {
    const bonus = 1 + (part.extra ? f.extraDmg : 0) / 100 + (part.dot ? f.dotDmg : 0) / 100;
    const amp = (part.agony ? 1 : c.ampAll * pc.ampAll) * (part.extra ? c.ampExtra : 1) * (part.dot && !part.agony ? c.ampDot : 1) * skillMultiplier(part, skill);
    let crit = 1;
    if (part.crit) {
      const cd = cdAll + (part.dot ? c.critDmgDot : 0);
      const w = Math.max(0, totalMult ? cd / 100 - 1 : cd / 100);
      crit = 1 + cappedCritChance(f.critRate + part.critRateBonus, c, pc) * w;
    }
    return { id: part.id, label: part.label, dot: part.dot, mix: part.share, value: scale * (part.share * bonus * amp * crit) };
  });
  const total = raw.reduce((s, x) => s + x.value, 0);
  return raw.map((x) => ({ ...x, share: total > 0 ? x.value / total : 0 }));
}

export function checkConstraints(f: FinalStats, cons: StatConstraint[], screen?: FinalStats): ConstraintResult {
  let shortfall = 0;
  const details = cons.map((c) => {
    const v = constraintValue(f, c, screen);
    let ok = true;
    let near = false;
    if (c.min !== undefined) {
      if (v < c.min - 1e-9) {
        ok = false;
        shortfall += (c.min - v) / ROLL_UNITS[c.stat];
      }
      if (Math.abs(v - c.min) < 1) near = true;
    }
    if (c.max !== undefined) {
      if (v > c.max + 1e-9) {
        ok = false;
        shortfall += (v - c.max) / ROLL_UNITS[c.stat];
      }
      if (Math.abs(v - c.max) < 1) near = true;
    }
    return { stat: c.stat, basis: c.basis ?? 'combat', value: v, min: c.min, max: c.max, ok, nearThreshold: near, optional: !!c.optional };
  });
  return { ok: details.every((d) => d.ok), shortfall, details };
}

/**
 * Support builds are scored by the guide's priorities (their value is not their own damage). DPS and offensive
 * builds by their kit's damage, also for characters the teams list as supports (the owner, 2026-11-04/05).
 */
export function defaultBasis(profile: BuildProfile | null): 'kit' | 'guide' {
  return profile?.role === 'support' ? 'guide' : 'kit';
}

const REL_FACTOR: Record<Exclude<Relation, null>, number> = { '>=': 0.9, '>': 0.75, '>>': 0.5, '>>>': 0.35 };

/** Turn a priority order like "A > B = C >= D" into weights (1, 0.75, 0.75, 0.675). Documented heuristic. */
export function priorityWeights(tiers: { stats: StatId[]; rel: Relation }[] | undefined): Partial<Record<StatId, number>> {
  const out: Partial<Record<StatId, number>> = {};
  let w = 1;
  (tiers ?? []).forEach((t, i) => {
    if (i > 0 && t.rel) w *= REL_FACTOR[t.rel];
    for (const s of t.stats) if (out[s] === undefined) out[s] = Math.round(w * 1000) / 1000;
  });
  return out;
}

/** Character-screen weights derived from a profile's sub-stat and main-stat priorities. */
export function weightsFromProfile(profile: BuildProfile, attribute: string): Partial<Record<FinalStatId, number>> {
  const sw = priorityWeights(profile.substats?.tiers);
  const w: Partial<Record<FinalStatId, number>> = {};
  const max = (...v: (number | undefined)[]) => Math.max(0, ...v.map((x) => x ?? 0));
  w.atk = max(sw.atkFlat, sw.atkPct);
  w.def = max(sw.defFlat, sw.defPct);
  w.hp = max(sw.hpFlat, sw.hpPct);
  w.critRate = sw.critRate ?? 0;
  w.critDmg = sw.critDmg ?? 0;
  w.egoRecovery = sw.egoRecovery ?? 0;
  w.extraDmg = sw.extraDmg ?? 0;
  w.dotDmg = sw.dotDmg ?? 0;
  const elemStat = `${attribute}Dmg` as StatId;
  const desire = priorityWeights(profile.mainStats.desire?.tiers);
  if (desire[elemStat]) w[`${attribute}Dmg` as FinalStatId] = desire[elemStat];
  // Main-stat-only preferences (e.g. HP% on Ideal for supports) still mean the stat matters.
  for (const slot of ['ideal', 'desire', 'imagination'] as const) {
    const mw = priorityWeights(profile.mainStats[slot]?.tiers);
    for (const [s, v] of Object.entries(mw) as [StatId, number][]) {
      const key: FinalStatId | null = s === 'atkPct' ? 'atk' : s === 'defPct' ? 'def' : s === 'hpPct' ? 'hp' : s === 'critRate' || s === 'critDmg' || s === 'egoRecovery' ? s : null;
      if (key && !(w[key] && w[key]! > 0)) w[key] = Math.round(v * 0.75 * 1000) / 1000;
    }
  }
  for (const k of Object.keys(w) as FinalStatId[]) if (!w[k]) delete w[k];
  return w;
}

/** The 2-piece set whose condition (Agony on the target) the team, not the wearer's deck, decides. */
const TEAM_AGONY_SET = 'cursed-corpse';

export function defaultUptimes(gd: GameData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of gd.sets) s.effects.forEach((e, i) => {
    if (e.kind !== 'stat') out[uptimeKey(s.id, i)] = e.defaultUptime;
  });
  return out;
}

/**
 * Default scoring goal. `goal: 'weighted'` (the app default) scores with the profile's stat weights;
 * `'profile'` uses the goal the build profile names (damage for most attackers).
 */
export function defaultObjectiveConfig(gd: GameData, profile: BuildProfile | null, attribute: string, goal: 'weighted' | 'profile' = 'weighted'): ObjectiveConfig {
  const uptimes = defaultUptimes(gd);
  const focus = profile ? gd.characterFocus?.[profile.characterId] : undefined;
  if (focus) {
    // Shares read off this character's deck (character-focus.json): a conditional set it does not
    // list does nothing for this deck. Cursed Corpse needs Agony on the target, which a teammate
    // usually applies, so it keeps its generic share unless the character applies Agony itself.
    for (const s of gd.sets) s.effects.forEach((e, i) => {
      if (e.kind === 'stat') return;
      if (s.id === TEAM_AGONY_SET && !(focus.agony > 0)) return;
      uptimes[uptimeKey(s.id, i)] = focus.setShares[s.id] ?? 0;
    });
  } else if (profile) {
    // 4-piece sets are only recommended for characters that can trigger them reliably, so their
    // conditions are assumed to be met 80% of the time for this character. (2-piece conditional sets
    // such as Cursed Corpse depend on the team, so they keep their generic defaults.)
    for (const opt of profile.setOptions) for (const s of opt.sets) {
      const def = gd.setById[s.setId];
      if (!def || def.pieces !== 4) continue;
      def.effects.forEach((e, i) => {
        if (e.kind !== 'stat') uptimes[uptimeKey(s.setId, i)] = Math.max(uptimes[uptimeKey(s.setId, i)] ?? 0, 0.8);
      });
    }
  }
  // Effects for another attribute's cards (e.g. Snowflake's Justice bonus) do nothing for this character.
  for (const s of gd.sets) s.effects.forEach((e, i) => {
    if (e.kind !== 'stat' && e.attribute && e.attribute !== attribute) uptimes[uptimeKey(s.id, i)] = 0;
  });
  return {
    // A built-in support build whose kit has a shield / heal opens on that goal (game round, 2026-12-05); every other build follows the goal setting.
    kind: profile && !profile.custom && profile.defaultObjective === 'shield' ? 'shield' : goal === 'weighted' ? 'weighted' : profile?.defaultObjective ?? 'damage',
    basis: defaultBasis(profile),
    scaling: profile?.role === 'dps-def' ? 'def' : 'atk',
    // A custom profile's own mix wins; otherwise the deck's shares, then the guide profile's estimate.
    damageMix: focus && !profile?.custom ? { extraAttack: focus.extraAttack, dot: focus.dot, agony: focus.agony } : { extraAttack: profile?.damageMix.extraAttack ?? 0, dot: profile?.damageMix.dot ?? 0 },
    uptimes,
    weights: profile ? weightsFromProfile(profile, attribute) : { atk: 1, critRate: 1, critDmg: 1 },
  };
}
