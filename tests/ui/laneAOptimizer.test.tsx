// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { SLOT_IDS } from '@/domain/types';
import { pickSearch } from '../helpers/searchSelect';
import type { SearchProgress, SearchReport } from '@/domain/optimizer/types';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(async () => {
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'renoa', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}`, gameUid: `UID-${i}`, notes: 'private note' })));
    for (const c of ['renoa', 'rin', 'haru']) st.updateCharacter(c, { owned: true });
    for (const slot of SLOT_IDS) {
      const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
      if (f) st.equip('renoa', f.id);
    }
    st.setOptimizerConfig('renoa', { ...defaultOptimizerConfig(gd, 'renoa', null), constraints: [{ stat: 'critRate', min: 5, enabled: true }], setRequirement: { mode: 'any' }, timeLimitSec: 30 });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A finished report whose best build is made of pieces renoa does not wear (so something changes). */
function fakeReport(score = 150, status: SearchReport['status'] = 'complete'): SearchReport {
  const inv = useApp.getState().account.inventory;
  const itemIds = Object.fromEntries(SLOT_IDS.map((s) => [s, inv.filter((f) => f.slot === s && !f.equippedBy)[0]?.id]).filter(([, id]) => id));
  return {
    requestId: 'fake', status, proven: status === 'complete',
    results: [{ itemIds, score, finals: {} as never, sets: [], constraints: { ok: true, shortfall: 0, details: [] }, conditional: {} as never }],
    nodes: 1, leaves: 1, prunedByBound: 0, prunedByFeasibility: 0, elapsedMs: 5, candidates: {} as never, combinations: 1, notes: [],
  };
}

const mockRuns = (make: (call: number) => SearchReport) => {
  let n = 0;
  return vi.spyOn(optimizerClient(), 'runParallel').mockImplementation(() => ({ promise: Promise.resolve(make(n++)), cancel() {} }));
};

async function runOnce() {
  fireEvent.click(await screen.findByTestId('opt-run'));
  return screen.findAllByTestId('result-card');
}

describe('Lane A: Optimizer page', () => {
  it('Q29: Run again searches again with the same settings and keeps the results shown', async () => {
    const spy = mockRuns(() => fakeReport());
    render(<OptimizerPage />);
    await runOnce();
    expect(spy).toHaveBeenCalledTimes(1);
    const first = spy.mock.calls[0][0];
    fireEvent.click(await screen.findByTestId('opt-run-again'));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    const second = spy.mock.calls[1][0];
    expect({ ...second, requestId: '' }).toEqual({ ...first, requestId: '' });
    expect(screen.getAllByTestId('result-row').length).toBeGreaterThan(0);
  });

  it('Q30/Q38: each result shows In and Out, and the Equip in game click line', async () => {
    mockRuns(() => fakeReport());
    render(<OptimizerPage />);
    const cards = await runOnce();
    const line = within(cards[0]).getByTestId('result-inout').textContent ?? '';
    expect(line).toMatch(/^In: .+Out: .+/);
    expect(line).not.toMatch(/frag-\d|UID/);
    expect(await within(cards[0]).findByTestId('result-click-line')).toHaveTextContent(/will click: the game's filter/);
    expect(screen.getByTestId('opt-run-line')).toHaveTextContent(/clicks nothing in the game/);
  });

  it('Q32: Copy as text puts a Discord-friendly build on the clipboard without ids', async () => {
    mockRuns(() => fakeReport());
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { written.push(t); } } });
    render(<OptimizerPage />);
    const cards = await runOnce();
    fireEvent.click(await within(cards[0]).findByTestId('result-more'));
    fireEvent.click(await screen.findByTestId('result-copy-text'));
    await waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toMatch(/^\*\*Renoa - build #1\*\*/);
    expect(written[0]).toContain('In: ');
    expect(written[0]).not.toMatch(/frag-\d|UID|private note/);
    expect(useUi.getState().toasts.some((t) => t.text.includes('Copied this build as text'))).toBe(true);
  });

  it('Q38: while a single run is going the button says Finish now and a time left estimate shows', async () => {
    const cancel = vi.fn();
    vi.spyOn(optimizerClient(), 'runParallel').mockImplementation((_req, _t, onProgress) => {
      const p: SearchProgress = { requestId: 'x', fraction: 0.5, nodes: 10, elapsedMs: 10_000, bestScore: 5, found: 1 };
      queueMicrotask(() => onProgress?.(p));
      return { promise: new Promise<SearchReport>(() => undefined), cancel };
    });
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    const stop = await screen.findByTestId('opt-cancel');
    expect(stop).toHaveTextContent('Finish now');
    expect(await screen.findByTestId('opt-time-left')).toHaveTextContent(/about 10 s left \(estimate\)/);
    fireEvent.click(stop);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('Q22: Copy settings refuses with a list when a goal does not fit, and changes nothing', async () => {
    const renoa = gd.characterById.renoa;
    const target = gd.characters.find((c) => c.id !== 'renoa' && c.attribute !== renoa.attribute && useApp.getState().account.characters[c.id]?.owned)!;
    const foreign = (['passion', 'order', 'justice', 'void', 'instinct'] as const).find((a) => a !== target.attribute && a === renoa.attribute) ?? renoa.attribute;
    act(() => {
      const cfg = useApp.getState().account.optimizerConfigs.renoa as ReturnType<typeof defaultOptimizerConfig>;
      useApp.getState().setOptimizerConfig('renoa', { ...cfg, constraints: [...cfg.constraints, { stat: `${foreign}Dmg` as never, min: 30, enabled: true }] });
    });
    const before = JSON.stringify(useApp.getState().account.optimizerConfigs[target.id]);
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-copy-settings'));
    await pickSearch(await screen.findByTestId('copy-settings-target'), target.id);
    expect(await screen.findByTestId('copy-settings-blockers')).toHaveTextContent(/another attribute/);
    expect(screen.getByTestId('copy-settings-apply')).toBeDisabled();
    expect(JSON.stringify(useApp.getState().account.optimizerConfigs[target.id])).toBe(before);
  });

  it('Q22: Copy settings confirms naming the old settings, copies, and Undo restores them', async () => {
    const target = 'haru';
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-copy-settings'));
    await pickSearch(await screen.findByTestId('copy-settings-target'), target);
    const ready = await screen.findByTestId('copy-settings-ready');
    expect(ready).toHaveTextContent(/Haru's settings now: the recommended defaults \(nothing saved yet\)/);
    fireEvent.click(screen.getByTestId('copy-settings-apply'));
    await waitFor(() => expect(useUi.getState().confirmReq).not.toBeNull());
    const req = useUi.getState().confirmReq!;
    expect(req.title).toContain('Haru');
    expect(req.body).toMatch(/Haru's settings now are: the recommended defaults/);
    expect(useApp.getState().account.optimizerConfigs[target]).toBeUndefined();
    await act(async () => req.resolve(true));
    await waitFor(() => expect(useApp.getState().account.optimizerConfigs[target]).toBeDefined());
    const saved = useApp.getState().account.optimizerConfigs[target] as ReturnType<typeof defaultOptimizerConfig>;
    expect(saved.constraints).toEqual([{ stat: 'critRate', min: 5, enabled: true }]);
    // Saved under Haru's own current build type, with Renoa's goals and sets.
    expect(saved.profileId).toBe(gd.profilesByCharacter.haru[0].id);
    expect(saved.setRequirement).toEqual({ mode: 'any' });
    const toast = useUi.getState().toasts.find((t) => t.action?.label === 'Undo')!;
    expect(toast.text).toContain('Copied Renoa');
    act(() => toast.action!.run());
    // Haru had nothing saved, so Undo removes the saved entry (she follows the recommended defaults again) instead of saving the default as her own.
    expect(useApp.getState().account.optimizerConfigs[target]).toBeUndefined();
  });

  it('Q22: cancelling the confirmation copies nothing', async () => {
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-copy-settings'));
    await pickSearch(await screen.findByTestId('copy-settings-target'), 'haru');
    fireEvent.click(await screen.findByTestId('copy-settings-apply'));
    await waitFor(() => expect(useUi.getState().confirmReq).not.toBeNull());
    await act(async () => useUi.getState().confirmReq!.resolve(false));
    expect(useApp.getState().account.optimizerConfigs.haru).toBeUndefined();
  });

  it('Q31: the diagnostic only runs on the button, names the goal, and leaves the results alone', async () => {
    // Call 0 is the normal run (score 100); later calls are the diagnostic with the goal dropped (score 140).
    const spy = mockRuns((n) => fakeReport(n === 0 ? 100 : 140));
    render(<OptimizerPage />);
    const cards = await runOnce();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('opt-diag-result')).toBeNull();
    const storedBefore = useResults.getState().byCharacter.renoa;
    const cfgBefore = JSON.stringify(useApp.getState().account.optimizerConfigs.renoa);
    fireEvent.click(screen.getByTestId('opt-diag'));
    const panel = await screen.findByTestId('opt-diag-result');
    await waitFor(() => expect(screen.getAllByTestId('opt-diag-row')).toHaveLength(1));
    expect(spy).toHaveBeenCalledTimes(2);
    const diagReq = spy.mock.calls[1][0];
    expect(diagReq.constraints).toEqual([]);
    expect(diagReq.softConstraints).toBe(false);
    expect(diagReq.topN).toBe(1);
    expect(panel).toHaveTextContent(/Crit Chance ≥ 5/);
    expect(panel).toHaveTextContent(/Without it the best build scores/);
    // Display only: stored run, saved settings and shown cards are untouched.
    expect(useResults.getState().byCharacter.renoa).toBe(storedBefore);
    expect(JSON.stringify(useApp.getState().account.optimizerConfigs.renoa)).toBe(cfgBefore);
    expect(screen.getAllByTestId('result-row')).toHaveLength(1);
    expect(screen.getByTestId('opt-grid-count')).toHaveTextContent('1 build');
  });

  it('layout: a control column with Optimize, a More menu, Defaults, and fold rows that fold and remember', () => {
    localStorage.removeItem('czno.fold.opt.filters');
    const { unmount } = render(<OptimizerPage />);
    const control = screen.getByTestId('opt-control');
    expect(within(control).getByTestId('opt-run')).toBeInTheDocument();
    expect(within(control).getByTestId('opt-defaults')).toBeInTheDocument();
    const more = within(control).getByTestId('opt-more') as HTMLDetailsElement;
    expect(more.open).toBe(false);
    fireEvent.click(within(more).getByText('More'));
    more.open = true;
    expect(within(more).getByTestId('opt-copy-settings')).toBeInTheDocument();
    expect(within(more).getByTestId('opt-reset-all-builds')).toBeInTheDocument();
    const row = screen.getByTestId('fold-opt.filters');
    expect(row).not.toHaveClass('folded');
    fireEvent.click(screen.getByTestId('fold-opt.filters-toggle'));
    expect(screen.getByTestId('fold-opt.filters')).toHaveClass('folded');
    unmount();
    render(<OptimizerPage />);
    expect(screen.getByTestId('fold-opt.filters')).toHaveClass('folded');
    localStorage.removeItem('czno.fold.opt.filters');
  });
});
