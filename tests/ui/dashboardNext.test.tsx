// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { DashboardPage } from '@/ui/pages/DashboardPage';

const gd = bundledGameData();
beforeEach(() => {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 60, seed: 7, levels: 'max' });
  act(() => useApp.setState({ gd, account }));
});
afterEach(() => cleanup());

describe('Dashboard "Do next" panel (page suggestions DB3, DB7, DB9, DB10; 2026-11-23)', () => {
  it('shows the newest Chaos world, next steps from the Assessment counts, and quick actions', async () => {
    const user = userEvent.setup();
    render(<DashboardPage />);
    expect(screen.getByTestId('dash-season')).toHaveTextContent('Newest Chaos: Celestial Bulwark');
    const panel = screen.getByTestId('dash-next');
    expect(panel).toHaveTextContent('Do next');
    // 60 random pieces: at least one verdict count is above zero, so at least one next step shows
    expect(panel.querySelectorAll('[data-testid^="dash-next-"]').length).toBeGreaterThan(0);
    await user.click(screen.getByTestId('dash-quick-mark'));
    expect(useUi.getState().page).toBe('assessment');
    expect(screen.getByTestId('dash-quick-watch')).toHaveTextContent('Keep upgrading?');
    expect(screen.getByTestId('dash-quick-watch')).toHaveTextContent('off');
  });

  it('is not shown on an empty account', () => {
    act(() => useApp.setState({ account: emptyAccount() }));
    render(<DashboardPage />);
    expect(screen.queryByTestId('dash-next')).toBeNull();
  });
});

describe('Dashboard set-by-slot table opens the Inventory on that set and slot (DB5)', () => {
  it('a cell passes its set and slot, and the Inventory starts filtered to them (used once)', async () => {
    const user = userEvent.setup();
    render(<DashboardPage />);
    const cell = document.querySelector('[data-testid^="heat-"]') as HTMLElement;
    expect(cell).toBeTruthy();
    const [, setId, slot] = /^heat-(.+)-(shock|suppression|denial|ideal|desire|imagination)$/.exec(cell.getAttribute('data-testid')!)!;
    await user.click(cell);
    expect(useUi.getState().page).toBe('inventory');
    expect(useUi.getState().inventoryPreset).toEqual({ sets: [setId], slots: [slot] });
    cleanup();
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const { InventoryPage } = await import('@/ui/pages/InventoryPage');
    render(<InventoryPage />);
    // the slot chip of that slot is on, the others are off (the rows are virtualized, so the filter is checked on its controls)
    const chips = [...document.querySelectorAll<HTMLButtonElement>('button.chip[title]')].filter((b) => gd.slots.some((x) => x.name === b.title));
    expect(chips.filter((b) => b.classList.contains('on')).map((b) => b.title)).toEqual([gd.slotById[slot as 'shock'].name]);
    // leaving and coming back by another route clears the preset
    act(() => useUi.getState().go('dashboard'));
    expect(useUi.getState().inventoryPreset).toBeNull();
  });
});
