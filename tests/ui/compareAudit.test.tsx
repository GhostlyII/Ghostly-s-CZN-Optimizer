// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ComparePage } from '@/ui/pages/ComparePage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment } from '@/domain/types';
import { bundledGameData } from '@/domain/gameData';
import { defaultCharacterState, ZERO_PARTNER } from '@/domain/calc/stats';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import { searchInputsKey, searchRunKey } from '@/ui/searchInputs';
import { setStatView } from '@/ui/statView';
import { pickSearch } from '../helpers/searchSelect';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
beforeEach(() => {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 12, seed: 72, levels: 'max' });
  account.characters.hugo = {
    ...defaultCharacterState(gd, 'hugo'), owned: true,
    baseStats: { atk: 690, def: 200, hp: 600 },
    potentialLevels: Object.fromEntries(gd.characterById.hugo.potentials.map(p => [p.rank, 0])),
    partner: { ...ZERO_PARTNER, atkPct: 20 },
  };
  const cfg = defaultOptimizerConfig(gd, 'hugo', gd.profileById['hugo--game']);
  // 5.0.141: the player's own goal follows the Stats view (no saved basis is read); In combat is the default view.
  cfg.constraints = [{ stat: 'atk', min: 700, enabled: true }];
  setStatView('combat');
  cfg.setRequirement = { mode: 'any' };
  account.optimizerConfigs.hugo = cfg;
  useApp.setState({ ...initialApp, gd, account, status: 'ready' }, true);
  useUi.setState({ ...initialUi, characterId: 'hugo', compare: { characterId: 'hugo', left: 'current', right: 'current' } }, true);
  useResults.setState({ byCharacter: {}, team: null });
});
afterEach(() => { cleanup(); setStatView('combat'); });

it('offers the Optimizer instead of comparing the current build to itself', () => {
  render(<ComparePage />);
  expect(screen.getByText('Choose a build to compare')).toBeInTheDocument();
  expect(screen.queryByTestId('cmp-stats')).toBeNull();
  act(() => screen.getByRole('button', { name: 'Open Optimizer' }).click());
  expect(useUi.getState()).toMatchObject({ page: 'optimizer', characterId: 'hugo' });
});

it('Compare follows enabled goal layers and updates when a goal is edited or disabled', () => {
  useApp.getState().saveLoadout('hugo', 'Alternative', {}, 'manual');
  render(<ComparePage />);
  const atkRow = () => within(screen.getByTestId('cmp-stats')).getAllByRole('row').find(r => r.textContent?.startsWith('ATK'))!;
  // Before combat view: 690 screen ATK fails 700 even though combat ATK is 828.
  act(() => setStatView('screen'));
  expect(atkRow().querySelector('.neg')).not.toBeNull();
  const cfg = useApp.getState().account.optimizerConfigs.hugo as ReturnType<typeof defaultOptimizerConfig>;
  // 5.0.141 (changed step, same check): the goal's layer is switched with the view, not by editing the goal.
  act(() => setStatView('combat'));
  expect(atkRow().querySelector('.pos')).not.toBeNull();
  act(() => useApp.getState().setOptimizerConfig('hugo', { ...cfg, constraints: [{ ...cfg.constraints[0], enabled: false }] }));
  expect(atkRow().querySelector('svg')).toBeNull();
});

it('Compare blocks an optimizer result after inputs change, while saved builds remain usable', async () => {
  const { account } = useApp.getState();
  const cfg = account.optimizerConfigs.hugo as ReturnType<typeof defaultOptimizerConfig>;
  const pool = buildCandidatePool(account.inventory, 'hugo', cfg.pool);
  const report = runSearch(buildSearchRequest(gd, 'hugo', account.characters.hugo, account.settings, { ...cfg, constraints: [] }, pool, 'compare-audit'));
  expect(report.results.length).toBeGreaterThan(0);
  const run = { report, closest: false, pool, ranAt: new Date().toISOString(), cfgKey: searchRunKey(cfg, 'current', searchInputsKey(gd, account)) };
  useResults.getState().setRun('hugo', run);
  useUi.setState({ compare: { characterId: 'hugo', left: 'current', right: 'result:0' } });
  render(<ComparePage />);
  expect(screen.getByRole('button', { name: 'Equip this build' })).toBeEnabled();
  act(() => useApp.getState().updateCharacter('hugo', { extra: { ...account.characters.hugo.extra, atkFlat: 20 } }));
  expect(screen.getByRole('button', { name: 'Equip this build' })).toBeDisabled();
  expect(screen.getByTestId('cmp-result-outdated')).toHaveTextContent('Run Optimize again');
  act(() => useApp.getState().saveLoadout('hugo', 'Saved alternative', report.results[0].itemIds, 'manual'));
  await pickSearch(screen.getByTestId('cmp-right'), `loadout:${useApp.getState().account.loadouts[0].id}`);
  expect(screen.getByRole('button', { name: 'Equip this build' })).toBeEnabled();
  expect(screen.queryByTestId('cmp-result-outdated')).toBeNull();
});

it('dims identical pieces and marks gains on the result and losses on the current build', () => {
  const { account } = useApp.getState();
  const cfg = account.optimizerConfigs.hugo as ReturnType<typeof defaultOptimizerConfig>;
  const pool = buildCandidatePool(account.inventory, 'hugo', cfg.pool);
  const report = runSearch(buildSearchRequest(gd, 'hugo', account.characters.hugo, account.settings, { ...cfg, constraints: [] }, pool, 'compare-markers'));
  const base = account.inventory[0];
  const make = (id: string, slot: Fragment['slot'], equippedBy: string | null, mainStat: Fragment['mainStat'], substats: Fragment['substats'] = []): Fragment =>
    ({ ...base, id, slot, equippedBy, mainStat, substats });
  const current = make('old', 'shock', 'hugo', { stat: 'atkFlat', value: 30 }, [
    { stat: 'critRate', value: 3 }, { stat: 'critDmg', value: 6 }, { stat: 'hpPct', value: 4 }, { stat: 'defPct', value: 2 },
  ]);
  const result = make('new', 'shock', null, { stat: 'atkFlat', value: 40 }, [
    { stat: 'critDmg', value: 5 }, { stat: 'critRate', value: 4 }, { stat: 'defPct', value: 2 }, { stat: 'hpFlat', value: 10 },
  ]);
  const same = make('same', 'suppression', 'hugo', { stat: 'defFlat', value: 20 });
  const oldMain = make('old-main', 'ideal', 'hugo', { stat: 'atkPct', value: 20 });
  const newMain = make('new-main', 'ideal', null, { stat: 'critRate', value: 12 });
  const added = make('added', 'desire', null, { stat: 'atkPct', value: 20 });
  report.results[0] = { ...report.results[0], itemIds: { shock: result.id, suppression: same.id, ideal: newMain.id, desire: added.id } };
  useApp.setState({ account: { ...account, inventory: [current, result, same, oldMain, newMain, added] } });
  useResults.getState().setRun('hugo', { report, closest: false, pool, ranAt: new Date().toISOString(), cfgKey: searchRunKey(cfg, 'current', searchInputsKey(gd, account)) });
  useUi.setState({ compare: { characterId: 'hugo', left: 'current', right: 'result:0' } });
  render(<ComparePage />);

  const [left, right] = screen.getAllByTestId('slot-grid').map(grid => within(grid));
  const oldCard = within(left.getByTestId('slot-card-shock'));
  const newCard = within(right.getByTestId('slot-card-shock'));
  expect(left.getByTestId('slot-shock')).toHaveTextContent('Different');
  for (const grid of [left, right]) {
    expect(grid.getByTestId('slot-suppression')).toHaveClass('compare-piece-unchanged');
    expect(grid.getByTestId('slot-suppression')).toHaveAttribute('title', 'Same piece in both builds');
  }
  expect(right.getByTestId('slot-shock')).not.toHaveClass('compare-piece-unchanged');
  expect(newCard.getByText(/ATK.*40/)).toHaveClass('compare-stat-gain');
  expect(oldCard.getByText(/ATK.*30/)).toHaveClass('compare-stat-neutral');
  expect(newCard.getAllByTitle('Higher than your current piece')).toHaveLength(3); // main, substat label and value
  expect(oldCard.getAllByTitle('Higher than the result piece')).toHaveLength(2);
  expect(oldCard.getAllByTitle('Higher than the result piece').every(el => el.classList.contains('compare-stat-loss'))).toBe(true);
  expect(newCard.getAllByTitle('Lower than your current piece').every(el => el.classList.contains('compare-stat-neutral'))).toBe(true);
  expect(oldCard.getAllByTitle('Lost stat on the result piece').every(el => el.classList.contains('compare-stat-loss'))).toBe(true);
  expect(newCard.getAllByTitle('New stat compared with your current piece').every(el => el.classList.contains('compare-stat-gain'))).toBe(true);
  expect(newCard.getAllByTitle('Same value as your current piece').every(el => el.classList.contains('compare-stat-neutral'))).toBe(true);
  expect(within(left.getByTestId('slot-card-ideal')).getByTitle('Lost stat on the result piece')).toHaveClass('compare-stat-loss');
  expect(within(right.getByTestId('slot-card-ideal')).getByTitle('New stat compared with your current piece')).toHaveClass('compare-stat-gain');
  expect(within(right.getByTestId('slot-card-desire')).getByTitle('New stat compared with your current piece')).toHaveClass('compare-stat-gain');
});
