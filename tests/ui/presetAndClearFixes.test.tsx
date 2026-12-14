// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { CharactersPage } from '@/ui/pages/CharactersPage';
import { InventoryPage } from '@/ui/pages/InventoryPage';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const gd = bundledGameData();
const rowIds = () => [...document.querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => r.dataset.rowId!);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Characters presets: the limit and the search text', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('czno.charactersView', 'list');
    act(() => useUi.setState({ page: 'characters', characterId: null, pickFor: null }));
    act(() => useApp.setState({ gd, account: emptyAccount() }));
  });

  it('a 13th preset is refused with a message and nothing is dropped; replacing a name still works', async () => {
    const user = userEvent.setup();
    const old = Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, attrs: [], classes: [], rarity: 5, ownedOnly: false, favOnly: false }));
    localStorage.setItem('czno.charFilterPresets', JSON.stringify(old));
    render(<CharactersPage />);
    await user.click(screen.getAllByRole('button', { name: /5★/ })[0]);
    await user.type(screen.getByTestId('char-preset-name'), 'Thirteen');
    await user.click(screen.getByTestId('char-preset-save'));
    expect(screen.getByTestId('char-preset-msg')).toHaveTextContent('12 saved presets, the most allowed. Delete one first.');
    const stored = JSON.parse(localStorage.getItem('czno.charFilterPresets')!);
    expect(stored).toHaveLength(12);
    expect(stored[0].name).toBe('P0');
    // Same name as an existing one replaces it instead of being refused.
    await user.clear(screen.getByTestId('char-preset-name'));
    await user.type(screen.getByTestId('char-preset-name'), 'P3');
    await user.click(screen.getByTestId('char-preset-save'));
    expect(JSON.parse(localStorage.getItem('czno.charFilterPresets')!)).toHaveLength(12);
  });

  it('a preset saved with only a search restores that search; an old preset without one still applies', async () => {
    const user = userEvent.setup();
    localStorage.setItem('czno.charFilterPresets', JSON.stringify([{ name: 'Old', attrs: [], classes: [], rarity: 0, ownedOnly: false, favOnly: false }]));
    render(<CharactersPage />);
    const target = gd.characters[0];
    await user.type(screen.getByTestId('char-search'), target.name);
    const matches = rowIds().length;
    expect(matches).toBeLessThan(gd.characters.length);
    await user.type(screen.getByTestId('char-preset-name'), 'Just search');
    await user.click(screen.getByTestId('char-preset-save'));
    await user.click(screen.getByTestId('clear-char-filters'));
    expect(rowIds()).toHaveLength(gd.characters.length);
    await user.click(screen.getByRole('button', { name: 'Just search' }));
    expect(screen.getByTestId('char-search')).toHaveValue(target.name);
    expect(rowIds()).toHaveLength(matches);
    await user.click(screen.getByRole('button', { name: 'Old' }));
    expect(screen.getByTestId('char-search')).toHaveValue('');
    expect(rowIds()).toHaveLength(gd.characters.length);
  });
});

describe('Inventory presets and clearing', () => {
  const pieces = generateFragments(gd, { count: 20, seed: 5, levels: 'max' });
  beforeEach(() => {
    localStorage.clear();
    const account = emptyAccount();
    account.inventory = pieces;
    account.settings.inventoryView = 'table';
    act(() => useApp.setState({ gd, account }));
  });

  it('a saved preset keeps Values to check and Unused pieces, and recalling it turns them back on', async () => {
    const user = userEvent.setup();
    render(<InventoryPage />);
    await user.click(screen.getByRole('button', { name: /^More/ }));
    await user.click(screen.getByLabelText('Values to check'));
    await user.click(screen.getByLabelText(/Unused pieces/));
    expect(screen.getByTestId('inv-chip-unused')).toBeInTheDocument();
    await user.click(screen.getByTestId('inv-save-preset'));
    await user.click(screen.getByRole('button', { name: /^Save$/ }));
    const saved = useApp.getState().account.settings.filterPresets[0];
    expect(saved).toMatchObject({ warningsOnly: true, unusedOnly: true });
    expect(saved.dupesOnly).toBeUndefined();
    await user.click(screen.getByTestId('inv-clear-filters'));
    expect(screen.queryByTestId('inv-chip-unused')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Presets/ }));
    await user.click(screen.getByRole('button', { name: saved.name }));
    expect(screen.getByTestId('inv-chip-unused')).toBeInTheDocument();
    expect(screen.getAllByTestId('inv-chip').some((c) => c.textContent?.includes('Values to check'))).toBe(true);
  });

  it('an old saved preset (no switches) still loads', () => {
    const account = useApp.getState().account;
    expect(() => useApp.setState({ account: { ...account, settings: { ...account.settings, filterPresets: [{ id: 'a', name: 'Old', filter: { ...account.settings.filterPresets, text: 'x' } as never }] } } })).not.toThrow();
  });

  it('with no results the empty box clears everything (including Values to check) and the count and button show once', async () => {
    const user = userEvent.setup();
    render(<InventoryPage />);
    await user.type(screen.getByTestId('inv-search'), 'zzzzqqqq');
    await user.click(screen.getByRole('button', { name: /^More/ }));
    await user.click(screen.getByLabelText('Values to check'));
    expect(screen.getByText('Nothing matches these filters')).toBeInTheDocument();
    expect(screen.getAllByText(/0 shown/)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Clear filters/ })).toHaveLength(1);
    await user.click(screen.getByTestId('inv-empty-clear'));
    expect(screen.getByTestId('inv-search')).toHaveValue('');
    expect(screen.queryAllByTestId('inv-chip')).toHaveLength(0);
    expect(screen.getByTestId('inv-shown')).toHaveTextContent(`${pieces.length} shown`);
  });

  it('Roll quality is clamped to 100 when a bigger number is typed', async () => {
    const user = userEvent.setup();
    render(<InventoryPage />);
    await user.click(screen.getByRole('button', { name: /^Roll quality/ }));
    const box = screen.getByTestId('filter-min-rq');
    fireEvent.change(box, { target: { value: '999' } });
    expect(box).toHaveValue(100);
    fireEvent.change(box, { target: { value: '-5' } });
    expect(box).toHaveValue(0);
  });
});

