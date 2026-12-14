// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { applyImport, planImport } from '@/domain/io/importer';
import { describePieceChange, lastSyncChanges, rememberSyncChanges, summarizeSyncChanges } from '@/domain/io/syncSummary';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { lastSyncAt, SyncReminder, syncReminderText } from '@/ui/components/SyncReminder';
import { ImportPage } from '@/ui/pages/ImportPage';

const gd = bundledGameData();
const label = (s: string) => (gd.statById as unknown as Record<string, { label: string } | undefined>)[s]?.label ?? s;

/** A hub-czn style snapshot (same made-up shape as tests/domain/hubczn.test.ts): piece 900001 at the given level, optionally a second new piece. */
function snapshot(level: number, withSecond: boolean) {
  const pieces: unknown[] = [
    {
      id: 900001,
      res_id: 3314009,
      level,
      lock: true,
      char_res_id: 1041,
      stat_list: [
        { stat: 'S_ATK_INC_ADD_OUT', slot: 0, type: 0, value: 22 },
        { stat: 'S_CRI_INC_ADD', slot: 1, type: 1, value: 2.0 },
        { stat: 'S_CRI_DMG_RATE_INC_ADD', slot: 2, type: 1, value: 4.0 },
        { stat: 'S_ATK_INC_RATE_OUT', slot: 3, type: 1, value: 1.3 },
        // A Legendary starts with 3 sub-stats and gets its 4th at +1 (Stove page; the owner 2026-12-03).
        ...(level > 0 ? [{ stat: 'S_HP_INC_ADD_OUT', slot: 4, type: 2, value: 12 }] : []),
      ],
    },
  ];
  if (withSecond) pieces.push({ id: 900002, res_id: 3344006, level: 0, lock: false, char_res_id: 0, stat_list: [{ stat: 'S_CRI_INC_ADD', slot: 0, type: 0, value: 4.5 }, { stat: 'S_ATK_INC_ADD_OUT', slot: 1, type: 1, value: 5 }] });
  return { capture_time: '2026-11-27T12:00:00', inventory: { res: 'ok', piece_items: pieces }, characters: { res: 'ok', user: { nickname: 'x' }, characters: [] } };
}
const planOf = (account: ReturnType<typeof emptyAccount>, snap: unknown) => {
  const r = planImport(gd, account, JSON.stringify(snap), 'Game sync (global)');
  if (!r.ok) throw new Error(r.error);
  return r.plan;
};
const merge = { mode: 'merge', identical: 'skip', importEquipment: true } as const;

beforeEach(() => rememberSyncChanges(null));
afterEach(() => {
  cleanup();
  rememberSyncChanges(null);
});

describe('Lane C Q35: what a sync changed (memory only) and the 14-day reminder', () => {
  it('lists the new and the upgraded pieces, before applying', () => {
    const first = applyImport(emptyAccount(), planOf(emptyAccount(), snapshot(0, false)), merge).account;
    const plan = planOf(first, snapshot(5, true));
    const c = summarizeSyncChanges(plan, first.inventory, label, '2026-11-27T00:00:00.000Z');
    expect(c.added).toHaveLength(1);
    expect(c.upgraded).toHaveLength(1);
    expect(c.upgraded[0].before.level).toBe(0);
    expect(c.upgraded[0].changes).toContain('level 0 to 5');
  });

  it('describes sub-stat and lock changes in plain words', () => {
    const base = applyImport(emptyAccount(), planOf(emptyAccount(), snapshot(0, false)), merge).account.inventory[0];
    const after = { ...base, level: 3, locked: !base.locked, substats: [...base.substats.slice(1), { stat: 'defFlat' as const, value: 3 }] };
    const ch = describePieceChange(base, after, label);
    expect(ch).toEqual(expect.arrayContaining(['level 0 to 3', expect.stringMatching(/^new sub-stat /), expect.stringMatching(/ removed$/)]));
  });

  it('is shown after a sync import, kept in memory only (nothing is added to the saved account)', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
    const drop = async (snap: unknown, name: string) => {
      const text = JSON.stringify(snap);
      const file = new File([text], name, { type: 'application/json' });
      Object.defineProperty(file, 'text', { value: async () => text });
      await act(async () => fireEvent.drop(screen.getByTestId('import-dropzone'), { dataTransfer: { files: [file] } }));
      const preview = await screen.findByTestId('import-preview');
      await userEvent.click(within(preview).getByTestId('import-apply'));
      await waitFor(() => expect(screen.queryByTestId('import-preview')).toBeNull());
    };
    render(<ImportPage />);
    expect(screen.queryByTestId('sync-changes')).toBeNull();
    await drop(snapshot(0, false), 'memory_fragments_1.json');
    expect(screen.getByTestId('sync-changes-summary')).toHaveTextContent('1 new piece, 0 upgraded pieces');
    await drop(snapshot(5, true), 'memory_fragments_2.json');
    const box = screen.getByTestId('sync-changes');
    expect(box).toHaveTextContent('1 new piece, 1 upgraded piece');
    expect(within(box).getByTestId('sync-change-upgraded')).toHaveTextContent('level 0 to 5');
    expect(lastSyncChanges()?.added).toHaveLength(1);
    // Not saved: the account document holds no copy of the list.
    expect(Object.keys(useApp.getState().account)).not.toContain('syncChanges');
    expect(JSON.stringify(useApp.getState().account)).not.toContain('"upgraded"');
    // It survives leaving and re-opening the page within the session, and can be hidden.
    cleanup();
    render(<ImportPage />);
    expect(screen.getByTestId('sync-changes')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('sync-changes-hide'));
    expect(screen.queryByTestId('sync-changes')).toBeNull();
    expect(lastSyncChanges()).toBeNull();
  });

  const rec = (fileName: string, daysAgo: number, now: number) => ({ id: fileName + daysAgo, at: new Date(now - daysAgo * 86_400_000).toISOString(), fileName, format: 'hub-czn', added: 1, updated: 0, skipped: 0, errors: 0 });
  it('reminds when the last Sync from game is more than 14 days old, never for a recent or absent sync, with no setting', () => {
    const now = new Date('2026-11-27T12:00:00Z').getTime();
    expect(syncReminderText([], now)).toBeNull();
    expect(syncReminderText([rec('Game sync (global)', 13, now)], now)).toBeNull();
    expect(syncReminderText([rec('Game sync (global)', 14, now)], now)).toBeNull();
    expect(syncReminderText([rec('Game sync (global)', 15, now)], now)).toMatch(/15 days ago/);
    // An old file import does not count as a sync; the newest sync decides.
    expect(syncReminderText([rec('a.json', 40, now)], now)).toBeNull();
    expect(syncReminderText([rec('Game sync (global)', 30, now), rec('Game sync (global)', 2, now)], now)).toBeNull();
    expect(lastSyncAt([rec('Game sync (asia)', 3, now), rec('Game sync (asia)', 9, now)])).toBe(new Date(now - 3 * 86_400_000).toISOString());
  });

  it('the shared SyncReminder bar shows on the Import page and as a compact bar with an open button', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    act(() => useApp.setState((s) => ({ account: { ...s.account, importHistory: [rec('Game sync (global)', 20, Date.now())] } })));
    render(<ImportPage />);
    expect(screen.getByTestId('sync-reminder')).toHaveTextContent(/20 days ago/);
    cleanup();
    render(<SyncReminder compact />);
    await userEvent.click(screen.getByTestId('sync-reminder-open'));
    expect(useUi.getState().page).toBe('import');
  });
});

describe('Lane C Q36: Export for a friend on the Import page', () => {
  it('exports a share file and the same file opens as an import preview', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const first = applyImport(emptyAccount(), planOf(emptyAccount(), snapshot(5, true)), merge).account;
    act(() => useApp.setState({ account: first }));
    const saved: { name: string; text: string }[] = [];
    window.czno = { files: { saveText: vi.fn(async (name: string, text: string) => (saved.push({ name, text }), { canceled: false })) } } as unknown as NonNullable<Window['czno']>;
    render(<ImportPage />);
    await userEvent.click(screen.getByTestId('export-more'));
    await userEvent.click(screen.getByTestId('export-share'));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toMatch(/^czno-share-/);
    const env = JSON.parse(saved[0].text);
    expect(env.kind).toBe('share');
    expect(saved[0].text).not.toMatch(/hubczn|gameUid/);
    // A friend (empty account) opens it.
    act(() => useApp.setState({ account: emptyAccount() }));
    const file = new File([saved[0].text], saved[0].name, { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => saved[0].text });
    await act(async () => fireEvent.drop(screen.getByTestId('import-dropzone'), { dataTransfer: { files: [file] } }));
    const preview = await screen.findByTestId('import-preview');
    expect(within(preview).getByTestId('import-counts')).toHaveTextContent('2 pieces');
    expect(within(preview).getByTestId('import-counts')).toHaveTextContent('2 new');
    expect(preview).toHaveTextContent(/no account data/);
    delete window.czno;
  });
});
