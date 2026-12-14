import type { GameData } from '../gameData';
import type {
  AttributeId,
  CharacterState,
  CritModel,
  ExtraBonuses,
  FinalStatId,
  Fragment,
  PartnerInstance,
  PartnerStats,
  SetStacking,
  Settings,
  StatId,
} from '../types';
import { usableEffects, type Potential7Effect } from './kit';
import { atLimitBreak, resolvePartner } from './partners';
import { setStatVector, summarizeSets, type SetSummary } from './sets';
import { addInto, DIMS, emptyVec, fragmentVec, I, type StatVec } from './vectors';
import { preCombatRelics, relicStats, saveLabel } from '../relics/saveData';
import type { RelicCombatLine } from '../relics/relicCombat';
import type { RelicLineCfg } from '../relics/relicLineCfg';
import { relicData } from '../relics/relics';

export const ZERO_PARTNER: PartnerStats = { name: '', atk: 0, def: 0, hp: 0, atkPct: 0, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 };
export const ZERO_EXTRA: ExtraBonuses = {
  atkPct: 0,
  defPct: 0,
  hpPct: 0,
  atkFlat: 0,
  defFlat: 0,
  hpFlat: 0,
  critRate: 0,
  critDmg: 0,
  egoRecovery: 0,
  extraDmg: 0,
  dotDmg: 0,
  elementDmg: 0,
};

export function defaultCharacterState(gd: GameData, characterId: string): CharacterState {
  const def = gd.characterById[characterId];
  const potentialLevels: Record<string, number> = {};
  for (const p of def?.potentials ?? []) if (p.stat) potentialLevels[p.rank] = p.stat.levels;
  return {
    characterId,
    owned: false,
    ownedAt: null,
    level: null,
    ego: 0,
    promotion: null,
    synchronized: false,
    favorite: false,
    locked: false,
    baseStats: null,
    potentialLevels,
    partner: { ...ZERO_PARTNER },
    partnerInstanceId: null,
    affection: { atk: 0, def: 0, hp: 0 },
    extra: { ...ZERO_EXTRA },
    activeProfileId: null,
    automaticProfileId: null,
    notes: '',
  };
}

export interface PreparedCharacter {
  characterId: string;
  name: string;
  attribute: AttributeId;
  base: { atk: number; def: number; hp: number };
  baseSource: 'user' | 'game-data' | 'missing';
  partner: PartnerStats;
  affection: { atk: number; def: number; hp: number };
  potential: { atkPct: number; defPct: number; hpPct: number; critRate: number; critDmg: number };
  extra: ExtraBonuses;
  baseCritRate: number;
  baseCritDmg: number;
  baseEgo: number;
  partnerFlatScaled: boolean;
  stacking: SetStacking;
  critModel: CritModel;
  /** Combat-only crit bonuses from the equipped partner's passive (counted at an uptime, see objectives.ts). */
  combatBonuses: PartnerCombatBonus[];
  /**
   * Potential 7 effects the damage goals apply (game tables; see kit.ts). Empty when the node is
   * switched off (Potential level 0 for rank 7) or the game data has none.
   */
  potential7?: Potential7Effect[];
  /**
   * 5.0.133: Save Data relic stats that apply before combat (domain/relics/saveData.ts), indexed like a StatVec; absent = none.
   * They count in every value except the game-screen column (the character screen does not show them): stat goals use them.
   */
  relicVec?: number[];
  /** Where relicVec comes from, for labels ("Save Data: Main (66,100)"). */
  relicSource?: { kind: 'save' | 'manual'; label: string; isDefault: boolean };
  /**
   * 5.0.141: the chosen relics' in-combat stat lines at their current state (relicCombat.ts), indexed like a StatVec. Read by the In combat
   * layer only (finalStatsFromVec), never Before combat. Absent = none count.
   */
  relicCombatVec?: number[];
  /** The Damage Amount % the chosen relics add in combat (not a screen stat: the score multiplies it in, see partnerCombat). */
  relicDamageAmount?: number;
  /** Every in-combat relic line (counted or not) with its state, for the Optimizer rows, the Fully buffed column and the stat sources. */
  relicLines?: RelicCombatLine[];
  /** The relic settings the lines above were resolved with (so a slot can be left out the same way, see withoutRelicSlot). */
  relicCfg?: RelicLineCfg;
  warnings: string[];
}

/** A combat-only crit bonus from the equipped partner (data/game/partner-conditionals.json). */
export interface PartnerCombatBonus {
  /** Key of its uptime in ObjectiveConfig.uptimes. */
  key: string;
  partnerName: string;
  stat: 'critRate' | 'critDmg';
  /** Full value, all stacks included. */
  value: number;
  /** False when this limit break's value is not known and a lower one is used. */
  known: boolean;
  defaultUptime: number;
  condition: string;
}

/** Uptime key of a partner's combat-only effect (set effects use `${setId}#${index}`). */
export function partnerUptimeKey(partnerId: string, index: number): string {
  return `partner:${partnerId}#${index}`;
}

export function effectiveRules(gd: GameData, settings?: Pick<Settings, 'critModel' | 'setBonusStacking'>): { critModel: CritModel; stacking: SetStacking } {
  return {
    critModel: settings && settings.critModel !== 'default' ? settings.critModel : gd.formulas.damage.critModel,
    stacking: settings && settings.setBonusStacking !== 'default' ? settings.setBonusStacking : gd.formulas.setBonusStacking.mode,
  };
}

/**
 * The state the game calculates with. A synchronized character (Protos Synchronization) counts with the higher of
 * its own and the stage's level and Potentials: stat nodes at the stage's level (capped at their maximum) and node 7
 * on (2026-10-25, Rin: the game showed +10% / +12% Crit from synchronized nodes the account had not unlocked).
 * The stage is the highest one; the app does not know the Captain level (the stages unlock at 20-50).
 */
export function effectiveState(gd: GameData, characterId: string, st: CharacterState): CharacterState {
  const stages = gd.gameTables?.synchro ?? [];
  if (!st.synchronized || !stages.length) return st;
  const stage = stages[stages.length - 1];
  const levels = { ...st.potentialLevels };
  for (const p of gd.characterById[characterId]?.potentials ?? []) {
    if (p.stat) levels[p.rank] = Math.max(levels[p.rank] ?? 0, Math.min(p.stat.levels, stage.potential));
    else if (p.rank === '7') levels['7'] = Math.max(levels['7'] ?? 0, 1);
  }
  return { ...st, level: Math.max(st.level ?? 0, stage.level), potentialLevels: levels };
}

export function prepareCharacter(
  gd: GameData,
  characterId: string,
  state: CharacterState | undefined,
  settings?: Pick<Settings, 'critModel' | 'setBonusStacking'>,
  partners?: PartnerInstance[],
  /** 5.0.141: the player's relic line settings (optimizer settings objective.relicLines / fullyBuffed); absent = the defaults. */
  relicCfg?: RelicLineCfg,
): PreparedCharacter {
  const def = gd.characterById[characterId];
  if (!def) throw new Error(`Unknown character ${characterId}`);
  const st = effectiveState(gd, characterId, state ?? defaultCharacterState(gd, characterId));
  const warnings: string[] = [];
  let base = { atk: 0, def: 0, hp: 0 };
  let baseSource: PreparedCharacter['baseSource'] = 'missing';
  if (st.baseStats) {
    base = { atk: st.baseStats.atk, def: st.baseStats.def, hp: st.baseStats.hp };
    baseSource = 'user';
  } else if (def.baseStats) {
    base = { atk: def.baseStats.atk, def: def.baseStats.def, hp: def.baseStats.hp };
    baseSource = 'game-data';
    // Below level 60 or Promotion 5: the game's own table for the real level and Promotion. A game-data edit of
    // the level-60 value moves these by the same amount.
    const g = gd.gameTables?.characterGrowth?.[characterId];
    if (g && st.level && st.level < 60) {
      const promo = st.promotion ?? Math.max(0, Math.ceil(st.level / 10) - 1);
      const at = (L: number, A: number) => [0, 1, 2].map((i) => Math.round(g.start[i] + (g.level[L]?.[i] ?? 0) + (g.promotion[A]?.[i] ?? 0)));
      const now = at(st.level, Math.min(5, promo));
      const top = at(60, 5);
      base = { atk: now[0] + base.atk - top[0], def: now[1] + base.def - top[1], hp: now[2] + base.hp - top[2] };
    }
  } else {
    warnings.push(`${def.name}'s base stats are not in the game data. Enter them on the character page for accurate results.`);
  }
  const potential = { atkPct: 0, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 };
  for (const p of def.potentials) {
    if (!p.stat) continue;
    // A node missing from the saved state (added to the game data later) counts as maxed, the same default new characters get.
    const lvl = Math.max(0, Math.min(p.stat.levels, st.potentialLevels[p.rank] ?? p.stat.levels));
    const value = Math.round(p.stat.perLevel * lvl * 1000) / 1000;
    if (p.stat.stat in potential) potential[p.stat.stat as keyof typeof potential] += value;
  }
  const rules = effectiveRules(gd, settings);
  const partner = resolvePartner(gd, { ...defaultCharacterState(gd, characterId), ...st }, partners);
  const pdef = partner.def;
  const combatBonuses: PartnerCombatBonus[] =
    pdef && partner.instance
      ? (gd.partnerConditionals?.[pdef.id] ?? []).map((e, i) => {
          const r = atLimitBreak(pdef.passive.values[e.valueKey], partner.instance!.limitBreak);
          return { key: partnerUptimeKey(pdef.id, i), partnerName: pdef.name, stat: e.stat, value: r.value * e.stacks, known: r.known, defaultUptime: e.defaultUptime, condition: e.condition };
        })
      : [];
  return {
    characterId,
    name: def.name,
    attribute: def.attribute,
    base,
    baseSource,
    partner: { ...ZERO_PARTNER, ...partner.stats },
    affection: { ...st.affection },
    potential,
    extra: { ...ZERO_EXTRA, ...st.extra },
    baseCritRate: gd.formulas.baseCritRate.value,
    baseCritDmg: gd.formulas.baseCritDmg.value,
    baseEgo: gd.formulas.baseEgoRecovery.value,
    partnerFlatScaled: gd.formulas.statFormula.partnerFlatScaledByMemoryPct,
    stacking: rules.stacking,
    critModel: rules.critModel,
    combatBonuses,
    // Rank 7 is unlocked unless the saved state says level 0 (the same "counts as maxed" default as other nodes).
    potential7: st.potentialLevels['7'] === 0 ? [] : usableEffects(gd.gameTables?.potential7?.[characterId]),
    ...relicPart(st, characterId, relicCfg),
    warnings,
  };
}

/** The Save Data relics' stats as a StatVec-shaped array (5.0.133), when any relic counts, plus their in-combat lines (5.0.141). */
function relicPart(st: CharacterState, characterId: string, cfg?: RelicLineCfg): Pick<PreparedCharacter, 'relicVec' | 'relicSource' | 'relicCombatVec' | 'relicDamageAmount' | 'relicLines' | 'relicCfg'> {
  const r = preCombatRelics(st);
  if (r.source === 'none') return {};
  const entries = Object.entries(r.stats).filter(([, v]) => v);
  const out: ReturnType<typeof relicPart> = {};
  if (entries.length) {
    const vec = new Array<number>(DIMS).fill(0);
    for (const [k, v] of entries) vec[I[k as StatId]] += v as number;
    const label = r.source === 'save' && r.save ? `Save Data: ${saveLabel(r.save)}` : 'Relics entered by hand';
    out.relicVec = vec;
    out.relicSource = { kind: r.source === 'save' ? 'save' : 'manual', label, isDefault: r.isDefault };
  }
  // The player's chosen epiphany per card decides which cards a card-limited line reaches (as the relic estimate does).
  const chosen = Object.fromEntries(Object.entries(st.epiphanies ?? {}).filter(([, n]) => n > 0));
  Object.assign(out, combatPart(characterId, r.relics, Object.keys(chosen).length ? { ...cfg, epiphanies: chosen } : cfg));
  return out;
}

/** The relic resolver (domain/relics/relicCombat.ts), installed by that module when it loads; see installRelicCombat. */
interface RelicCombatResolver {
  lines(characterId: string, relics: { id: string; star: number }[], cfg?: RelicLineCfg): RelicCombatLine[];
  totals(lines: RelicCombatLine[]): { stats: Partial<Record<StatId, number>>; damageAmount: number };
}
let resolver: RelicCombatResolver | null = null;
/** Called by relicCombat.ts at load. Kept as a hook so the optimizer worker, which only evaluates prepared characters, does not bundle the resolver's data. */
export function installRelicCombat(r: RelicCombatResolver): void {
  resolver = r;
}

/** The in-combat part of a set of relics (5.0.141): the lines, the stat vector the In combat layer adds and the Damage Amount. */
function combatPart(characterId: string, relics: { id: string; star: number }[], cfg?: RelicLineCfg): Pick<PreparedCharacter, 'relicCombatVec' | 'relicDamageAmount' | 'relicLines' | 'relicCfg'> {
  if (!relics.length) return {};
  // Loud, never silent: a caller that prepares a character with relics but never loaded the resolver would count no relic lines at all.
  if (!resolver) throw new Error('Relic combat lines are not installed: import domain/relics/relicCombat before preparing a character with relics.');
  const lines = resolver.lines(characterId, relics, cfg);
  if (!lines.length) return {};
  const t = resolver.totals(lines);
  const out: ReturnType<typeof combatPart> = { relicLines: lines, relicCfg: cfg ?? {} };
  const entries = Object.entries(t.stats).filter(([, v]) => v);
  if (entries.length) {
    const vec = new Array<number>(DIMS).fill(0);
    for (const [k, v] of entries) vec[I[k as StatId]] += v as number;
    out.relicCombatVec = vec;
  }
  if (t.damageAmount) out.relicDamageAmount = t.damageAmount;
  return out;
}

/**
 * The character with the relic in one slot left out (5.0.141): the Relics compare estimate adds the compared piece itself, so its Save Data
 * relic's Before-combat stats AND in-combat lines must not count twice. Everything else stays.
 */
export function withoutRelicSlot(p: PreparedCharacter, st: CharacterState | undefined, slot: string | null): PreparedCharacter {
  const keep = st ? preCombatRelics(st).relics.filter((r) => !slot || relicData.items.find((i) => i.id === r.id)?.slot !== slot) : [];
  const { relicCombatVec: _v, relicDamageAmount: _d, relicLines: _l, relicCfg: _c, ...rest } = p;
  return { ...rest, relicVec: relicVecWithoutSlot(st, slot), ...(st ? combatPart(p.characterId, keep, p.relicCfg) : {}) };
}

/**
 * The character's counted Save Data relics as a relicVec, leaving out the piece in one slot (the Relics compare estimate adds the
 * compared piece itself; the save's other slots stay).
 */
export function relicVecWithoutSlot(st: CharacterState | undefined, slot: string | null): number[] | undefined {
  if (!st) return undefined;
  const keep = preCombatRelics(st).relics.filter((r) => !slot || relicData.items.find((i) => i.id === r.id)?.slot !== slot);
  const entries = Object.entries(relicStats(keep).stats).filter(([, v]) => v);
  if (!entries.length) return undefined;
  const vec = new Array<number>(DIMS).fill(0);
  for (const [k, v] of entries) vec[I[k as StatId]] += v as number;
  return vec;
}

/** No Save Data relics: read in place of relicVec so the formulas never copy a vector. */
const NO_RELICS: readonly number[] = new Array<number>(DIMS).fill(0);

export type FinalStats = Record<FinalStatId, number>;

const ELEMENT_INDEX: Record<AttributeId, number> = {
  passion: I.passionDmg,
  order: I.orderDmg,
  justice: I.justiceDmg,
  void: I.voidDmg,
  instinct: I.instinctDmg,
};

function scaledStat(
  base: number,
  partnerFlat: number,
  memPct: number,
  potPct: number,
  memFlat: number,
  affection: number,
  outerPct: number,
  outerFlat: number,
  partnerScaled: boolean,
): number {
  const inner = partnerScaled ? (base + partnerFlat) * (1 + (memPct + potPct) / 100) + memFlat + affection : base * (1 + (memPct + potPct) / 100) + partnerFlat + memFlat + affection;
  return inner * (1 + outerPct / 100) + outerFlat;
}

/**
 * Character-screen stats for a gear vector that ALREADY includes always-on set effects.
 * This is the single formula used by every screen and by the optimizer.
 */
export function finalStatsFromVec(p: PreparedCharacter, v: StatVec): FinalStats {
  // 5.0.133: the Save Data relics are read in place, without a copy (the search calls this for every build it scores).
  const R0 = p.relicVec ?? NO_RELICS;
  // 5.0.141: the chosen relics' in-combat stat lines (cards / stacks / ticked conditions); the Before combat layer never reads them.
  const C = p.relicCombatVec ?? NO_RELICS;
  const e = p.extra;
  const elem = (attr: AttributeId) => (v[ELEMENT_INDEX[attr]] + (R0[ELEMENT_INDEX[attr]] + C[ELEMENT_INDEX[attr]])) + (attr === p.attribute ? e.elementDmg : 0);
  return {
    atk: scaledStat(p.base.atk, p.partner.atk, (v[I.atkPct] + (R0[I.atkPct] + C[I.atkPct])), p.potential.atkPct, (v[I.atkFlat] + (R0[I.atkFlat] + C[I.atkFlat])), p.affection.atk, p.partner.atkPct + e.atkPct, e.atkFlat, p.partnerFlatScaled),
    def: scaledStat(p.base.def, p.partner.def, (v[I.defPct] + (R0[I.defPct] + C[I.defPct])), p.potential.defPct, (v[I.defFlat] + (R0[I.defFlat] + C[I.defFlat])), p.affection.def, p.partner.defPct + e.defPct, e.defFlat, p.partnerFlatScaled),
    hp: scaledStat(p.base.hp, p.partner.hp, (v[I.hpPct] + (R0[I.hpPct] + C[I.hpPct])), p.potential.hpPct, (v[I.hpFlat] + (R0[I.hpFlat] + C[I.hpFlat])), p.affection.hp, p.partner.hpPct + e.hpPct, e.hpFlat, p.partnerFlatScaled),
    critRate: p.baseCritRate + p.potential.critRate + (v[I.critRate] + (R0[I.critRate] + C[I.critRate])) + p.partner.critRate + e.critRate,
    critDmg: p.baseCritDmg + p.potential.critDmg + (v[I.critDmg] + (R0[I.critDmg] + C[I.critDmg])) + p.partner.critDmg + e.critDmg,
    egoRecovery: p.baseEgo + (v[I.egoRecovery] + (R0[I.egoRecovery] + C[I.egoRecovery])) + e.egoRecovery,
    extraDmg: (v[I.extraDmg] + (R0[I.extraDmg] + C[I.extraDmg])) + e.extraDmg,
    dotDmg: (v[I.dotDmg] + (R0[I.dotDmg] + C[I.dotDmg])) + e.dotDmg,
    passionDmg: elem('passion'),
    orderDmg: elem('order'),
    justiceDmg: elem('justice'),
    voidDmg: elem('void'),
    instinctDmg: elem('instinct'),
  };
}

/** One ATK/DEF/HP line as the game's Details page shows it: white base and green bonus. */
export interface ScreenStatLine {
  base: number;
  bonus: number;
  total: number;
}

/** The game's character Details page (before combat): partner % passives and manual bonuses are not included. */
export interface ScreenStats {
  atk: ScreenStatLine;
  def: ScreenStatLine;
  hp: ScreenStatLine;
  critRate: number;
  critDmg: number;
  egoRecovery: number;
  extraDmg: number;
  dotDmg: number;
}

/**
 * Character-screen values, matched to the game (Olga, 2026-10-13, with and without a partner):
 * white = own base + partner flat + Affinity; green = round(fragment flat) + round((own base + partner flat) x fragment %).
 * Each part is rounded half up before adding, as the game does.
 */
export function screenStatsFromVec(p: PreparedCharacter, v: StatVec, relics = false): ScreenStats {
  const R = relics && p.relicVec ? p.relicVec : NO_RELICS;
  const line = (key: 'atk' | 'def' | 'hp', pct: number, flat: number, potPct: number): ScreenStatLine => {
    const scaledBase = p.partnerFlatScaled ? p.base[key] + p.partner[key] : p.base[key];
    const base = Math.round(p.base[key] + p.partner[key] + p.affection[key]);
    const bonus = Math.round(flat) + Math.round((scaledBase * (pct + potPct)) / 100);
    return { base, bonus, total: base + bonus };
  };
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    atk: line('atk', (v[I.atkPct] + R[I.atkPct]), (v[I.atkFlat] + R[I.atkFlat]), p.potential.atkPct),
    def: line('def', (v[I.defPct] + R[I.defPct]), (v[I.defFlat] + R[I.defFlat]), p.potential.defPct),
    hp: line('hp', (v[I.hpPct] + R[I.hpPct]), (v[I.hpFlat] + R[I.hpFlat]), p.potential.hpPct),
    critRate: r1(p.baseCritRate + p.potential.critRate + (v[I.critRate] + R[I.critRate])),
    critDmg: r1(p.baseCritDmg + p.potential.critDmg + (v[I.critDmg] + R[I.critDmg])),
    egoRecovery: Math.round(p.baseEgo + (v[I.egoRecovery] + R[I.egoRecovery])),
    extraDmg: r1((v[I.extraDmg] + R[I.extraDmg])),
    dotDmg: r1((v[I.dotDmg] + R[I.dotDmg])),
  };
}

export interface BreakdownLine {
  label: string;
  value: number;
  /** How the line combines: base value, added flat, added percent, multiplier text, or the result. */
  kind: 'base' | 'flat' | 'pct' | 'mult' | 'total' | 'detail';
}

export interface BuildStats {
  /** In-combat values (partner % passives and manual bonuses included); what the optimizer scores. */
  finals: FinalStats;
  /** What the game's Details page shows for this build. */
  screen: ScreenStats;
  /** Rounded character-screen values for guide stat goals (no combat-only bonuses). */
  screenFinals: FinalStats;
  noGearFinals: FinalStats;
  gearVec: StatVec;
  mainVec: StatVec;
  subVec: StatVec;
  setVec: StatVec;
  sets: SetSummary;
  breakdown: Record<FinalStatId, BreakdownLine[]>;
  /** 5.0.133: the Save Data relics counted before combat (in finals and screenFinals, not in screen), or null. */
  relics: PreparedCharacter['relicSource'] | null;
  warnings: string[];
}

export function computeBuildStats(gd: GameData, p: PreparedCharacter, frags: Fragment[]): BuildStats {
  const mainVec = emptyVec();
  const subVec = emptyVec();
  for (const f of frags) {
    mainVec[I[f.mainStat.stat]] += f.mainStat.value;
    for (const s of f.substats) subVec[I[s.stat]] += s.value;
  }
  const sets = summarizeSets(gd, frags, p.stacking);
  const setVec = setStatVector(sets.active);
  const gearVec = addInto(addInto(addInto(emptyVec(), mainVec), subVec), setVec);
  const finals = finalStatsFromVec(p, gearVec);
  const noGearFinals = finalStatsFromVec(p, emptyVec());
  const breakdown = explain(p, mainVec, subVec, setVec, finals);
  const warnings = [...p.warnings];
  const slots = new Set(frags.map((f) => f.slot));
  if (frags.length !== slots.size) warnings.push('More than one fragment is assigned to the same slot.');
  const screen = screenStatsFromVec(p, gearVec);
  return { finals, screen, screenFinals: screenFinalsFromVec(p, gearVec), noGearFinals, gearVec, mainVec, subVec, setVec, sets, breakdown, relics: p.relicSource ?? null, warnings };
}

/** The affine, unrounded screen layer; useful for conservative search bounds. */
export function withoutCombatBonuses(p: PreparedCharacter): PreparedCharacter {
  return { ...p, partner: { ...p.partner, atkPct: 0, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 }, extra: ZERO_EXTRA, relicCombatVec: undefined };
}

/** The same values displayed in the Game screen column, plus unrounded attribute bonuses. */
export function screenFinalsFromVec(p: PreparedCharacter, v: StatVec): FinalStats {
  // 5.0.133: goals use the stats before combat, so the Save Data relics count here (but not in the game-screen column).
  const s = screenStatsFromVec(p, v, true);
  return {
    ...finalStatsFromVec(withoutCombatBonuses(p), v),
    atk: s.atk.total, def: s.def.total, hp: s.hp.total,
    critRate: s.critRate, critDmg: s.critDmg, egoRecovery: s.egoRecovery,
    extraDmg: s.extraDmg, dotDmg: s.dotDmg,
  };
}

/** Maximum distance between the rounded screen value and its affine unrounded layer. */
export function screenRoundingMargin(stat: FinalStatId): number {
  if (stat === 'atk' || stat === 'def' || stat === 'hp') return 1.5;
  if (stat === 'egoRecovery') return 0.5;
  if (stat === 'critRate' || stat === 'critDmg' || stat === 'extraDmg' || stat === 'dotDmg') return 0.05;
  return 0;
}

/** One breakdown line per counted in-combat relic line of a stat ("Crown of Corruption +10% Crit Chance (Justice Attack cards)"). */
function relicCombatBreakdown(p: PreparedCharacter, stat: RelicCombatLine['stat']): { label: string; value: number; kind: 'pct' }[] {
  return (p.relicLines ?? []).filter((l) => l.counted && l.stat === stat).map((l) => ({ label: `Relic in combat: ${l.relicName} ${l.effectText}${l.maxStacks ? ` x ${l.stacks}` : ''}${l.cardsText ? ` (${l.cardsText})` : ''}`, value: l.amount, kind: 'pct' as const }));
}

function explain(p: PreparedCharacter, main: StatVec, sub: StatVec, set: StatVec, f: FinalStats): Record<FinalStatId, BreakdownLine[]> {
  const scaled = (key: 'atk' | 'def' | 'hp'): BreakdownLine[] => {
    const pct = key === 'atk' ? I.atkPct : key === 'def' ? I.defPct : I.hpPct;
    const flat = key === 'atk' ? I.atkFlat : key === 'def' ? I.defFlat : I.hpFlat;
    const potPct = key === 'atk' ? p.potential.atkPct : key === 'def' ? p.potential.defPct : p.potential.hpPct;
    const partnerPct = key === 'atk' ? p.partner.atkPct : key === 'def' ? p.partner.defPct : p.partner.hpPct;
    const extraPct = key === 'atk' ? p.extra.atkPct : key === 'def' ? p.extra.defPct : p.extra.hpPct;
    const extraFlat = key === 'atk' ? p.extra.atkFlat : key === 'def' ? p.extra.defFlat : p.extra.hpFlat;
    const memPct = main[pct] + sub[pct] + set[pct];
    const lines: BreakdownLine[] = [
      { label: p.baseSource === 'missing' ? 'Base missing' : p.baseSource === 'user' ? 'Your base' : 'Base', value: p.base[key], kind: 'base' },
      { label: 'Partner', value: p.partner[key], kind: 'flat' },
      { label: 'Fragment main stat %', value: main[pct], kind: 'pct' },
      { label: 'Fragment sub-stat %', value: sub[pct], kind: 'pct' },
      { label: 'Set effect %', value: set[pct], kind: 'pct' },
      { label: 'Potential %', value: potPct, kind: 'pct' },
      { label: 'Fragment main stat flat', value: main[flat], kind: 'flat' },
      { label: 'Fragment sub-stat flat', value: sub[flat], kind: 'flat' },
      { label: 'Affinity', value: p.affection[key], kind: 'flat' },
      ...(p.relicVec ? [{ label: 'Save Data relics %', value: p.relicVec[pct] ?? 0, kind: 'pct' as const }, { label: 'Save Data relics flat', value: p.relicVec[flat] ?? 0, kind: 'flat' as const }].filter((l) => l.value) : []),
      ...relicCombatBreakdown(p, key === 'atk' ? 'atkPct' : key === 'def' ? 'defPct' : 'hpPct'),
      { label: 'Partner % and other % multiplier', value: partnerPct + extraPct, kind: 'mult' },
      { label: 'Other flat', value: extraFlat, kind: 'flat' },
      { label: 'Total fragment %', value: memPct, kind: 'detail' },
      { label: 'Final', value: f[key], kind: 'total' },
    ];
    return lines;
  };
  const additive = (parts: [string, number][], total: number): BreakdownLine[] => [
    ...parts.map(([l, v], i) => ({ label: l, value: v, kind: (i === 0 ? 'base' : 'pct') as BreakdownLine['kind'] })),
    { label: 'Final', value: total, kind: 'total' },
  ];
  const elem = (attr: AttributeId, key: FinalStatId) =>
    additive(
      [
        ['Fragment main stats', main[ELEMENT_INDEX[attr]]],
        ['Fragment sub-stats', sub[ELEMENT_INDEX[attr]]],
        ['Set effects', set[ELEMENT_INDEX[attr]]],
        ['Other bonuses', attr === p.attribute ? p.extra.elementDmg : 0],
      ],
      f[key],
    );
  return {
    atk: scaled('atk'),
    def: scaled('def'),
    hp: scaled('hp'),
    critRate: additive(
      [
        ['Base', p.baseCritRate],
        ['Potential', p.potential.critRate],
        ['Fragment main stats', main[I.critRate]],
        ['Fragment sub-stats', sub[I.critRate]],
        ['Set effects', set[I.critRate]],
        ['Partner', p.partner.critRate],
        ...((p.relicVec?.[I.critRate] ? [['Save Data relics', p.relicVec[I.critRate]]] : []) as [string, number][]),
        ...relicCombatBreakdown(p, 'critRate').map((l) => [l.label, l.value] as [string, number]),
        ['Other bonuses', p.extra.critRate],
      ],
      f.critRate,
    ),
    critDmg: additive(
      [
        ['Base', p.baseCritDmg],
        ['Potential', p.potential.critDmg],
        ['Fragment main stats', main[I.critDmg]],
        ['Fragment sub-stats', sub[I.critDmg]],
        ['Set effects', set[I.critDmg]],
        ['Partner', p.partner.critDmg],
        ...((p.relicVec?.[I.critDmg] ? [['Save Data relics', p.relicVec[I.critDmg]]] : []) as [string, number][]),
        ...relicCombatBreakdown(p, 'critDmg').map((l) => [l.label, l.value] as [string, number]),
        ['Other bonuses', p.extra.critDmg],
      ],
      f.critDmg,
    ),
    egoRecovery: additive(
      [
        ['Base', p.baseEgo],
        ['Fragment main stats', main[I.egoRecovery]],
        ['Fragment sub-stats', sub[I.egoRecovery]],
        ['Other bonuses', p.extra.egoRecovery],
      ],
      f.egoRecovery,
    ),
    extraDmg: additive(
      [
        ['Fragment sub-stats', sub[I.extraDmg]],
        ['Other bonuses', p.extra.extraDmg],
      ],
      f.extraDmg,
    ),
    dotDmg: additive(
      [
        ['Fragment sub-stats', sub[I.dotDmg]],
        ['Other bonuses', p.extra.dotDmg],
      ],
      f.dotDmg,
    ),
    passionDmg: elem('passion', 'passionDmg'),
    orderDmg: elem('order', 'orderDmg'),
    justiceDmg: elem('justice', 'justiceDmg'),
    voidDmg: elem('void', 'voidDmg'),
    instinctDmg: elem('instinct', 'instinctDmg'),
  };
}

export function elementStatFor(attr: AttributeId): FinalStatId {
  return `${attr}Dmg` as FinalStatId;
}

export { fragmentVec };
