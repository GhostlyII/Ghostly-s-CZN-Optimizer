import type { GameData } from '../gameData';
import { DEFAULT_TOP_N, defaultOptimizerConfig, enabledConstraints, OLD_DEFAULT_TOP_N, PRESET_VERSION, withStatGoals, type OptimizerConfig, type StatLayer } from '../optimizer/prepare';
import type { AccountDocument } from '../../persistence/schema';
import type { BuildProfile, Fragment, Settings } from '../types';
import { buildRank, statValueModel, type BuildRank, type StatValueModel } from './buildRank';
import { prepareCharacter } from './stats';
import { relicCfgOf } from '../relics/relicCombat';
import { defaultPreset } from '../buildPresets';
import { styledProfile, withPlayStyle } from '../playStyles';

type SetupSource = Pick<AccountDocument, 'characters' | 'customProfiles' | 'optimizerConfigs' | 'settings' | 'partners'>;

/**
 * Switching build type, the one rule for every path (Optimizer picker, Use this build type, back to the
 * recommended preset, an automatic recommendation change): the new build's own settings (scoring, weights,
 * sets, main stats, its optional targets) replace the old build's; the player's inventory choices (slot locks,
 * who to take pieces from, rarity/level filters), result count, time limit and stat goals are kept.
 */
export function switchPresetConfig(gd: GameData, cid: string, next: BuildProfile | null, settings: Settings, saved: OptimizerConfig, previous: BuildProfile | null, keepObjective = false): OptimizerConfig {
  const defaults = defaultOptimizerConfig(gd, cid, next, settings);
  // The old build's own optional targets, untouched by the player, go with the old build.
  const fromPrevious = (c: OptimizerConfig['constraints'][number]) =>
    !c.enabled && !!previous?.targets.some(t => t.stat === c.stat && t.min === c.min && t.max === c.max && t.note === c.note);
  const kept = saved.constraints.filter(c => !fromPrevious(c));
  const added = defaults.constraints.filter(d => !kept.some(c => c.stat === d.stat));
  return withStatGoals(gd, cid, {
    ...defaults,
    topN: saved.topN, timeLimitSec: saved.timeLimitSec,
    pool: { ...saved.pool, mainStats: defaults.pool.mainStats },
    constraints: [...kept, ...added],
    objective: keepObjective ? saved.objective : defaults.objective,
  });
}

/** Brings settings saved under older preset defaults up to PRESET_VERSION. */
function upgradeConfig(gd: GameData, cid: string, saved: OptimizerConfig, profile: BuildProfile | null, settings: Settings): OptimizerConfig {
  const version = saved.presetVersion ?? 0;
  if (version >= PRESET_VERSION) return saved;
  const next = upgradeBefore3(gd, cid, saved, profile, settings);
  // 5.0.137 (version 3): the default result count went from 10 to 50. A saved 10 is the old default, so it gives way;
  // any other count (20, 200, ...) is the player's own choice and stays.
  // It only follows the new default when the account default is that new default too: a player who set the account default to something
  // else (20) and left a character at the old 10 keeps that 10.
  const follows = next.topN === OLD_DEFAULT_TOP_N && settings.defaultTopN === DEFAULT_TOP_N;
  return { ...next, presetVersion: PRESET_VERSION, topN: follows ? DEFAULT_TOP_N : next.topN };
}

/** The upgrades up to preset version 2 (5.0.94, 5.0.96). */
function upgradeBefore3(gd: GameData, cid: string, saved: OptimizerConfig, profile: BuildProfile | null, settings: Settings): OptimizerConfig {
  const version = saved.presetVersion ?? 0;
  if (version >= 2) return saved;
  const defaults = defaultOptimizerConfig(gd, cid, profile, settings);
  const weighted = saved.objective.kind === 'weighted';
  if (version === 0) {
    // Before 5.0.94: refresh source/model defaults once; keep restrictions, goals, custom builds and advanced objectives.
    if (profile?.custom || !weighted) return saved;
    const same = !!profile && saved.profileId === profile.id;
    return {
      ...saved,
      objective: same ? { ...saved.objective, basis: defaults.objective.basis, weights: saved.objective.weights ?? defaults.objective.weights } : defaults.objective,
      setRequirement: same ? saved.setRequirement : defaults.setRequirement,
    };
  }
  // 5.0.94-5.0.95 put every build on guide priorities; DPS builds return to kit damage. Weights are kept.
  return { ...saved, objective: weighted ? { ...saved.objective, basis: defaults.objective.basis } : saved.objective };
}

/**
 * The Optimizer settings for a character's selected build type. Saved settings for that build are kept
 * (after upgrading old defaults); settings saved for another build switch over by switchPresetConfig.
 * `profiles`: the character's build types including custom ones, to recognize the previous build.
 */
export function recommendationConfig(gd: GameData, cid: string, profile: BuildProfile | null, settings: Settings, saved?: OptimizerConfig, manual = false, profiles: BuildProfile[] = [], playStyle?: string | null): OptimizerConfig {
  // The character's play style (mix, goal and sub-stat order) applies on every path, so every screen reads the same settings (review fix 2).
  const styledGd = withPlayStyle(gd, cid, playStyle);
  const cfg = resolveConfig(styledGd, cid, styledProfile(profile, cid, playStyle), settings, saved, manual, profiles.map((p) => styledProfile(p, cid, playStyle)));
  // the owner 2026-12-04: "Fully buffed" is gone from the Optimizer. A saved `true` is ignored for scores and the search (the saved data is not deleted
  // here; the next edit of the settings drops it). The domain functions still accept the flag.
  if (!cfg.objective.fullyBuffed) return cfg;
  const { fullyBuffed: _off, ...objective } = cfg.objective;
  return { ...cfg, objective };
}

function resolveConfig(gd: GameData, cid: string, profile: BuildProfile | null, settings: Settings, saved?: OptimizerConfig, manual = false, profiles: BuildProfile[] = []): OptimizerConfig {
  if (!saved) return defaultOptimizerConfig(gd, cid, profile, settings);
  const previous = saved.profileId === null ? null : profiles.find(p => p.id === saved.profileId) ?? gd.profileById[saved.profileId] ?? null;
  const cfg = upgradeConfig(gd, cid, saved, previous, settings);
  // A deliberately source-free setup (5.0.94+) is custom configuration, including strict set rules.
  if (cfg.profileId === null && !manual && (saved.presetVersion ?? 0) >= 1) return withStatGoals(gd, cid, cfg);
  if (cfg.profileId === (profile?.id ?? null)) return withStatGoals(gd, cid, cfg);
  // An implicit change keeps an advanced objective (Shield, HP, ...) the player chose.
  return switchPresetConfig(gd, cid, profile, settings, cfg, previous, !manual && cfg.objective.kind !== 'weighted');
}

/** The settings the Optimizer would use for a character: active profile and saved (or default) config. */
export function characterSetup(gd: GameData, account: SetupSource, cid: string) {
  const state = account.characters[cid];
  const profiles = [...(gd.profilesByCharacter[cid] ?? []), ...account.customProfiles.filter((p) => p.characterId === cid)];
  const profile = selectedPreset(gd, cid, profiles, state?.activeProfileId);
  const saved = account.optimizerConfigs[cid] as OptimizerConfig | undefined;
  // The character's play style sets the default mix, goal and sub-stat order (a custom build keeps its own; a saved config keeps what the player set).
  const cfg = recommendationConfig(gd, cid, profile, account.settings, saved, !!state?.activeProfileId, profiles, state?.playStyle);
  const p = prepareCharacter(gd, cid, state, account.settings, account.partners, relicCfgOf(cfg.objective));
  return { profile: styledProfile(profile, cid, state?.playStyle), cfg, p };
}

/** Explicit preset choices are authoritative. Automatic always means the current recommended preset. */
export function selectedPreset(gd: Pick<GameData, 'supportCharacters'>, cid: string, profiles: BuildProfile[], activeId?: string | null): BuildProfile | null {
  return profiles.find(p => p.id === activeId) ?? defaultPreset(profiles, gd.supportCharacters.includes(cid));
}

/**
 * What each stat is worth to each of these characters (see statValueModel), for piece potential.
 * Characters: the given ids, else owned ones, else everyone.
 */
export function accountStatModels(gd: GameData, account: SetupSource, ids?: string[]): Map<string, StatValueModel> {
  const owned = gd.characters.filter((c) => account.characters[c.id]?.owned).map((c) => c.id);
  const list = ids ?? (owned.length ? owned : gd.characters.map((c) => c.id));
  const out = new Map<string, StatValueModel>();
  for (const cid of list) {
    if (!gd.characterById[cid]) continue;
    const { profile, cfg, p } = characterSetup(gd, account, cid);
    out.set(cid, statValueModel(gd, p, cfg.objective, profile));
  }
  return out;
}

/**
 * Build rank of every character wearing at least one piece, using the same settings the Optimizer
 * would: the active profile, the saved optimizer settings (Stats Priority and enabled stat targets)
 * or their defaults, and the equipped partner.
 */
export function accountBuildRanks(gd: GameData, account: AccountDocument, layer: StatLayer = 'combat'): Map<string, BuildRank> {
  const worn = new Map<string, Fragment[]>();
  for (const f of account.inventory) if (f.equippedBy && gd.characterById[f.equippedBy]) worn.set(f.equippedBy, [...(worn.get(f.equippedBy) ?? []), f]);
  const out = new Map<string, BuildRank>();
  for (const [cid, frags] of worn) {
    const { profile, cfg, p } = characterSetup(gd, account, cid);
    // 5.0.141: the player's own stat goals read the stat view (guide goals stay Before combat).
    const constraints = enabledConstraints(cfg, layer);
    out.set(cid, buildRank(gd, p, cfg.objective, profile, constraints, frags));
  }
  return out;
}
