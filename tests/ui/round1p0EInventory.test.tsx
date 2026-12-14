// @vitest-environment jsdom
import { act, cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { screen } from '@testing-library/react';
import { InventoryPage } from '@/ui/pages/InventoryPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('sizes Inventory grid rows to their content instead of a fixed card band', () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(980);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(980);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(720);
  const { gd, account: before } = useApp.getState();
  const account = emptyAccount();
  account.settings.inventoryView = 'grid';
  account.inventory = generateFragments(gd, { count: 12, seed: 7, levels: 'max' });
  act(() => useApp.setState({ account }));
  try {
    render(<InventoryPage />);
    const cards = within(screen.getByTestId('inv-grid')).getAllByTestId('fragment-card');
    expect(cards.length).toBeGreaterThan(0);
    const wrapper = cards[0].parentElement!;
    const row = wrapper.parentElement!;
    expect(wrapper.style.height).not.toMatch(/px$/);
    expect(wrapper.style.overflow).toBe('');
    expect(wrapper.style.borderRadius).toBe('10px');
    expect(row.hasAttribute('data-index')).toBe(true);
    expect(row.style.alignItems).toBe('stretch');
    for (const c of cards) expect(c.parentElement!.style.overflow).toBe('');
  } finally {
    cleanup();
    act(() => useApp.setState({ account: before }));
  }
});
