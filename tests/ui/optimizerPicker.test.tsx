// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults, type StoredRun } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { estimateText, orderTeam, poolSummary, readRecents, pushRecent, runEquipStatus, readTeam } from '@/domain/optimizer/pickerInfo';
import { SLOT_IDS } from '@/domain/types';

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
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: null, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    useApp.getState().addFragments(generateFragments(gd, { count: 90, seed: 7, levels: 'max' }));
    for (const c of ['renoa', 'rin', 'haru']) useApp.getState().updateCharacter(c, { owned: true });
    useApp.getState().updateCharacter('rin', { favorite: true });
    for (const slot of SLOT_IDS) {
      const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
      if (f) useApp.getState().equip('renoa', f.id);
    }
  });
});
afterEach(() => cleanup());

function fakeRun(cid: string, score = 150, ranAt = new Date().toISOString()): StoredRun {
  const itemIds = Object.fromEntries(useApp.getState().account.inventory.filter((f) => f.equippedBy === cid).map((f) => [f.slot, f.id]));
  return { report: { results: [{ itemIds, score }] } as unknown as StoredRun['report'], closest: false, pool: { excluded: 0, perSlot: {}, emptySlots: [] } as unknown as StoredRun['pool'], ranAt };
}

const start = async () => {
  render(<OptimizerPage />);
  return screen.findByTestId('opt-start');
};

describe('Optimizer character picker (OP1-OP12)', () => {
  it('OP1/OP6: shows the build grade and a bar against the recommended build, and can sort by needs optimization', async () => {
    const user = userEvent.setup();
    await start();
    expect(within(screen.getByTestId('opt-status-renoa')).getByTestId('build-rank')).toBeInTheDocument();
    expect(screen.getByTestId('opt-bar-renoa')).toHaveAttribute('title', expect.stringMatching(/% of the recommended \(standard\) build/));
    expect(screen.queryByTestId('opt-bar-haru')).toBeNull();
    const names = () => within(screen.getByTestId('opt-group-owned')).getAllByRole('button').filter((b) => b.dataset.testid?.startsWith('opt-pick-')).map((b) => b.dataset.testid);
    expect(names()).toEqual(['opt-pick-haru', 'opt-pick-renoa']);
    await user.selectOptions(screen.getByTestId('opt-order'), 'needs');
    // haru has no gear (no grade) and comes before the graded renoa
    expect(names()[0]).toBe('opt-pick-haru');
    expect(screen.getByTestId('opt-status-haru')).toHaveTextContent('Unequipped');
  });

  it('OP2: groups Favorites, Owned and Not owned, (the per-tile last-optimized line is gone)', async () => {
    await start();
    expect(within(screen.getByTestId('opt-group-favorites')).getByTestId('opt-pick-rin')).toBeInTheDocument();
    expect(within(screen.getByTestId('opt-group-owned')).getByTestId('opt-pick-renoa')).toBeInTheDocument();
    expect(within(screen.getByTestId('opt-group-unowned')).queryByTestId('opt-pick-renoa')).toBeNull();
    act(() => useResults.getState().setRun('renoa', fakeRun('renoa')));
    expect(screen.queryByTestId('opt-last-renoa')).toBeNull();
  });

  it('OP3: the search has focus, Enter opens the first match and the character joins Recent', async () => {
    const user = userEvent.setup();
    await start();
    const search = screen.getByTestId('opt-search');
    expect(search).toHaveFocus();
    await user.type(search, 'renoa{Enter}');
    expect(useUi.getState().characterId).toBe('renoa');
    expect(readRecents()[0]).toBe('renoa');
  });

  it('OP3/OP4: the Recent row and the dropdown list recently opened characters first', async () => {
    pushRecent('rin');
    pushRecent('haru');
    await start();
    const recent = screen.getByTestId('opt-recent');
    expect(within(recent).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Haru', 'Rin']);
    expect(screen.queryByTestId('char-strip-list')).toBeNull();
    expect(screen.queryByTestId('opt-character')).toBeNull();
    await userEvent.click(within(recent).getByText('Rin'));
    expect(readRecents()[0]).toBe('rin');
    expect(screen.getByTestId('char-strip-list')).toBeInTheDocument();
    const input = screen.getByTestId('opt-character');
    await userEvent.click(input);
    const list = document.getElementById(input.getAttribute('aria-controls')!)!;
    const group = list.querySelector('[role="group"][aria-label="Recent"]')!;
    expect([...group.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual(['Rin', 'Haru']);
    expect(list.querySelector('[role="group"][aria-label="All characters"]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
  });

  it('OP5: Optimize roster opens the Goals view of Characters and says how long it may take', async () => {
    const user = userEvent.setup();
    await start();
    expect(screen.getByTestId('opt-roster-estimate')).toHaveTextContent(/3 characters, up to about \d+ min/);
    await user.click(screen.getByTestId('opt-roster'));
    expect(useUi.getState().page).toBe('characters');
    expect(localStorage.getItem('czno.charactersView')).toBe('goals');
  });

  it('OP8: there is no "Last results" table under the tiles (removed 2026-12-11; the Recent row stays)', async () => {
    await start();
    act(() => {
      useResults.getState().setRun('renoa', fakeRun('renoa', 9999999, '2026-11-20T10:00:00.000Z'));
      useResults.getState().setRun('rin', fakeRun('rin', 50, '2026-11-21T10:00:00.000Z'));
    });
    expect(screen.queryByTestId('opt-last-results')).toBeNull();
    expect(screen.queryAllByTestId('opt-last-row')).toHaveLength(0);
    expect(screen.queryByText('Last results')).toBeNull();
  });

  it('OP7: the tiles carry no quick goal buttons (removed 2026-12-11)', async () => {
    await start();
    expect(screen.queryByTestId('opt-goal-damage-haru')).toBeNull();
    expect(screen.queryByTestId('opt-goal-support-haru')).toBeNull();
  });

  it('OP9: Optimize for team orders the picked characters by priority and offers the next one', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateSettings({ characterOrder: ['haru', 'rin', 'renoa'] }));
    await start();
    await user.click(screen.getByTestId('opt-team-mode'));
    await user.click(screen.getByTestId('opt-pick-renoa'));
    await user.click(screen.getByTestId('opt-pick-haru'));
    expect(useUi.getState().page).toBe('optimizer');
    expect(useUi.getState().characterId).toBeNull();
    expect(screen.getAllByTestId('opt-team-member').map((m) => m.textContent)).toEqual(['1. Haru', '2. Renoa']);
    await user.click(screen.getByTestId('opt-team-start'));
    expect(useUi.getState().characterId).toBe('haru');
    expect(readTeam()).toEqual(['haru', 'renoa']);
    expect(await screen.findByTestId('opt-team-queue')).toHaveTextContent('Next: Renoa');
    await user.click(screen.getByTestId('opt-team-next'));
    expect(useUi.getState().characterId).toBe('renoa');
    expect(screen.getByTestId('opt-team-queue')).toHaveTextContent('Last in the team');
  });

  it('OP10: summarises the fragment pool', async () => {
    await start();
    const p = poolSummary(gd, useApp.getState().account.inventory);
    expect(p.total).toBe(90);
    expect(screen.getByTestId('opt-pool')).toHaveTextContent(`${p.total} pieces, ${p.maxLevel} at max level, ${p.locked} locked, ${p.reserved} reserved, ${p.equipped} worn, ${p.free} free`);
    expect(p.equipped + p.free).toBe(p.total);
  });

  it('OP11: arrow keys move over the tiles', async () => {
    await start();
    const tiles = within(screen.getByTestId('opt-group-owned')).getAllByRole('button').filter((b) => b.dataset.testid?.startsWith('opt-pick-'));
    tiles[0].focus();
    fireEvent.keyDown(tiles[0], { key: 'ArrowRight' });
    expect(tiles[1]).toHaveFocus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowLeft' });
    expect(tiles[0]).toHaveFocus();
    fireEvent.keyDown(tiles[0], { key: 'End' });
    expect(document.activeElement?.getAttribute('data-testid')).toMatch(/^opt-pick-/);
    await userEvent.keyboard('{Enter}');
    expect(useUi.getState().characterId).toBeTruthy();
  });

  it('OP12 retired: hovering a tile shows no relics', async () => {
    const user = userEvent.setup();
    await start();
    await user.hover(screen.getByTestId('opt-pick-renoa'));
    expect(screen.queryByTestId('pick-hover-relics')).toBeNull();
    expect(within(screen.getByTestId('opt-grids')).queryAllByTestId('relic-picture')).toHaveLength(0);
    await user.unhover(screen.getByTestId('opt-pick-renoa'));
  });
});

describe('picker helpers', () => {
  it('rates a stored result as equipped, partly or not worn', () => {
    const inv = useApp.getState().account.inventory;
    const worn = inv.filter((f) => f.equippedBy === 'renoa');
    const ids = Object.fromEntries(worn.map((f) => [f.slot, f.id]));
    expect(runEquipStatus(ids, inv, 'renoa').state).toBe('equipped');
    const other = inv.find((f) => !f.equippedBy)!;
    expect(runEquipStatus({ ...ids, [other.slot]: other.id }, inv, 'renoa').state).toBe('partly');
    expect(runEquipStatus({ [other.slot]: other.id }, inv, 'renoa').state).toBe('not');
  });

  it('words the roster estimate as an estimate and orders a team by priority', () => {
    expect(estimateText({ characters: 0, maxSeconds: 0 })).toMatch(/no owned/);
    expect(estimateText({ characters: 2, maxSeconds: 130 })).toBe('2 characters, up to about 3 min if every search uses its full time limit (usually less; estimate)');
    const acc = { ...useApp.getState().account, settings: { ...useApp.getState().account.settings, characterOrder: ['haru', 'rin', 'renoa'] } };
    expect(orderTeam(gd, acc, new Map(), ['renoa', 'rin', 'haru'])).toEqual(['haru', 'rin', 'renoa']);
  });
});
