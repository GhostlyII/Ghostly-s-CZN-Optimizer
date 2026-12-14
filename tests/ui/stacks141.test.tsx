// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { relicLineKey } from '@/domain/relics/relicCombat';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

// 5.0.141 P2: the stack counter in the Relics compare tray is the Optimizer's own setting (for a relic the character has chosen); the break-even line follows it.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const OPE = 'eq_ds05_007';

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

const setup = async (chosen: boolean, fullyBuffed = false) => {
  if (chosen) act(() => useApp.getState().updateCharacter('rossweisse', { manualRelics: [{ id: OPE, star: 5 }], saveDataPick: 'manual' }));
  if (fullyBuffed) act(() => useApp.getState().setOptimizerConfig('rossweisse', { ...defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]), objective: { ...defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]).objective, fullyBuffed: true } }));
  const user = userEvent.setup();
  render(<RelicsPage />);
  await user.click(screen.getByTestId('relic-this-season'));
  const add = async (id: string) => {
    const search = screen.getByTestId('relic-search') as HTMLInputElement;
    await user.clear(search);
    await user.type(search, relic(id).name);
    const btn = document.querySelector(`[data-testid="relic-compare-${id}"]`) as HTMLElement | null;
    expect(btn).not.toBeNull();
    await user.click(btn!);
  };
  // The tray's pieces outlive a test (module state): add them only the first time, or the second click would remove them again.
  if (!screen.queryByTestId('relic-damage-who')) {
    await add(OPE);
    await add('eq_pub_036');
  }
  await pickSearch(screen.getByTestId('relic-damage-who'), 'rossweisse');
  return user;
};
const optCfg = () => useApp.getState().account.optimizerConfigs.rossweisse as { objective: { relicLines?: Record<string, { stacks?: number }> } } | undefined;

describe('stack counter in the compare tray', () => {
  it('a chosen piece: the counter changes the shared setting and the Applies row, and prints the break-even line', async () => {
    const user = await setup(true);
    expect(screen.getAllByTestId('relic-stack-counter')).toHaveLength(1);
    expect(screen.getByTestId('relic-stack-count').textContent).toBe('10 of 10 Bind stacks');
    expect(screen.getAllByTestId('relic-applies-always').some((n) => /10 Bind stacks counted \(max\)/.test(n.textContent ?? ''))).toBe(true);
    // Wording only (render check 5.0.141): the "never" case now reads "never beats"; same three outcomes accepted.
    expect(screen.getByTestId('relic-break-even').textContent).toMatch(/^Overloaded Power Engine (beats Heart of the Jewel (from \d+ stacks?|at every stack count)|doesn't beat Heart of the Jewel at any stack count \(max 10\))\.$/);

    await user.click(screen.getByRole('button', { name: 'Fewer Bind stacks' }));
    expect(screen.getByTestId('relic-stack-count').textContent).toBe('9 of 10 Bind stacks');
    // Pins exactly 9 stacks: the text must END with "9 of 10 Bind stacks" (the old loose pattern did not pin the end of the text).
    expect(screen.getAllByTestId('relic-applies-always').some((n) => / · 9 of 10 Bind stacks$/.test((n.textContent ?? '').trim()))).toBe(true);
    // The same setting the Optimizer reads.
    expect(optCfg()!.objective.relicLines![relicLineKey(OPE, 0)].stacks).toBe(9);
    // Keyboard: the counter is a real button, so Enter / Space work on it.
    const more = screen.getByRole('button', { name: 'More Bind stacks' });
    more.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('relic-stack-count').textContent).toBe('10 of 10 Bind stacks');
  });

  it('a piece the character has not chosen keeps its counter in the tray: nothing is saved', async () => {
    const user = await setup(false);
    await user.click(screen.getByRole('button', { name: 'Fewer Bind stacks' }));
    expect(screen.getByTestId('relic-stack-count').textContent).toBe('9 of 10 Bind stacks');
    expect(screen.getAllByTestId('relic-applies-always').some((n) => / · 9 of 10 Bind stacks$/.test((n.textContent ?? '').trim()))).toBe(true);
    expect(optCfg()?.objective.relicLines ?? {}).toEqual({});
  });

  // Round 1.0 C4: a saved Fully buffed is ignored (the Optimizer no longer has the switch), so the counter is never locked by it.
  it('a saved Fully buffed is ignored: the counter is not locked', async () => {
    await setup(true, true);
    expect(screen.getByTestId('relic-stack-count').textContent).toBe('10 of 10 Bind stacks');
    expect((screen.getByRole('button', { name: 'Fewer Bind stacks' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('relic-stack-fully-buffed')).toBeNull();
  });
});
