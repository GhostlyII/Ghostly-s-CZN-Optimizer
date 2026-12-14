/**
 * The character's kit, as the damage goals see it: the parts their damage comes from and the
 * Potential 7 bonuses that switch on at a stat threshold.
 *
 * Damage parts ("components") are shares of the character's raw damage coefficients, each with its own
 * rules: Extra Attacks take Extra DMG%, DoT takes DoT DMG%, Agony takes no "+X% damage" set effects,
 * and a part can be unable to crit or have its own crit bonus. Without a hand-made kit the parts come
 * from the damage mix (Vribbels' deck shares or the guide's estimate): direct hits, Extra Attacks, DoT
 * and Agony.
 *
 * Potential 7 values come from the game's own tables (game-tables.json, import_game_tables.py): a bonus
 * when a stat reaches a threshold ("700 or higher"), sometimes growing with the amount above it up to a
 * cap. The check uses the character's Details-page value (before partner % passives and manual bonuses),
 * rounded like the game shows it. Growth comes in the steps the game text names ("for every 50 ATK
 * exceeding 700, +1%"): the owner confirmed that potentials scale exactly as the text describes (2026-10-18).
 */
import type { FinalStatId, StatId } from '../types';
import type { FinalStats, PreparedCharacter } from './stats';
import { I } from './vectors';

export type ThresholdCheck = 'atk' | 'def' | 'hp' | 'critRate' | 'critDmg' | 'egoRecovery' | 'extraDmg' | 'dotDmg';

export type Potential7Target =
  | { kind: 'stat'; stat: StatId }
  /** extraAttack: the cards are Extra Attacks in the game's tables (matched to the kit's Extra Attack share). */
  | { kind: 'skill'; skillEffects: string[]; extraAttack?: boolean }
  | { kind: 'card'; id: string }
  | { kind: 'unsupported'; id: string };

export interface Potential7Effect {
  id: string;
  /** The stat the game checks; null = always on. */
  check: ThresholdCheck | null;
  threshold: number;
  /** Fixed bonus once the threshold is reached. */
  add?: number;
  /** Bonus per point above the threshold, capped at `max`. */
  perExcess?: number;
  max?: number;
  /** Growth comes in whole steps of this many points (from the game text); absent = continuous. */
  step?: number;
  target: Potential7Target;
}

export interface Potential7 {
  text: string;
  effects: Potential7Effect[];
}

export interface KitComponent {
  id: string;
  label: string;
  /** Share of the character's raw damage coefficients (the shares add up to 1). */
  share: number;
  /** Takes Extra DMG% (and Extra-Attack-only set effects). */
  extra: boolean;
  /** Takes DoT DMG% (and DoT-only set effects / DoT crit damage). */
  dot: boolean;
  /** Agony: takes no "+X% damage" set effects. */
  agony: boolean;
  /** False for damage that cannot crit. */
  crit: boolean;
  /** Extra Crit Chance (percentage points) for this part only. */
  critRateBonus: number;
  /** The game's skill effects this part is made of (for Potential 7 bonuses that target cards). */
  skillEffects?: string[];
}

/**
 * The damage parts implied by a damage mix (shares of Extra Attack, DoT and the Agony part of DoT).
 * Potential 7 card bonuses on Extra Attack cards lift the Extra Attack share: for the characters that
 * have one (Veronica's Ballistas, Renoa's Dirge Bullets) that share is those cards. Bonuses on other
 * single cards are not applied: the app does not know what share of the damage that card deals.
 */
export function componentsFromMix(mix: { extraAttack: number; dot: number; agony?: number }, effects: Potential7Effect[] = []): KitComponent[] {
  let e = Math.max(0, mix.extraAttack);
  let d = Math.max(0, mix.dot);
  // The sliders are independent; shares above 100% in total are scaled down to 100%.
  const over = e + d;
  if (over > 1) {
    e /= over;
    d /= over;
  }
  const a = Math.max(0, Math.min(d, (mix.agony ?? 0) * (over > 1 ? 1 / over : 1)));
  const base = { extra: false, dot: false, agony: false, crit: true, critRateBonus: 0 };
  const parts: KitComponent[] = [
    { ...base, id: 'direct', label: 'Direct hits', share: Math.max(0, 1 - e - d) },
    { ...base, id: 'extra', label: 'Extra Attacks', share: e, extra: true, skillEffects: effects.flatMap((x) => (x.target.kind === 'skill' && x.target.extraAttack ? x.target.skillEffects : [])) },
    // The game's two DoT effects: Fracture (the DoT share that is not Agony) and Agony (takes no "+X% damage" set effects).
    { ...base, id: 'dot', label: 'Fracture', share: d - a, dot: true },
    { ...base, id: 'agony', label: 'Agony', share: a, dot: true, agony: true },
  ];
  const used = parts.filter((c) => c.share > 1e-12);
  return used.length ? used : [parts[0]];
}

/**
 * The hit the Damage goal measures (the owner, 2026-10-18): a basic damage card with a 100% coefficient, a
 * direct hit. It takes no Extra Attack / DoT bonuses and no card-specific Potential bonus.
 */
export const REFERENCE_HIT: KitComponent = { id: 'reference', label: 'Basic damage card (100%)', share: 1, extra: false, dot: false, agony: false, crit: true, critRateBonus: 0 };

/** Effects the damage goals can apply (stat bonuses, and card bonuses a kit maps to a damage part). */
export function usableEffects(p7: Potential7 | undefined): Potential7Effect[] {
  return (p7?.effects ?? []).filter((e) => e.target.kind === 'stat' || e.target.kind === 'skill');
}

/** The bonus one effect gives at a checked value. */
export function effectValue(e: Potential7Effect, value: number): number {
  if (e.check === null) return e.add ?? 0;
  if (value < e.threshold - 1e-9) return 0;
  if (e.perExcess !== undefined) {
    const excess = Math.max(0, value - e.threshold);
    const counted = e.step ? Math.floor(excess / e.step + 1e-9) * e.step : excess;
    return Math.min(e.max ?? Infinity, counted * e.perExcess);
  }
  return e.add ?? 0;
}

/** The largest bonus an effect can give (for the optimizer's upper bounds). */
export function effectMax(e: Potential7Effect): number {
  return e.perExcess !== undefined ? (e.max ?? 0) : (e.add ?? 0);
}

/**
 * How many points of Attack / Defense / Max HP one percent added to the stat's inner bracket is worth in this build:
 * (own base, plus the partner's flat part when it scales) x 1% x (1 + the outer % multiplier). One function for the Potential 7 check and the
 * Fully buffed column, so a relic's Attack line is worth the same everywhere.
 */
export function scaledPctWorth(p: PreparedCharacter, key: 'atk' | 'def' | 'hp'): number {
  const inner = p.partnerFlatScaled ? p.base[key] + p.partner[key] : p.base[key];
  const outerPct = key === 'atk' ? p.partner.atkPct + p.extra.atkPct : key === 'def' ? p.partner.defPct + p.extra.defPct : p.partner.hpPct + p.extra.hpPct;
  return (inner / 100) * (1 + outerPct / 100);
}

/** `scaledPctWorth` keyed by the relic line's stat, as fullyBuffed() takes it. */
export const relicPctWorthOf = (p: PreparedCharacter) => (stat: 'atkPct' | 'defPct' | 'hpPct'): number => scaledPctWorth(p, stat === 'atkPct' ? 'atk' : stat === 'defPct' ? 'def' : 'hp');

/** The value the game checks: the Details page (before combat), ATK/DEF/HP rounded like the game shows them. */
export function checkedValue(p: PreparedCharacter, f: FinalStats, stat: ThresholdCheck): number {
  const e = p.extra;
  // 5.0.141: the relics' in-combat lines (relicCombatVec) are not on the Details page, so Potential 7 thresholds read the value without them
  // (the owner: guide goals are always checked Before combat). Additive stats lose C[i]; ATK / DEF / HP lose the part the same % added to the
  // inner bracket (inner x C% x (1 + outer %)).
  const C = p.relicCombatVec;
  const inCombat = (key: 'atk' | 'def' | 'hp', pctIndex: number) => (C?.[pctIndex] ?? 0) * scaledPctWorth(p, key);
  const add = (i: number) => C?.[i] ?? 0;
  switch (stat) {
    case 'atk': {
      const outer = p.partner.atkPct + e.atkPct;
      return Math.round((f.atk - e.atkFlat - inCombat('atk', I.atkPct)) / (1 + outer / 100));
    }
    case 'def': {
      const outer = p.partner.defPct + e.defPct;
      return Math.round((f.def - e.defFlat - inCombat('def', I.defPct)) / (1 + outer / 100));
    }
    case 'hp': {
      const outer = p.partner.hpPct + e.hpPct;
      return Math.round((f.hp - e.hpFlat - inCombat('hp', I.hpPct)) / (1 + outer / 100));
    }
    case 'critRate':
      return f.critRate - p.partner.critRate - e.critRate - add(I.critRate);
    case 'critDmg':
      return f.critDmg - p.partner.critDmg - e.critDmg - add(I.critDmg);
    case 'egoRecovery':
      return f.egoRecovery - e.egoRecovery - add(I.egoRecovery);
    case 'extraDmg':
      return f.extraDmg - e.extraDmg - add(I.extraDmg);
    case 'dotDmg':
      return f.dotDmg - e.dotDmg - add(I.dotDmg);
  }
}

const SCALED = { atkPct: 'atk', defPct: 'def', hpPct: 'hp' } as const;

/** The character-screen stat a Potential 7 stat bonus raises. */
export function finalStatOfTarget(stat: StatId): FinalStatId | null {
  if (stat in SCALED) return SCALED[stat as keyof typeof SCALED];
  if (stat === 'atkFlat' || stat === 'defFlat' || stat === 'hpFlat') return null;
  return stat as FinalStatId;
}

/** Card bonuses (skill-effect targets) at their current values, for the kit's damage parts. */
export interface SkillBonus {
  skillEffects: string[];
  value: number;
}

/**
 * Character-screen stats with the Potential 7 stat bonuses added, plus the card bonuses. Every check
 * reads the stats before any Potential 7 bonus. ATK/DEF/HP % bonuses go into the same bracket as the
 * other Potential % nodes (the game's "_RATE_OUT" stats).
 */
export function withPotential7(p: PreparedCharacter, f: FinalStats, effects: Potential7Effect[]): { finals: FinalStats; skill: SkillBonus[] } {
  if (!effects.length) return { finals: f, skill: [] };
  const out = { ...f };
  const skill: SkillBonus[] = [];
  for (const e of effects) {
    const v = effectValue(e, e.check ? checkedValue(p, f, e.check) : 0);
    if (!v) continue;
    if (e.target.kind === 'skill') {
      skill.push({ skillEffects: e.target.skillEffects, value: v });
      continue;
    }
    if (e.target.kind !== 'stat') continue;
    const st = e.target.stat;
    if (st in SCALED) {
      const key = SCALED[st as keyof typeof SCALED];
      const inner = p.partnerFlatScaled ? p.base[key] + p.partner[key] : p.base[key];
      const outerPct = key === 'atk' ? p.partner.atkPct + p.extra.atkPct : key === 'def' ? p.partner.defPct + p.extra.defPct : p.partner.hpPct + p.extra.hpPct;
      out[key] += ((inner * v) / 100) * (1 + outerPct / 100);
    } else {
      const fs = finalStatOfTarget(st);
      if (fs) out[fs] += v;
    }
  }
  return { finals: out, skill };
}

/** Multiplier from card bonuses for one damage part (a separate "+X% damage to this card" stage). */
export function skillMultiplier(c: KitComponent, skill: SkillBonus[]): number {
  if (!c.skillEffects?.length || !skill.length) return 1;
  let add = 0;
  for (const s of skill) if (s.skillEffects.some((id) => c.skillEffects!.includes(id))) add += s.value;
  return 1 + add / 100;
}

/** The largest card-bonus multiplier a damage part can reach (for upper bounds). */
export function skillMultiplierMax(c: KitComponent, effects: Potential7Effect[]): number {
  if (!c.skillEffects?.length) return 1;
  let add = 0;
  for (const e of effects) if (e.target.kind === 'skill' && e.target.skillEffects.some((id) => c.skillEffects!.includes(id))) add += effectMax(e);
  return 1 + add / 100;
}

/** Largest total stat bonus Potential 7 can add to one stat (for upper bounds). */
export function statBonusMax(effects: Potential7Effect[], stat: StatId): number {
  let s = 0;
  for (const e of effects) if (e.target.kind === 'stat' && e.target.stat === stat) s += effectMax(e);
  return s;
}

/** Character-screen stats the Potential 7 effects read or raise. */
export function potential7Stats(effects: Potential7Effect[]): FinalStatId[] {
  const out = new Set<FinalStatId>();
  for (const e of effects) {
    if (e.check) out.add(e.check);
    if (e.target.kind === 'stat') {
      const fs = finalStatOfTarget(e.target.stat);
      if (fs) out.add(fs);
    }
  }
  return [...out];
}
