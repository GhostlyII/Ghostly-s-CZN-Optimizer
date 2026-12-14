// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyFilter } from '@/domain/inventory/filter';
import {
  clearChip,
  COLUMNS,
  COLUMNS_KEY,
  COLUMNS_KNOWN_KEY,
  gridMinWidth,
  filterChips,
  gridTemplate,
  groupRows,
  readColumns,
  readViewState,
  UPGRADE_MIN_POTENTIAL,
  VIEW_STATE_KEY,
  wornIndex,
  worthUpgrading,
  writeColumns,
} from '@/domain/inventory/pageInsights';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { InventoryPage } from '@/ui/pages/InventoryPage';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const gd = bundledGameData();
const pieces = generateFragments(gd, { count: 40, seed: 11, levels: 'max' });

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Inventory page helpers (IN1, IN4, IN8, IN9, IN11)', () => {
  it('groups by set with a header and count per set, and keeps every piece once (IN1)', () => {
    const rows = groupRows(gd, pieces, 'set', () => ({ characterId: null }) as never);
    const heads = rows.filter((r) => r.kind === 'header');
    const items = rows.filter((r) => r.kind === 'item');
    expect(items).toHaveLength(pieces.length);
    expect(heads.reduce((n, h) => n + (h.kind === 'header' ? h.count : 0), 0)).toBe(pieces.length);
    expect(new Set(heads.map((h) => h.key)).size).toBe(heads.length);
    expect(groupRows(gd, pieces, 'none', () => ({}) as never)).toHaveLength(pieces.length);
  });

  it('puts "No fit" last when grouping by best character (IN11)', () => {
    const rows = groupRows(gd, pieces.slice(0, 4), 'character', (f) => ({ characterId: f === pieces[0] ? null : 'olga' }) as never);
    const heads = rows.filter((r) => r.kind === 'header');
    expect(heads[heads.length - 1]).toMatchObject({ label: 'No fit', count: 1 });
  });

  it('remembers the columns, never drops to zero, and ignores a broken saved view (IN8, IN11)', () => {
    writeColumns(['slot', 'set']);
    expect(readColumns()).toEqual(expect.arrayContaining(['slot', 'set']));
    expect(gridTemplate(readColumns()).split(' ').length).toBeGreaterThanOrEqual(2);
    localStorage.setItem(COLUMNS_KEY, 'not json');
    expect(readColumns().length).toBeGreaterThan(0);
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ groupBy: 'bogus', tint: 'grade', sortDir: 'asc', filter: { slots: 'x' } }));
    const v = readViewState();
    expect(v).toMatchObject({ groupBy: 'none', tint: 'grade', sortDir: 'asc' });
    expect(v.filter.slots).toEqual([]);
    expect(COLUMNS.length).toBeGreaterThan(5);
  });

  it('lists the active filter as chips and clears one at a time (IN4)', () => {
    const f = { ...emptyFilter(), text: 'crit', minLevel: 3, lock: 'locked' as const };
    const chips = filterChips(gd, f, { dupesOnly: true });
    expect(chips.map((c) => c.key)).toEqual(['text', 'level', 'lock', 'dupesOnly']);
    const cleared = clearChip(f, 'level');
    expect(cleared.minLevel).toBeNull();
    expect(cleared.text).toBe('crit');
  });

  it('flags only unfinished Legendary pieces with enough potential for upgrading (IN9)', () => {
    const leg = pieces.find((p) => p.rarity === 'legendary')!;
    expect(worthUpgrading(gd, { ...leg, level: 2 }, UPGRADE_MIN_POTENTIAL)).toBe(true);
    expect(worthUpgrading(gd, { ...leg, level: 2 }, UPGRADE_MIN_POTENTIAL - 1)).toBe(false);
    expect(worthUpgrading(gd, { ...leg, level: gd.rarityById.legendary.maxLevel }, 99)).toBe(false);
  });

  it('indexes worn pieces by character and slot (IN6, IN7)', () => {
    const worn = { ...pieces[0], equippedBy: 'olga' };
    const idx = wornIndex([worn, { ...pieces[1], equippedBy: null }]);
    expect(idx.get('olga')?.[worn.slot]?.id).toBe(worn.id);
    expect(idx.size).toBe(1);
  });
});

describe('Inventory page (IN4, IN11)', () => {
  beforeEach(() => {
    const account = emptyAccount();
    account.inventory = pieces;
    account.settings.inventoryView = 'table';
    act(() => useApp.setState({ gd, account }));
  });

  it('shows the shown count and remembers the grouping on this PC', () => {
    render(<InventoryPage />);
    expect(screen.getByTestId('inv-shown')).toHaveTextContent(`${pieces.length} shown`);
    fireEvent.change(screen.getByTestId('inv-group'), { target: { value: 'set' } });
    expect(JSON.parse(localStorage.getItem(VIEW_STATE_KEY)!).groupBy).toBe('set');
    cleanup();
    render(<InventoryPage />);
    expect(screen.getByTestId('inv-group')).toHaveValue('set');
  });
});

describe('Column layouts and new columns (5.0.138)', () => {
  it('a layout saved before the CV column existed shows CV; a column the player hid after it existed stays hidden', () => {
    const pre = COLUMNS.map((c) => c.id).filter((id) => id !== 'cv');
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(pre.filter((id) => id !== 'rarity')));
    // no known list saved (pre-138): CV is new, Rarity was hidden by the player
    const old = readColumns();
    expect(old).toContain('cv');
    expect(old).not.toContain('rarity');
    // saved now: the known list is stored, so hiding CV sticks
    writeColumns(COLUMNS.map((c) => c.id).filter((id) => id !== 'cv'));
    expect(readColumns()).not.toContain('cv');
    expect(readColumns()).toContain('rarity');
    // a column that is not in the saved known list (added later) shows again
    localStorage.setItem(COLUMNS_KNOWN_KEY, JSON.stringify(pre));
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(['slot', 'set']));
    expect(readColumns()).toEqual(['slot', 'set', 'cv']);
  });

  it('the table minimum width is the sum of the chosen columns, so nothing is cut', () => {
    const all = COLUMNS.map((c) => c.id);
    expect(gridMinWidth(all)).toBeGreaterThan(gridMinWidth(all.filter((id) => id !== 'cv')));
    expect(gridMinWidth(all)).toBeGreaterThan(1300);
  });
});
