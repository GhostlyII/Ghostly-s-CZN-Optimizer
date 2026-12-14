// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import type { Fragment } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { LoadErrorScreen } from '@/ui/App';
import { InventoryPage } from '@/ui/pages/InventoryPage';
import { LoadoutCard } from '@/ui/pages/LoadoutsPage';
import { resetAllBuilds } from '@/ui/resetBuilds';
import { backupHoldsText } from '@/ui/laneBBackupPreview';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const gd = bundledGameData();
const initial = useApp.getState();
const mk = (): Fragment[] => generateFragments(gd, { count: 6, seed: 21, levels: 'max' }).map((f, i) => ({ ...f, id: `u${i}`, equippedBy: null, reservedFor: null }));

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  localStorage.clear();
  useUi.setState({ toasts: [] });
});

describe('Q37: failed-load screen previews what a backup holds', () => {
  it('formats counts from a backup file and refuses text that is not an account', () => {
    const acc = { ...emptyAccount(), inventory: mk() };
    expect(backupHoldsText(JSON.stringify(acc))).toMatch(/^Holds 6 fragments, 0 characters with settings, 0 saved builds, 0 partners/);
    expect(backupHoldsText('not json')).toBeNull();
  });

  it('shows the preview line after "What is in it?" without restoring anything', async () => {
    delete (window as { czno?: unknown }).czno;
    const adapter = new MemoryStorageAdapter('{"schemaVersion":1,"inventory":42}');
    await useApp.getState().init(adapter);
    await adapter.createBackup('manual', 'test copy', JSON.stringify({ ...emptyAccount(), inventory: mk() }));
    render(<LoadErrorScreen />);
    await screen.findByText('Your saved data could not be opened');
    const btn = await screen.findByTestId('load-error-backup-preview');
    await userEvent.click(btn);
    expect(await screen.findByTestId('load-error-backup-holds')).toHaveTextContent('Holds 6 fragments');
    expect(useApp.getState().status).toBe('load-error');
  });
});

describe('Q5: the Reset all builds toast has an Undo button', () => {
  it('toasts with an Undo action that restores the reset', async () => {
    useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    await useApp.getState().init(new MemoryStorageAdapter());
    const s = useApp.getState();
    s.addFragments(mk());
    const f = useApp.getState().account.inventory[0];
    s.equip('renoa', f.id);
    s.saveLoadout('renoa', 'Keep me', { [f.slot]: f.id }, 'manual');
    const realConfirm = useUi.getState().confirm;
    useUi.setState({ confirm: async () => true });
    await resetAllBuilds();
    const toast = useUi.getState().toasts.find((t) => /Builds reset/.test(t.text));
    expect(toast?.action?.label).toBe('Undo');
    expect(useApp.getState().account.loadouts).toHaveLength(0);
    act(() => toast!.action!.run());
    expect(useApp.getState().account.loadouts.map((l) => l.name)).toEqual(['Keep me']);
    expect(useApp.getState().account.inventory.find((x) => x.id === f.id)?.equippedBy).toBe('renoa');
    useUi.setState({ confirm: realConfirm });
  });
});

describe('Inventory: Q23 grouping, Q25 unused view, Q26 saved builds of a piece, Q27 upgrade gain', () => {
  beforeEach(() => {
    // The row list is virtualised: give every element a size so jsdom renders rows.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, bottom: 800, right: 1200, width: 1200, height: 800, x: 0, y: 0, toJSON: () => ({}) });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 800 });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 1200 });
    const account = emptyAccount();
    const inv = mk();
    inv[0].equippedBy = 'renoa';
    inv[1].reservedFor = 'olga';
    account.inventory = inv;
    account.loadouts = [{ id: 'l1', characterId: 'renoa', name: 'Boss run', slots: { [inv[2].slot]: inv[2].id }, origin: 'manual', notes: '', createdAt: 'x', updatedAt: 'x' }];
    account.settings.inventoryView = 'table';
    act(() => useApp.setState({ gd, account }));
  });

  it('Q23: groups the table by reserved character', () => {
    render(<InventoryPage />);
    fireEvent.change(screen.getByTestId('inv-group'), { target: { value: 'reserved' } });
    const heads = screen.getAllByTestId('inv-group-head').map((h) => h.textContent);
    expect(heads.some((t) => t?.includes(gd.characterById.olga.name))).toBe(true);
    expect(heads[heads.length - 1]).toContain('Not reserved');
  });

  it('Q25: "Unused pieces" leaves out worn, saved-build and reserved pieces', async () => {
    render(<InventoryPage />);
    expect(screen.getByTestId('inv-shown')).toHaveTextContent('6 shown');
    await userEvent.click(screen.getByRole('button', { name: /^More/ }));
    await userEvent.click(screen.getByLabelText(/Unused pieces \(3\)/));
    expect(screen.getByTestId('inv-shown')).toHaveTextContent('3 shown');
    expect(screen.getByTestId('inv-chip-unused')).toBeInTheDocument();
  });

  it('Q26: selecting one piece lists the saved builds that use it, with a link to the character', async () => {
    render(<InventoryPage />);
    const rows = screen.getAllByTestId('inv-row');
    // Rows are in "recently changed" order, so tick each row's box in turn until the piece in the saved build shows its link.
    for (const row of rows) {
      const box = within(row).getAllByRole('checkbox')[0];
      fireEvent.click(box);
      if (screen.queryByTestId('piece-build-link')) break;
      fireEvent.click(box);
    }
    const link = await screen.findByTestId('piece-build-link');
    expect(link).toHaveTextContent('Boss run');
    fireEvent.click(link);
    expect(useUi.getState().page).toBe('character');
    expect(useUi.getState().characterId).toBe('renoa');
  });

  it('Q27: the sort menu offers upgrade gain and the table still lists every piece', () => {
    render(<InventoryPage />);
    fireEvent.change(screen.getByTestId('inv-sort'), { target: { value: 'upgradeGain' } });
    expect(screen.getByTestId('inv-shown')).toHaveTextContent('6 shown');
    expect(screen.getAllByTestId('inv-row')).toHaveLength(6);
  });
});

describe('Q28: quick switch between saved builds', () => {
  it('the first card of a character with two builds offers a switch that opens the Equip dialog', async () => {
    const account = emptyAccount();
    const inv = mk();
    account.inventory = inv;
    account.loadouts = ['A build', 'B build'].map((name, i) => ({ id: `q${i}`, characterId: 'renoa', name, slots: { [inv[i].slot]: inv[i].id }, origin: 'manual' as const, notes: '', createdAt: 'x', updatedAt: 'x' }));
    act(() => useApp.setState({ gd, account }));
    render(
      <>
        {account.loadouts.map((l) => (
          <LoadoutCard key={l.id} loadout={l} />
        ))}
      </>,
    );
    const selects = screen.getAllByTestId('quick-switch-select');
    expect(selects).toHaveLength(1);
    await pickSearch(selects[0], 'q1');
    expect(await screen.findByText('Switch to "B build"?')).toBeInTheDocument();
  });
});
