// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { FragmentCard } from '@/ui/components/FragmentCard';
import { InventoryPage } from '@/ui/pages/InventoryPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])('keeps the wearer readable on a fragment card (compact = %s)', (compact) => {
  const [piece] = generateFragments(useApp.getState().gd, { count: 1, seed: 7, levels: 'max' });
  render(<FragmentCard f={{ ...piece, equippedBy: 'olga' }} compact={compact} />);
  const owner = screen.getByRole('img', { name: 'Worn by Olga' });
  expect(owner).toBeVisible();
  expect(owner.querySelector('.avatar')).toHaveStyle({ width: compact ? '24px' : '32px' });
});

it('uses the larger column budget and leaves a gap inside each virtual Inventory row', () => {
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
    const firstCard = cards[0].parentElement!;
    const firstRow = firstCard.parentElement!;
    const secondRow = firstRow.nextElementSibling as HTMLElement;
    expect(firstRow.children).toHaveLength(3);
    expect(firstCard.style.overflow).toBe('');
    expect(secondRow.style.transform).toMatch(/^translateY\(\d+px\)$/);
    expect(secondRow.style.paddingBottom).toBe('14px');
  } finally {
    cleanup();
    act(() => useApp.setState({ account: before }));
  }
});
