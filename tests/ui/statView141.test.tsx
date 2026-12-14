// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { optimizerClient } from '@/domain/optimizer/client';
import { runSearch } from '@/domain/optimizer/search';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { setStatView } from '@/ui/statView';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  setStatView('combat');
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'rossweisse', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 160, seed: 41, levels: 'max' }));
    // Crown of Corruption: +10% Crit Chance on Justice Attack cards, counted In combat only.
    st.updateCharacter('rossweisse', { owned: true, manualRelics: [{ id: 'eq_ds05_005', star: 5 }], saveDataPick: 'manual' });
    st.setOptimizerConfig('rossweisse', { ...defaultOptimizerConfig(gd, 'rossweisse', null), constraints: [], setRequirement: { mode: 'any' }, topN: 6, timeLimitSec: 30 });
  });
  vi.spyOn(optimizerClient(), 'runParallel').mockImplementation((req) => ({ promise: Promise.resolve(runSearch(req)), cancel() {} }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Optimizer results: Stats switch and the suggestions note', () => {
  it('opens on In combat; the switch changes the stat columns (Before combat Crit Chance lacks the Crown +10), and the note texts are there', async () => {
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    const grid = await screen.findByTestId('opt-results-grid');
    const seg = screen.getByTestId('opt-stat-view-seg');
    expect(within(seg).getByRole('button', { name: 'In combat' })).toHaveClass('on');
    const critCol = () => {
      const row = within(grid).getAllByTestId('result-row')[0];
      return parseFloat((within(row).getAllByRole('gridcell')[6].textContent ?? '').replace(/[^\d.\-]/g, ''));
    };
    const inCombat = critCol();
    fireEvent.click(within(seg).getByRole('button', { name: 'Before combat' }));
    const before = critCol();
    expect(within(seg).getByRole('button', { name: 'Before combat' })).toHaveClass('on');
    // The Crown's +10 Crit Chance counts In combat only, so the two numbers differ by it.
    expect(inCombat - before).toBeCloseTo(10, 0);
    expect(screen.getByTestId('opt-suggestions-note').textContent).toContain('These builds are suggestions. The Optimizer ranks them by its damage model: the average hit of a 100% damage card, with the bonuses you count. Real fights add card order, stacks, enemy mechanics and team buffs, so a build a little lower in the list can play better. Treat the top results as a strong starting point and use your own judgement for the final pick.');
  });

  it('the Stats switch is on the Optimizer before any run (it also decides what your own stat goals check)', async () => {
    render(<OptimizerPage />);
    expect(screen.queryByTestId('opt-results-grid')).toBeNull();
    const seg = await screen.findByTestId('opt-stat-view-seg');
    expect(within(seg).getByRole('button', { name: 'In combat' })).toHaveClass('on');
    fireEvent.click(within(seg).getByRole('button', { name: 'Before combat' }));
    expect(within(screen.getByTestId('opt-stat-view-seg')).getByRole('button', { name: 'Before combat' })).toHaveClass('on');
  });

  it('the suggestions note names the model the goal really ranks by (Support: the guide priorities, not a 100% damage card)', async () => {
    act(() => {
      const cfg = useApp.getState().account.optimizerConfigs.rossweisse as ReturnType<typeof defaultOptimizerConfig>;
      useApp.getState().setOptimizerConfig('rossweisse', { ...cfg, objective: { ...cfg.objective, kind: 'weighted', basis: 'guide' } });
    });
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    await screen.findByTestId('opt-results-grid');
    const text = screen.getByTestId('opt-suggestions-note').textContent ?? '';
    expect(text).toContain("The Optimizer ranks them by the build's stat priorities, with the bonuses you count.");
    expect(text).not.toMatch(/100% damage card/);
  });

  it('the info tip names the relic and In combat advice', async () => {
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    await screen.findByTestId('opt-results-grid');
    const note = screen.getByTestId('opt-suggestions-note');
    fireEvent.focus(note.querySelector('.tip')!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Count your relics and combat bonuses (In combat) so crit is judged at its real value; near 100% Crit Chance, Crit DMG is worth more.');
  });
});

// 5.0.141 P4 / P5: the stat view store opens on In combat at every launch and is never saved.
describe('stat view store', () => {
  it('starts on In combat, changes for the session, and is back on In combat on a fresh module load (a new launch)', async () => {
    vi.resetModules();
    const a = await import('@/ui/statView');
    expect(a.getStatView()).toBe('combat');
    a.setStatView('screen');
    expect(a.getStatView()).toBe('screen');
    expect(localStorage.length).toBe(0);
    vi.resetModules();
    const b = await import('@/ui/statView');
    expect(b.getStatView()).toBe('combat');
  });
});
