// @vitest-environment jsdom
// 5.0.135 new-user comfort round: Show advanced details, the calmer stats table, the Inventory View menu, the build-type label.
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { StatsTable } from '@/ui/components/BuildPanel';
import { computeBuildStats, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { useAdvanced } from '@/ui/advanced';
import { withSource } from '@/ui/pages/OptimizerPage';
import { InventoryPage } from '@/ui/pages/InventoryPage';
import { SettingsPage } from '@/ui/pages/SettingsPage';
import { pickSearch } from '../helpers/searchSelect';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('Show advanced details', () => {
  it('falls back to "has fragments" until the profile is stamped, then follows the setting', () => {
    const { result, rerender } = renderHook(() => useAdvanced());
    expect(useApp.getState().account.settings.showAdvancedDetails).toBeUndefined();
    expect(result.current).toBe(false);
    act(() => useApp.getState().addFragments(generateFragments(useApp.getState().gd, { count: 3, seed: 1 })));
    rerender();
    expect(result.current).toBe(true);
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: false }));
    rerender();
    expect(result.current).toBe(false);
  });

  it('is one switch in Settings → Appearance', async () => {
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: false }));
    render(<SettingsPage />);
    const toggle = screen.getByTestId('settings-advanced');
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(useApp.getState().account.settings.showAdvancedDetails).toBe(true);
  });
});

describe('Calmer stats table', () => {
  const stats = () => {
    const gd = useApp.getState().gd;
    return computeBuildStats(gd, prepareCharacter(gd, 'olga', undefined, useApp.getState().account.settings), []);
  };

  it('shows Fully buffed and From gear only with advanced details or after More columns', async () => {
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: false }));
    const s = stats();
    const { rerender } = render(<StatsTable stats={s} attribute="justice" />);
    const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads()).not.toContain('From gear');
    await userEvent.click(screen.getByTestId('stats-more-cols'));
    expect(heads()).toContain('From gear');
    expect(screen.getByTestId('stats-more-cols')).toHaveTextContent('Fewer columns');
    // An opened row's lines still span every column but the last.
    await userEvent.click(screen.getByText('ATK'));
    const sub = document.querySelector('.stat-row-sub td') as HTMLTableCellElement;
    expect(sub.colSpan).toBe(heads().length - 1);
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: true }));
    rerender(<StatsTable stats={s} attribute="justice" />);
    expect(heads()).toContain('From gear');
    expect(screen.queryByTestId('stats-more-cols')).toBeNull();
  });
});

describe('Inventory View menu', () => {
  it('folds the view options into View with advanced details off, inline with it on', async () => {
    act(() => {
      useApp.getState().addFragments(generateFragments(useApp.getState().gd, { count: 5, seed: 3 }));
      useApp.getState().updateSettings({ showAdvancedDetails: false });
    });
    const { unmount } = render(<InventoryPage />);
    expect(screen.queryByTestId('inv-potential-for')).toBeNull();
    expect(screen.getByTestId('inv-view')).toHaveTextContent('View');
    await userEvent.click(screen.getByTestId('inv-view'));
    await pickSearch(screen.getByTestId('inv-potential-for'), '__all__');
    expect(screen.getByTestId('inv-view')).toHaveTextContent('View (changed)');
    unmount();
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: true }));
    render(<InventoryPage />);
    expect(screen.getByTestId('inv-potential-for')).toBeTruthy();
    expect(screen.queryByTestId('inv-view')).toBeNull();
  });
});

describe('Build-type label', () => {
  it('names the source once', () => {
    expect(withSource('Alternative: Sproot - DoT focused', 'Sproot')).toBe('Alternative: Sproot - DoT focused');
    expect(withSource('Recommended: Main DPS', 'Prydwen')).toBe('Recommended: Main DPS - Prydwen');
    expect(withSource('My build', undefined)).toBe('My build');
  });
});
