import type { GameData } from '../gameData';
import { defaultOptimizerConfig, enabledConstraints, type OptimizerConfig } from '../optimizer/prepare';
import type { BuildProfile, Settings } from '../types';
import { weightedBasis } from './objectives';

/**
 * Builds that score and search exactly alike (the owner, 2026-11-20, review F2). Several named variants (for
 * example Arabella's Crit and DoT builds) differ in the guide's notes but start from the same optimizer
 * settings, so they give identical results until the settings are changed. This says so instead of implying a
 * difference; it never changes a score or a setting.
 */
function modelKey(cfg: OptimizerConfig): string {
  const o = cfg.objective;
  const basis = weightedBasis(o);
  const uptimes = Object.fromEntries(Object.entries(o.uptimes).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({
    kind: o.kind,
    basis,
    scaling: o.scaling,
    damageMix: o.damageMix,
    uptimes,
    // 5.0.141: the relic lines the player set change the model too.
    relicLines: o.relicLines ?? null,
    fullyBuffed: !!o.fullyBuffed,
    // Kit damage ignores the guide weights; guide priorities use them.
    weights: basis === 'guide' || o.kind !== 'weighted' ? o.weights : null,
    sets: cfg.setRequirement,
    targets: enabledConstraints(cfg),
    pool: { allowedSets: cfg.pool.allowedSets, mainStats: cfg.pool.mainStats, rarities: cfg.pool.rarities },
  });
}

/** For each built-in build of the character, the other built-in builds with the same optimizer model. */
export function equivalentBuilds(gd: GameData, characterId: string, profiles: BuildProfile[], settings?: Partial<Pick<Settings, 'defaultTopN' | 'defaultTimeLimitSec' | 'defaultGoal'>>): Map<string, BuildProfile[]> {
  const builtIn = profiles.filter((p) => !p.custom);
  const keyed = builtIn.map((p) => ({ p, key: modelKey(defaultOptimizerConfig(gd, characterId, p, settings)) }));
  const out = new Map<string, BuildProfile[]>();
  for (const a of keyed) {
    const same = keyed.filter((b) => b.p.id !== a.p.id && b.key === a.key).map((b) => b.p);
    if (same.length) out.set(a.p.id, same);
  }
  return out;
}
