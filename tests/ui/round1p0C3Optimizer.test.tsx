// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';

// Round 1.0 C3: "Differ by" wording (#423) and the scroll to the results after an explicit run.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const scroll = vi.fn();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  scroll.mockClear();
  Element.prototype.scrollIntoView = scroll;
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'rossweisse', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    useApp.getState().updateCharacter('rossweisse', { owned: true });
    useApp.getState().addFragments(generateFragments(gd, { count: 60, seed: 21, levels: 'max' }));
    useApp.getState().setOptimizerConfig('rossweisse', { ...defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]), setRequirement: { mode: 'any' } as never });
  });
});
afterEach(() => cleanup());

describe('Optimizer page (round 1.0 C3)', () => {
  it('"Differ by" replaces "Diversity", with Off / 2 / 3 / 4 and a "pieces" word', async () => {
    render(<OptimizerPage />);
    const label = (await screen.findAllByText(/Differ by/))[0];
    const row = label.closest('.row')!;
    expect(row.textContent).toMatch(/Differ by/);
    expect(row.textContent).toMatch(/pieces$/);
    for (const t of ['Off', '2', '3', '4']) expect(row.textContent).toContain(t);
    expect(screen.queryByText(/Diversity/)).toBeNull();
    expect(screen.queryByText(/≥2 different/)).toBeNull();
  });

  it('an explicit run scrolls the results into view once; an automatic update does not', async () => {
    // The results column is below the fold in this test.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 5000, bottom: 5100, left: 0, right: 0, width: 0, height: 100, x: 0, y: 5000, toJSON: () => ({}) });
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    await vi.waitFor(() => expect(scroll).toHaveBeenCalledTimes(1), { timeout: 20000 });
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
    // A change of a setting that matters (the result count alone does not, so a combat share is changed) makes the quick result outdated; the automatic re-run must not scroll.
    scroll.mockClear();
    await screen.findByTestId('opt-run-again', {}, { timeout: 20000 });
    fireEvent.click(screen.getByLabelText('If impossible, show closest'));
    // The automatic re-run must really have happened (a new stored run for the new settings) before "no scroll" means anything.
    const before = useResults.getState().byCharacter.rossweisse?.ranAt;
    const cfgBefore = useResults.getState().byCharacter.rossweisse?.cfgKey;
    await vi.waitFor(() => {
      const run = useResults.getState().byCharacter.rossweisse;
      expect(run?.ranAt !== before || run?.cfgKey !== cfgBefore).toBe(true);
    }, { timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1000));
    expect(scroll).not.toHaveBeenCalled();
  }, 90000);

  it('lists a set the character wears as an active set effect even when the set rules of the run exclude it', async () => {
    const cfg = defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]);
    act(() => {
      // Enough pieces that the pool has every set (a set is listed only when the pool can fill it).
      useApp.getState().addFragments(generateFragments(gd, { count: 400, seed: 3, levels: 'max' }));
      useApp.getState().setOptimizerConfig('rossweisse', { ...cfg, setRequirement: { mode: 'options', options: [{ label: 'x', sets: [{ setId: 'bullet-of-order', pieces: 4 }, { setId: 'cursed-corpse', pieces: 2 }] }], allowBroken: false } as never });
    });
    const open = async () => {
      // The section opens by itself when a required set is not counted; otherwise it is folded.
      const head = await screen.findByText('Combat-only bonuses', { selector: 'b' });
      if (screen.queryAllByTestId('combat-bonus').length === 0) fireEvent.click(head);
      return screen.findAllByTestId('combat-bonus');
    };
    const titles = (rows: HTMLElement[]) => rows.map((r) => r.querySelector('b')?.textContent ?? '');
    let view = render(<OptimizerPage />);
    let t = titles(await open());
    expect(t).toContain('Bullet of Order 4pc');
    expect(t).not.toContain("Glory's Reign 4pc");
    view.unmount();
    // Wear four pieces of Glory's Reign (a 4-piece set outside the option).
    act(() => {
      useApp.setState((st) => {
        const inv = st.account.inventory;
        const seen = new Set<string>();
        const worn = new Set<string>();
        for (const f of inv) if (!seen.has(f.slot) && seen.size < 4) { seen.add(f.slot); worn.add(f.id); }
        return { account: { ...st.account, inventory: inv.map((f) => (worn.has(f.id) ? { ...f, setId: 'glorys-reign', equippedBy: 'rossweisse' } : f)) } };
      });
    });
    view = render(<OptimizerPage />);
    t = titles(await open());
    expect(t).toContain("Glory's Reign 4pc");
    expect(t).toContain('Bullet of Order 4pc');
  }, 60000);
});
