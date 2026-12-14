import { useMemo } from 'react';
import { makeEvaluator, conditionalFromSets, type ObjectiveConfig } from '../domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter, type BuildStats, type PreparedCharacter } from '../domain/calc/stats';
import { withPartnerChoice } from '../domain/calc/partners';
import { relicCfgOf } from '../domain/relics/relicCombat';
import { equippedMap } from '../domain/inventory/ops';
import type { OptimizerConfig } from '../domain/optimizer/prepare';
import type { BuildProfile, CharacterState, Fragment, SlotId } from '../domain/types';
import { useApp } from '../state/store';
import { statValueModel } from '../domain/calc/buildRank';
import { ratingContext, type RatingContext } from '../domain/calc/pieceRating';
import { recommendationConfig, selectedPreset } from '../domain/calc/accountRanks';
import { styledProfile } from '../domain/playStyles';

export function useCharState(characterId: string): CharacterState {
  const gd = useApp((s) => s.gd);
  const st = useApp((s) => s.account.characters[characterId]);
  return useMemo(() => st ?? defaultCharacterState(gd, characterId), [st, gd, characterId]);
}

export function useProfiles(characterId: string): BuildProfile[] {
  const gd = useApp((s) => s.gd);
  const custom = useApp((s) => s.account.customProfiles);
  const playStyle = useApp((s) => s.account.characters[characterId]?.playStyle);
  // Built-in builds as the play style plays them (role and goal), so "Recommended DPS / Support" and the picker follow the active style.
  return useMemo(() => [...(gd.profilesByCharacter[characterId] ?? []).map((p) => styledProfile(p, characterId, playStyle)), ...custom.filter((p) => p.characterId === characterId)], [gd, custom, characterId, playStyle]);
}

/** The profile chosen on the character page (falls back to the first sourced profile). */
export function useActiveProfile(characterId: string): BuildProfile | null {
  const profiles = useProfiles(characterId);
  const st = useCharState(characterId);
  const gd = useApp(s => s.gd);
  // The play style's goal and sub-stat order apply to a built-in build, here and in the settings (recommendationConfig), so every screen agrees.
  // Memoised: a new object every render would make everything that depends on the profile (e.g. the showcase picture) re-run forever.
  return useMemo(() => styledProfile(selectedPreset(gd, characterId, profiles, st.activeProfileId), characterId, st.playStyle), [gd, characterId, profiles, st.activeProfileId, st.playStyle]);
}

/** `partnerOverride`: undefined = the equipped partner; null = no partner; else an owned partner instance id. */
export function usePrepared(characterId: string, partnerOverride?: string | null): PreparedCharacter {
  const gd = useApp((s) => s.gd);
  const settings = useApp((s) => s.account.settings);
  const st = useCharState(characterId);
  const partners = useApp((s) => s.account.partners);
  // 5.0.141 (review fix 5): the relic lines come from the same objective the search reads (useObjective), never a raw saved copy, so the page and the
  // search cannot count different relic lines or Fully buffed.
  const objective = useObjective(characterId);
  const relicLines = objective.relicLines;
  const fullyBuffed = objective.fullyBuffed;
  return useMemo(
    () => prepareCharacter(gd, characterId, withPartnerChoice(st, partnerOverride), settings, partners, relicCfgOf({ relicLines, fullyBuffed })),
    [gd, characterId, st, settings, partners, partnerOverride, relicLines, fullyBuffed],
  );
}

export function useOptimizerConfig(characterId: string): OptimizerConfig {
  const gd = useApp((s) => s.gd);
  const saved = useApp((s) => s.account.optimizerConfigs[characterId]) as OptimizerConfig | undefined;
  const settings = useApp((s) => s.account.settings);
  const profiles = useProfiles(characterId);
  const profile = useActiveProfile(characterId);
  const st = useCharState(characterId);
  const manual = !!st.activeProfileId;
  return useMemo(() => recommendationConfig(gd, characterId, profile, settings, saved, manual, profiles, st.playStyle), [saved, gd, characterId, profile, settings, manual, profiles, st.playStyle]);
}

/** The objective used for scoring outside the optimizer: the saved optimizer objective, else the profile default. */
export function useObjective(characterId: string): ObjectiveConfig {
  return useOptimizerConfig(characterId).objective;
}

/** What pieces are worth to this character, for grading them (pieceRating.ts). */
export function useRatingContext(characterId: string): RatingContext {
  const gd = useApp((s) => s.gd);
  const prepared = usePrepared(characterId);
  const objective = useObjective(characterId);
  const profile = useActiveProfile(characterId);
  return useMemo(() => ratingContext(gd, statValueModel(gd, prepared, objective, profile), profile), [gd, prepared, objective, profile]);
}

export interface CurrentBuild {
  equipped: Partial<Record<SlotId, Fragment>>;
  frags: Fragment[];
  stats: BuildStats;
  prepared: PreparedCharacter;
  score: number;
  unit: string;
  exact: boolean;
}

export function useBuild(characterId: string, override?: Partial<Record<SlotId, Fragment | null>>, partnerOverride?: string | null): CurrentBuild {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const prepared = usePrepared(characterId, partnerOverride);
  const objective = useObjective(characterId);
  return useMemo(() => {
    const equipped = override ? (Object.fromEntries(Object.entries(override).filter(([, f]) => f)) as Partial<Record<SlotId, Fragment>>) : equippedMap(inventory, characterId);
    const frags = Object.values(equipped).filter((f): f is Fragment => !!f);
    const stats = computeBuildStats(gd, prepared, frags);
    const ev = makeEvaluator(gd.formulas, prepared, objective);
    const score = ev.score(stats.finals, conditionalFromSets(stats.sets.active, objective));
    return { equipped, frags, stats, prepared, score, unit: ev.unitLabel, exact: ev.exact };
  }, [gd, inventory, characterId, prepared, objective, override]);
}
