import { expect, it } from 'vitest';
import { recommendationConfig } from '@/domain/calc/accountRanks';
import { bundledGameData } from '@/domain/gameData';
import { defaultOptimizerConfig, enabledConstraints } from '@/domain/optimizer/prepare';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();
const settings = emptyAccount().settings;

it('a saved Fully buffed is ignored when the settings are resolved; the saved data is not changed', () => {
  const base = defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0], settings);
  const saved = { ...base, objective: { ...base.objective, fullyBuffed: true } };
  const cfg = recommendationConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0], settings, saved, true, gd.profilesByCharacter.rossweisse);
  expect(cfg.objective.fullyBuffed).toBeUndefined();
  expect(saved.objective.fullyBuffed).toBe(true);
});

it('an optional goal saved off still counts for ranking', () => {
  const cons = defaultOptimizerConfig(gd, 'arabella', null).constraints.map((c) => (c.optional ? { ...c, enabled: false } : c));
  expect(enabledConstraints({ constraints: cons }).some((c) => c.optional)).toBe(true);
});
