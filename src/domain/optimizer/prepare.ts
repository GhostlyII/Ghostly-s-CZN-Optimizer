import { defaultObjectiveConfig, type ObjectiveConfig, type StatConstraint } from '../calc/objectives';
import { prepareCharacter } from '../calc/stats';
import { relicCfgOf } from '../relics/relicCombat';
import { fragmentVec } from '../calc/vectors';
import { withPartnerChoice } from '../calc/partners';
import type { GameData } from '../gameData';
import { RARITY_IDS, SLOT_IDS, type BuildProfile, type CharacterState, type FinalStatId, type Fragment, type PartnerInstance, type RarityId, type SetOption, type Settings, type SlotId, type StatId } from '../types';
import { effectiveSetRequirement } from './setRules';
import type { CandidateItem, SearchRequest, SetOptionRequirement, SetRequirement } from './types';

/**
 * Whose pieces the optimizer may take (the owner, 2026-10-22): 'lowerPriority' = pieces worn by or reserved
 * for characters below this one in the priority list (Characters → List) and not locked; 'anyone' =
 * any unlocked character; 'none' = only pieces nobody wears or has reserved. Locked characters are
 * never taken from.
 */
export type TakeFrom = 'lowerPriority' | 'anyone' | 'none';

/** Who owns which priority and who is locked, for TakeFrom. */
export interface OwnerRules {
  priority: string[];
  locked: Set<string>;
}

export interface PoolOptions {
  /** Missing in settings saved before 5.0.25: then 'anyone' if includeEquippedByOthers was on, else 'lowerPriority'. */
  takeFrom?: TakeFrom;
  /** Pre-5.0.25 switch, still read for older saved settings (see takeFrom). */
  includeEquippedByOthers: boolean;
  protectedCharacters: string[];
  includeReservedForOthers: boolean;
  lock: 'any' | 'lockedOnly' | 'unlockedOnly';
  minLevel: number;
  rarities: RarityId[];
  allowedSets: string[] | null;
  mainStats: Partial<Record<SlotId, StatId[]>>;
  slotLocks: Partial<Record<SlotId, string>>;
}

export interface ConstraintEntry extends StatConstraint {
  enabled: boolean;
  note?: string;
}

/**
 * Preset defaults version. 1 (5.0.94): Recommended/Alternative presets. 2 (5.0.96): DPS and offensive builds
 * score by kit damage again, supports by guide priorities (the owner, 2026-11-05: DPS must hit as hard as possible).
 * 3 (5.0.137): the default result count is 50 (the owner, 2026-11-30); saved settings that still hold the old default 10 move to it.
 * 4 (game round, 2026-12-05): the game build's goal, weights and damage mix come from the game and the app's math; saved settings of built-in builds are
 * reset once on load (persistence/schema.ts withPresetReset, stamped OPTIMIZER_PRESET_RESET, which a test keeps equal to this).
 * 5 (1.0 candidate 3, the owner 2026-12-13): Adelheid became a support; only her saved built-in settings are reset once so the old DPS goal gives way.
 */
export const PRESET_VERSION = 5;

/** The default number of results the Optimizer keeps (5.0.137: 50; before that 10). */
export const DEFAULT_TOP_N = 50;
/** The result count before 5.0.137; a saved value equal to it is the old default, not a choice, and gives way (see upgradeConfig). */
export const OLD_DEFAULT_TOP_N = 10;

export interface OptimizerConfig {
  /** Version of the Recommended/Alternative preset defaults (see PRESET_VERSION); older saved defaults give way. */
  presetVersion?: number;
  profileId: string | null;
  objective: ObjectiveConfig;
  constraints: ConstraintEntry[];
  /** If no build meets the enabled targets, show the closest builds instead of nothing. */
  fallbackToClosest: boolean;
  setRequirement: SetRequirement;
  pool: PoolOptions;
  topN: number;
  diversityMinDiff: number;
  timeLimitSec: number;
  useDominance: boolean;
  maxCandidatesPerSlot: number;
}

export function defaultPoolOptions(): PoolOptions {
  return {
    takeFrom: 'lowerPriority',
    includeEquippedByOthers: false,
    protectedCharacters: [],
    includeReservedForOthers: false,
    lock: 'any',
    minLevel: 0,
    rarities: [...RARITY_IDS],
    allowedSets: null,
    mainStats: {},
    slotLocks: {},
  };
}

/** Main stats a profile lists for a slot (every tier); empty list means "any". */
export function profileMainStats(profile: BuildProfile | null, slot: 'ideal' | 'desire' | 'imagination'): StatId[] {
  const pr = profile?.mainStats[slot];
  if (!pr) return [];
  return [...new Set(pr.tiers.flatMap((t) => t.stats))];
}

/**
 * Default stat targets: the guide's stat goals for this character (stat-goals.json, enabled when the
 * guide says to aim for them), then the profile's own targets (off), without repeating a stat.
 * Targets are minimums; the Stats Priority still decides which of the qualifying builds is best.
 */
/**
 * The guide's stat goals as targets, all on (the owner, 2026-10-22). Goals the guide calls optional
 * (stat-goals.json default "off") are marked optional: a missed one holds the grade at A+ instead of B+.
 */
function goalEntries(gd: GameData, characterId: string): ConstraintEntry[] {
  return (gd.statGoals?.[characterId] ?? []).map((g) => ({ stat: g.stat as FinalStatId, basis: 'screen' as const, min: g.min, enabled: true, ...(g.default === 'off' ? { optional: true } : {}), note: `${GOAL_NOTE}${g.default === 'off' ? ' (optional, for S)' : ' (for A)'}.${g.note ? ` ${g.note}` : ''}` }));
}

/** 5.0.133: goals come from the game's Potential 7 rows; notes of older saved settings start with "Prydwen". */
const GOAL_NOTE = 'Potential 7 stat goal';
const isGuideGoal = (note: string | undefined) => !!note && (note.startsWith('Prydwen') || note.startsWith(GOAL_NOTE));
/** Guide goals of the old list (before 5.0.133) that no current goal replaces by value; a saved copy is removed. */
const RETIRED_GOALS: Record<string, { stat: FinalStatId; min: number }[]> = { luke: [{ stat: 'critRate', min: 50 }] };

/** Enabled targets as the build rank uses them (keeps the optional flag). */
export function enabledConstraints(cfg: Pick<OptimizerConfig, 'constraints'>, layer: StatLayer = 'combat'): StatConstraint[] {
  // 5.0.141: the player's own goals follow the Optimizer's stat view (their saved basis is ignored, the data stays); the guide's Potential 7 goals are
  // always checked Before combat ('screen'). Every constraint carries an explicit basis, so no caller can read a missing one differently.
  // the owner 2026-12-04: optional goals always follow the chosen build; a saved off-state of an optional goal is ignored (the data stays).
  return cfg.constraints.filter((c) => c.enabled || c.optional).map((c) => ({ stat: c.stat as FinalStatId, basis: goalBasis(c, layer), min: c.min, max: c.max, ...(c.optional ? { optional: true } : {}) }));
}

/** The layer one goal is checked on: a guide (Potential 7) goal always Before combat, the player's own goal on the stat view. */
export const goalBasis = (c: { note?: string }, layer: StatLayer): StatLayer => (isGuideGoal(c.note) ? 'screen' : layer);

/** Which stats the player's own goals (and the result columns) read: the character screen, or the stats in combat (5.0.141). */
export type StatLayer = 'screen' | 'combat';

/**
 * Targets the search must meet (5.0.133): optional goals (the Potential 7 upper limits, for S) only rank builds. As search
 * targets an unreachable one (Hugo's Attack 1100) would turn the search into "the most Attack" instead of the most damage.
 */
export function searchConstraints(cfg: Pick<OptimizerConfig, 'constraints'>, layer: StatLayer = 'combat'): StatConstraint[] {
  return enabledConstraints(cfg, layer).filter((c) => !c.optional);
}

/**
 * The guide's stat goals for every character, also in Optimizer settings saved before a goal existed (the owner,
 * 2026-10-22): goals the saved settings lack are added, enabled when the guide requires them. Targets and
 * switches the player already has are kept as they are.
 */
export function withStatGoals(gd: GameData, characterId: string, cfg: OptimizerConfig): OptimizerConfig {
  const goals = goalEntries(gd, characterId);
  let changed = false;
  // Recognized guide goals always get the screen (Before combat) basis; the player's own goals are left as they are (since 5.0.141 their
  // layer is not read from the saved basis at all: it follows the stat view, see enabledConstraints). 5.0.133 (the owner: new defaults apply
  // automatically): a saved guide goal takes the current goal's required / optional state and note (Nine's old required 350
  // becomes the optional upper limit next to the new required 300), and a retired one (Luke's Crit Chance 50) is removed. A goal
  // the player edited to another value stays as it is. A stat can now have two goals (the Potential 7 threshold and its upper limit).
  const constraints = cfg.constraints.flatMap((c) => {
    if (!isGuideGoal(c.note)) return [c];
    const g = goals.find((x) => x.stat === c.stat && x.min === c.min);
    if (!g) {
      if (!RETIRED_GOALS[characterId]?.some((r) => r.stat === c.stat && r.min === c.min)) return [c];
      changed = true;
      return [];
    }
    // 5.0.141: a guide goal is always checked Before combat, whatever an older saved copy says.
    const basis = 'screen' as const;
    if (basis === c.basis && !!c.optional === !!g.optional && c.note === g.note) return [c];
    changed = true;
    const { optional: _old, ...rest } = c;
    // An old optional goal stored off (the old default, not the player's choice) that is now required is switched on too.
    const wasOldOptional = (c.note ?? '').startsWith('Prydwen stat goal (optional)') || (!!c.optional && !g.optional);
    return [{ ...rest, basis, note: g.note, ...(g.optional || wasOldOptional ? { enabled: true } : {}), ...(g.optional ? { optional: true } : {}) }];
  });
  // A stat the player set up differently (a custom target or an edited goal) gets no goals added; otherwise each missing goal is added.
  const own = (c: ConstraintEntry) => !isGuideGoal(c.note) || !goals.some((x) => x.stat === c.stat && x.min === c.min);
  const missing = goals.filter((g) => !constraints.some((c) => c.stat === g.stat && (c.min === g.min || own(c))));
  // 5.0.134: a stat's guide goals stay together, lowest first (the A threshold before the S upper limit), at the place of the
  // first one; other targets keep their places. Settings migrated in 5.0.133 had the added threshold after the upper limit.
  const all = [...constraints, ...missing];
  const sorted: ConstraintEntry[] = [];
  const placed = new Set<string>();
  for (const c of all) {
    if (!isGuideGoal(c.note)) {
      sorted.push(c);
      continue;
    }
    if (placed.has(c.stat)) continue;
    placed.add(c.stat);
    sorted.push(...all.filter((x) => x.stat === c.stat && isGuideGoal(x.note)).sort((a, b) => (a.min ?? 0) - (b.min ?? 0)));
  }
  const reordered = sorted.some((c, i) => c !== all[i]);
  return missing.length || changed || reordered ? { ...cfg, constraints: sorted } : cfg;
}

export function defaultConstraints(gd: GameData, characterId: string, profile: BuildProfile | null): ConstraintEntry[] {
  const goals = goalEntries(gd, characterId);
  const fromProfile = (profile?.targets ?? []).filter((t) => !goals.some((g) => g.stat === t.stat)).map((t) => ({ stat: t.stat, min: t.min, max: t.max, enabled: false, note: t.note }));
  return [...goals, ...fromProfile];
}

/** One of a profile's set recommendations as an optimizer option, keeping its "+ any 2pc" pairs. */
export function setOptionFromProfile(o: SetOption): SetOptionRequirement {
  return { label: o.label, sets: o.sets.map((s) => ({ setId: s.setId, pieces: s.pieces })), flexPairs: o.flexPairs };
}

/**
 * Default set requirement: any one of the profile's recommended set options, with every piece
 * counting toward a set effect (none recommended: any sets).
 */
export function recommendedSets(profile: BuildProfile | null): SetRequirement {
  const options = (profile?.setOptions ?? []).filter((o) => o.sets.length > 0).map(setOptionFromProfile);
  return options.length ? { mode: 'options', options, allowBroken: false } : { mode: 'any' };
}

export function defaultOptimizerConfig(gd: GameData, characterId: string, profile: BuildProfile | null, settings?: Partial<Pick<Settings, 'defaultTopN' | 'defaultTimeLimitSec' | 'defaultGoal'>>): OptimizerConfig {
  const ch = gd.characterById[characterId];
  const goal = settings?.defaultGoal ?? 'weighted';
  const pool = defaultPoolOptions();
  // With the weighted goal the stat weights decide which main stats win, so the profile's
  // recommended main stats are not used to pre-filter the pool.
  if (profile && goal === 'profile') {
    for (const slot of ['ideal', 'desire', 'imagination'] as const) {
      const ms = profileMainStats(profile, slot);
      if (ms.length) pool.mainStats[slot] = ms;
    }
  }
  return {
    profileId: profile?.id ?? null,
    presetVersion: PRESET_VERSION,
    objective: defaultObjectiveConfig(gd, profile, ch?.attribute ?? 'void', goal),
    constraints: defaultConstraints(gd, characterId, profile),
    fallbackToClosest: true,
    setRequirement: recommendedSets(profile),
    pool,
    topN: settings?.defaultTopN ?? DEFAULT_TOP_N,
    diversityMinDiff: 0,
    timeLimitSec: settings?.defaultTimeLimitSec ?? 30,
    useDominance: true,
    maxCandidatesPerSlot: 0,
  };
}

export interface PoolResult {
  candidates: CandidateItem[];
  excluded: { reason: string; count: number }[];
  perSlot: Record<SlotId, number>;
  emptySlots: SlotId[];
}

/** The effective TakeFrom of saved options (older settings have only the on/off switch). */
export function takeFromOf(opts: PoolOptions): TakeFrom {
  return opts.takeFrom ?? (opts.includeEquippedByOthers ? 'anyone' : 'lowerPriority');
}

export function buildCandidatePool(inventory: Fragment[], characterId: string, opts: PoolOptions, extraExcluded: Set<string> = new Set(), owners?: OwnerRules): PoolResult {
  const mode = takeFromOf(opts);
  const myRank = owners ? owners.priority.indexOf(characterId) : -1;
  /** Why a piece that belongs to `other` may not be taken, or null when it may. */
  const offLimits = (other: string): string | null => {
    if (owners?.locked.has(other) || opts.protectedCharacters.includes(other)) return 'Belongs to a locked character';
    if (mode === 'none') return 'Belongs to another character';
    if (mode === 'anyone') return null;
    // Lower priority only: without a priority list (older callers), nothing is taken.
    if (!owners) return 'Belongs to another character';
    const theirRank = owners.priority.indexOf(other);
    return theirRank >= 0 && (myRank < 0 || theirRank < myRank) ? 'Belongs to a higher-priority character' : null;
  };
  const reasons = new Map<string, number>();
  const bump = (r: string) => reasons.set(r, (reasons.get(r) ?? 0) + 1);
  const candidates: CandidateItem[] = [];
  const perSlot = Object.fromEntries(SLOT_IDS.map((s) => [s, 0])) as Record<SlotId, number>;
  for (const f of inventory) {
    const lockedSlotItem = opts.slotLocks[f.slot];
    if (lockedSlotItem && lockedSlotItem !== f.id) {
      bump('Another fragment is pinned to this slot');
      continue;
    }
    if (!lockedSlotItem) {
      if (extraExcluded.has(f.id)) {
        bump('Used by a higher-priority character');
        continue;
      }
      if (f.equippedBy && f.equippedBy !== characterId) {
        const why = offLimits(f.equippedBy);
        if (why) {
          bump(why === 'Belongs to another character' ? 'Equipped by another character' : why);
          continue;
        }
      }
      if (f.reservedFor && f.reservedFor !== characterId) {
        const why = offLimits(f.reservedFor);
        if (why) {
          bump(why === 'Belongs to another character' ? 'Reserved for another character' : why);
          continue;
        }
      }
      if (opts.lock === 'lockedOnly' && !f.locked) {
        bump('Not locked (only locked fragments allowed)');
        continue;
      }
      if (opts.lock === 'unlockedOnly' && f.locked) {
        bump('Locked (only unlocked fragments allowed)');
        continue;
      }
      if (f.level < opts.minLevel) {
        bump('Below the minimum level');
        continue;
      }
      if (!opts.rarities.includes(f.rarity)) {
        bump('Rarity not allowed');
        continue;
      }
      if (opts.allowedSets && !opts.allowedSets.includes(f.setId)) {
        bump('Set not allowed');
        continue;
      }
      const ms = opts.mainStats[f.slot];
      if (ms && ms.length && !ms.includes(f.mainStat.stat)) {
        bump('Main stat not allowed for this slot');
        continue;
      }
    }
    perSlot[f.slot]++;
    candidates.push({ id: f.id, slot: f.slot, setId: f.setId, mainStat: f.mainStat.stat, vec: Array.from(fragmentVec(f)) });
  }
  return {
    candidates,
    excluded: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    perSlot,
    emptySlots: SLOT_IDS.filter((s) => perSlot[s] === 0),
  };
}

export function buildSearchRequest(
  gd: GameData,
  characterId: string,
  state: CharacterState | undefined,
  settings: Pick<Settings, 'critModel' | 'setBonusStacking'>,
  cfg: OptimizerConfig,
  pool: PoolResult,
  requestId: string,
  overrides: { topN?: number; soft?: boolean; partners?: PartnerInstance[]; partnerInstanceId?: string | null; /** 5.0.141: the stat view the player's own goals read. */ layer?: StatLayer } = {},
): SearchRequest {
  // A partner override evaluates the build with another partner (or none at all, manual stats included)
  // without changing the saved character.
  const st = state && withPartnerChoice(state, overrides.partnerInstanceId);
  const prepared = prepareCharacter(gd, characterId, st, settings, overrides.partners, relicCfgOf(cfg.objective));
  const candidates = pool.candidates;
  const usedSets = new Set(pool.candidates.map((c) => c.setId));
  if (cfg.setRequirement.mode === 'options') for (const o of cfg.setRequirement.options) for (const s of o.sets) usedSets.add(s.setId);
  return {
    requestId,
    prepared,
    formulas: { damage: gd.formulas.damage, shieldHeal: gd.formulas.shieldHeal },
    objective: cfg.objective,
    sets: gd.sets.filter((s) => usedSets.has(s.id)),
    candidates,
    emptySlotsAllowed: pool.emptySlots,
    constraints: searchConstraints(cfg, overrides.layer),
    softConstraints: overrides.soft ?? false,
    setRequirement: effectiveSetRequirement(gd, cfg.setRequirement),
    topN: Math.max(1, Math.min(200, overrides.topN ?? cfg.topN)),
    diversityMinDiff: cfg.diversityMinDiff,
    limits: { timeMs: Math.max(1, cfg.timeLimitSec) * 1000, maxNodes: 0 },
    useDominance: cfg.useDominance,
    maxCandidatesPerSlot: cfg.maxCandidatesPerSlot,
  };
}
