// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { defaultOptimizerConfig, type OptimizerConfig } from '@/domain/optimizer/prepare';
import { generateFragments } from '@/domain/inventory/sample';
import { relicLineKey } from '@/domain/relics/relicCombat';

// 5.0.141 P1: the Optimizer's Combat-only bonuses lists the chosen relics' lines (read-only, counter, tick) and has no Fully buffed switch (removed 2026-12-04).
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const CROWN = 'eq_ds05_005';
const OPE = 'eq_ds05_007';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'rossweisse', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.updateCharacter('rossweisse', { owned: true, manualRelics: [{ id: CROWN, star: 5 }, { id: OPE, star: 5 }], saveDataPick: 'manual' });
    // Set effects are listed only when the pool can use them, so give the pool pieces of every set.
    st.addFragments(generateFragments(gd, { count: 400, seed: 3, levels: 'max' }));
    st.setOptimizerConfig('rossweisse', { ...defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]), setRequirement: { mode: 'any' } as never });
  });
});
afterEach(() => cleanup());

const openSection = async () => {
  render(<OptimizerPage />);
  const head = (await screen.findAllByText(/Combat-only bonuses/))[0];
  await userEvent.click(head);
  return screen.findByTestId('relic-lines');
};
const saved = () => useApp.getState().account.optimizerConfigs.rossweisse as { objective: { relicLines?: Record<string, { on?: boolean; stacks?: number }>; fullyBuffed?: boolean } };

describe('relic lines in Combat-only bonuses', () => {
  it('lists the card line read-only and the stacking line with its counter and the kit default', async () => {
    const lines = await openSection();
    const cards = within(lines).getByTestId('relic-line-cards');
    expect(cards.textContent).toMatch(/Crown of Corruption\+10% Crit Chance on Justice Attack cards \(Flicker Blade/);
    expect(within(cards).queryByRole('checkbox')).toBeNull();
    const stacks = within(lines).getByTestId('relic-line-count');
    expect(stacks.textContent).toBe('10 of 10');
    
    expect(lines.textContent).toMatch(/\+3% x 10 = \+30% Crit DMG/);
    expect(lines.textContent).toMatch(/Rossweisse's kit makes Sword Tassel \(Bind\)/);
  });

  it('the counter saves per line, and Reset puts the lines back to their defaults', async () => {
    const lines = await openSection();
    await userEvent.click(within(lines).getByRole('button', { name: 'Fewer Overloaded Power Engine stacks' }));
    expect(saved().objective.relicLines?.[relicLineKey(OPE, 0)]).toEqual({ stacks: 9 });
    expect(within(screen.getByTestId('relic-lines')).getByTestId('relic-line-count').textContent).toBe('9 of 10');
    // The section's own Reset (the button next to the title) clears relicLines.
    const reset = screen.getAllByRole('button', { name: /Reset/ }).find((b) => b.closest('.card')?.textContent?.includes('Combat-only bonuses'))!;
    await userEvent.click(reset);
    expect(saved().objective.relicLines).toBeUndefined();
    expect(screen.getByTestId('relic-line-count').textContent).toBe('10 of 10');
  });

  // Round 1.0 C4 (the owner, 2026-12-04): the Fully buffed switch is gone; a saved `true` is ignored and the saved settings are used.
  it('has no Fully buffed switch; a saved Fully buffed is ignored and the saved counter is used', async () => {
    const lines = await openSection();
    await userEvent.click(within(lines).getByRole('button', { name: 'Fewer Overloaded Power Engine stacks' }));
    expect(screen.queryByTestId('fully-buffed-switch')).toBeNull();
    act(() => useApp.getState().setOptimizerConfig('rossweisse', { ...(useApp.getState().account.optimizerConfigs.rossweisse as OptimizerConfig), objective: { ...saved().objective, fullyBuffed: true } as OptimizerConfig['objective'] }));
    expect(screen.getByTestId('relic-line-count').textContent).toBe('9 of 10');
    expect(screen.getByRole('button', { name: 'More Overloaded Power Engine stacks' })).not.toBeDisabled();
    expect(saved().objective.relicLines?.[relicLineKey(OPE, 0)]).toEqual({ stacks: 9 });
  });

  it('lists only set effects this run can score, with no "Other sets" fold; every listed slider works', async () => {
    await openSection();
    expect(screen.queryByTestId('combat-other-sets')).toBeNull();
    expect(screen.queryByText(/Other sets/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Show all sets/ })).toBeNull();
    const sliders = screen.getAllByTestId('combat-bonus').flatMap((el) => Array.from(el.querySelectorAll<HTMLInputElement>('input[type="range"]')));
    expect(sliders.every((s) => !s.disabled)).toBe(true);
    expect(screen.queryAllByTestId('fully-buffed-share')).toHaveLength(0);
  });

  it('counts the lines in the section summary', async () => {
    await openSection();
    // Crown (cards) and the engine (default 10 stacks) count: at least these two.
    const hint = screen.getAllByText(/\d+ counted/)[0];
    expect(Number(/(\d+) counted/.exec(hint.textContent ?? '')![1])).toBeGreaterThanOrEqual(2);
  });

  it('unticking a listed set keeps it in place', async () => {
    await openSection();
    const row = screen.getAllByTestId('combat-bonus').find((el) => (el.querySelector('input[type="checkbox"]') as HTMLInputElement | null)?.checked && /pc/.test(el.textContent ?? ''));
    expect(row).toBeTruthy();
    const title = row!.querySelector('b')!.textContent!;
    await userEvent.click(row!.querySelector('input[type="checkbox"]')!);
    const same = screen.getAllByTestId('combat-bonus').find((el) => el.querySelector('b')?.textContent === title)!;
    expect(same).toBeTruthy();
    expect((same.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
  });
});
