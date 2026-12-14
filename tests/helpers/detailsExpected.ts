import { renderHook } from '@testing-library/react';
import { useMemo } from 'react';
import { buildRank, statValueModel } from '@/domain/calc/buildRank';
import { conditionalFromSets, maxHit } from '@/domain/calc/objectives';
import { bestNextRoll, rollWorth } from '@/domain/calc/scoreExplain';
import { enabledConstraints } from '@/domain/optimizer/prepare';
import { bundledGameData } from '@/domain/gameData';
import { SLOT_IDS, type Fragment, type SlotId } from '@/domain/types';
import { useResults } from '@/state/results';
import { useApp } from '@/state/store';
import { useActiveProfile, useBuild, useObjective, useOptimizerConfig } from '@/ui/hooks';

/**
 * What the Details of a stored result must show, worked out from the domain functions the screen uses (never from the screen's own text):
 * the best next roll, the average / normal / crit hit, the build grade and the score of that result's build.
 */
export function detailsExpected(characterId: string, rowIndex = 0) {
  const gd = bundledGameData();
  const stored = useResults.getState().byCharacter[characterId]!.report.results[rowIndex];
  const { result } = renderHook(() => {
    const inventory = useApp((s) => s.account.inventory);
    const pieces = useMemo(() => Object.fromEntries(SLOT_IDS.map((s) => [s, stored.itemIds[s] ? inventory.find((f) => f.id === stored.itemIds[s]) ?? null : null])) as Partial<Record<SlotId, Fragment | null>>, [inventory]);
    return { proposed: useBuild(characterId, pieces), objective: useObjective(characterId), profile: useActiveProfile(characterId), cfg: useOptimizerConfig(characterId) };
  });
  const { proposed, objective, profile, cfg } = result.current;
  const cond = conditionalFromSets(proposed.stats.sets.active, objective);
  const worth = rollWorth(gd, proposed.prepared, objective, proposed.stats.gearVec, cond);
  const model = statValueModel(gd, proposed.prepared, objective, profile);
  return {
    worth,
    best: bestNextRoll(worth, objective),
    hit: maxHit(gd.formulas, proposed.prepared, objective, proposed.stats.finals, proposed.stats.sets.active),
    rank: proposed.frags.length ? buildRank(gd, proposed.prepared, objective, profile, enabledConstraints(cfg), proposed.frags, model) : null,
  };
}
