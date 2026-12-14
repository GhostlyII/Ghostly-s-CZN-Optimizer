// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { GoalBars } from '@/ui/components/CharacterListExtras';
import { CharacterPage } from '@/ui/pages/CharacterPage';
import { CharactersPage } from '@/ui/pages/CharactersPage';

afterEach(() => {
  cleanup();
  localStorage.removeItem('czno.charactersView');
});

it('shows one bar for identical goals and labels distinct combat bases', () => {
  const previous = useApp.getState().account;
  const account = emptyAccount();
  const { gd } = useApp.getState();
  const characterId = 'olga';
  account.inventory = generateFragments(gd, { count: 1, seed: 7, levels: 'max' });
  account.inventory[0].equippedBy = characterId;
  const config = defaultOptimizerConfig(gd, characterId, null, account.settings);
  const goal = { stat: 'atk', min: 601, enabled: true } as const;
  account.optimizerConfigs[characterId] = {
    ...config,
    constraints: [goal, { ...goal }, { ...goal, note: 'Potential 7 stat goal (for A).' }],
  };
  act(() => useApp.setState({ account }));
  try {
    render(<GoalBars characterId={characterId} rank={undefined} />);
    const rows = screen.getAllByTestId('goal-bar-atk');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('(In combat)');
    expect(rows[1]).toHaveTextContent('(Before combat)');
  } finally {
    cleanup();
    act(() => useApp.setState({ account: previous }));
  }
});

it('shows the shared relic suggestions and world picker in List', () => {
  render(<CharactersPage />);
  const panel = within(screen.getByTestId('list-suggested-relics'));
  expect(panel.getByRole('heading', { name: 'Suggested relics' })).toBeInTheDocument();
  expect(panel.getByTestId('relic-advisor-chaos')).toBeInTheDocument();
  for (const slot of ['weapon', 'armor', 'accessory']) {
    expect(panel.getByTestId(`advisor-slot-${slot}`)).toBeInTheDocument();
  }
  expect(panel.queryByRole('button', { name: 'Suggestions only' })).toBeNull();
  expect(panel.getByText('Not part of your build')).toBeInTheDocument();
  expect(panel.getByTestId('relic-weakness')).toBeVisible();
  const how = panel.getByRole('button', { name: /How these are picked/ });
  fireEvent.click(how);
  const why = screen.getByTestId('relic-advisor-why');
  expect(why).toHaveTextContent('Only chosen relics can affect the combat score');
  expect(within(why).queryByTestId('relic-weakness')).toBeNull();
  fireEvent.click(how);
});

it.each(['character', 'list', 'goals'])('opens rank help in %s with the objective rolls', (view) => {
  const previousAccount = useApp.getState().account;
  const previousCharacter = useUi.getState().characterId;
  const previousPage = useUi.getState().page;
  const { gd } = useApp.getState();
  const account = emptyAccount();
  const characterId = 'olga';
  const piece = generateFragments(gd, { count: 1, seed: 7, levels: 'max' })[0];
  account.inventory = [{ ...piece, equippedBy: characterId }];
  act(() => {
    useApp.setState({ account });
    useApp.getState().updateCharacter(characterId, { owned: true });
    useUi.setState({ characterId, page: view === 'character' ? 'character' : 'characters' });
  });
  try {
    localStorage.setItem('czno.charactersView', view);
    render(view === 'character' ? <CharacterPage /> : <CharactersPage />);
    const row = screen.getByTestId(
      view === 'character' ? 'char-build-rank' : view === 'list' ? 'row-rank-olga' : 'goal-row-olga',
    );
    fireEvent.click(within(row).getByTestId('score-help'));
    const dialog = within(screen.getByRole('dialog', { name: 'How to raise this' }));
    expect(dialog.getByTestId('score-help-grade')).toHaveTextContent(/Build grade \d+\.\d\d%/);
    expect(dialog.getByTestId('score-help-rolls')).toHaveTextContent(/Best next rolls:.+%/);
    expect(useUi.getState().characterId).toBe(characterId);
    expect(useUi.getState().page).toBe(view === 'character' ? 'character' : 'characters');
  } finally {
    cleanup();
    act(() => {
      useApp.setState({ account: previousAccount });
      useUi.setState({ characterId: previousCharacter, page: previousPage });
    });
  }
});

it.each([
  [null, 'List'],
  ['invalid', 'List'],
  ['grid', 'Grid'],
  ['list', 'List'],
  ['goals', 'Goals'],
])('selects the correct Characters view with preference %s', (saved, view) => {
  if (saved !== null) localStorage.setItem('czno.charactersView', saved);
  render(<CharactersPage />);
  expect(screen.getByRole('button', { name: view })).toHaveClass('on');
  expect(localStorage.getItem('czno.charactersView')).toBe(saved);
});
