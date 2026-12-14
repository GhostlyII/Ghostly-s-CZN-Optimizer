// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { AccountSyncPanel } from '@/ui/components/AccountSync';
import { ImportPage } from '@/ui/pages/ImportPage';
import { backupNudge, daysSince, fmtBytes, importChange, importRegion, importSource } from '@/ui/phase4/importMeta';

afterEach(() => { cleanup(); delete window.czno; });

describe('IE helpers', () => {
  it('works out source, region, change and the backup nudge (IE3, IE9, IE11)', () => {
    expect(importSource({ fileName: 'Game sync (global)', format: 'hub-czn' })).toBe('sync');
    expect(importSource({ fileName: 'Game Reader', format: 'screen-scan' })).toBe('reader');
    expect(importSource({ fileName: 'a.json', format: 'csv' })).toBe('file');
    expect(importRegion({ fileName: 'Game sync (asia)' })).toBe('asia');
    expect(importRegion({ fileName: 'a.json' })).toBeNull();
    expect(importChange({ added: 31, updated: 2 })).toBe('+31 ~2');
    expect(importChange({ added: 0, updated: 0 })).toBe('0');
    const now = new Date('2026-11-23T00:00:00Z').getTime();
    expect(daysSince('2026-11-15T00:00:00Z', now)).toBe(8);
    expect(backupNudge('2026-11-15T00:00:00Z', now)).toMatch(/8 days old/);
    expect(backupNudge('2026-11-22T00:00:00Z', now)).toBeNull();
    expect(backupNudge(null, now)).toMatch(/No full backup/);
    expect(fmtBytes(2048)).toBe('2.0 KB');
  });
});

describe('Import / Export page improvements', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
  });

  it('IE4/IE9: shows the file size, last backup time, a copy button and the seven-day nudge', async () => {
    const writeText = vi.fn(async (_t: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ImportPage />);
    expect(screen.getByTestId('export-size-backup').textContent).toMatch(/KB|B$/);
    expect(screen.getByTestId('backup-nudge')).toHaveTextContent(/No full backup/);
    await userEvent.click(screen.getByTestId('export-copy-backup'));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(JSON.parse(writeText.mock.calls[0][0])).toBeTruthy();
    act(() => useApp.getState().updateSettings({ lastManualBackupAt: new Date().toISOString() }));
    await waitFor(() => expect(screen.queryByTestId('backup-nudge')).toBeNull());
    act(() => useApp.getState().updateSettings({ lastManualBackupAt: new Date(Date.now() - 9 * 86_400_000).toISOString() }));
    await waitFor(() => expect(screen.getByTestId('backup-nudge')).toHaveTextContent(/9 days old/));
  });

  it('IE6: the screenshot form is collapsed under Advanced', () => {
    render(<ImportPage />);
    const d = screen.getByTestId('ocr-advanced') as HTMLDetailsElement;
    expect(d.open).toBe(false);
    expect(d).toHaveTextContent('Advanced');
  });

  it('IE7/IE8: a dropped file opens the preview with counts, and Undo import restores the safety copy', async () => {
    render(<ImportPage />);
    expect(screen.getByTestId('import-dropzone')).toHaveTextContent('.json');
    const text = JSON.stringify([{ slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] }]);
    const file = new File([text], 'dropped.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await act(async () => fireEvent.drop(screen.getByTestId('import-dropzone'), { dataTransfer: { files: [file] } }));
    const preview = await screen.findByTestId('import-preview');
    expect(within(preview).getByTestId('import-counts')).toHaveTextContent('1 new');
    await userEvent.click(within(preview).getByTestId('import-apply'));
    await waitFor(() => expect(useApp.getState().account.inventory).toHaveLength(1));
    const undo = await screen.findByTestId('import-undo');
    await userEvent.click(undo);
    await waitFor(() => expect(useUi.getState().confirmReq).toBeTruthy());
    await act(async () => useUi.getState().confirmReq!.resolve(true));
    await waitFor(() => expect(useApp.getState().account.inventory).toHaveLength(0));
  });

  it('C3: the history card is height-capped, its table scrolls inside and every entry stays reachable', () => {
    const rec = (n: number) => ({ id: `h${n}`, at: new Date(Date.now() - n * 86_400_000).toISOString(), fileName: `f${n}.csv`, format: 'csv', added: 1, updated: 0, skipped: 0, errors: 0 });
    act(() => useApp.setState((s) => ({ account: { ...s.account, importHistory: Array.from({ length: 40 }, (_, i) => rec(i)) } })));
    render(<ImportPage />);
    const card = screen.getByTestId('import-history-card');
    expect(card.className).toContain('import-history-card');
    expect(within(card).getByTestId('import-history-wrap').className).toContain('import-history-scroll');
    expect(within(card).getAllByTestId('history-row')).toHaveLength(40);
    expect(card.parentElement!.className).toContain('import-lower-row');
  });

  it('IE3/IE11/IE12: history rows have a change column, a source filter and a relative date with the exact date on hover', () => {
    const rec = (id: string, fileName: string, format: string, added: number) => ({ id, at: new Date(Date.now() - 2 * 86_400_000).toISOString(), fileName, format, added, updated: 0, skipped: 0, errors: 0 });
    act(() => useApp.setState((s) => ({ account: { ...s.account, importHistory: [rec('a', 'Game sync (global)', 'hub-czn', 31), rec('b', 'x.csv', 'csv', 3)] } })));
    render(<ImportPage />);
    expect(screen.getAllByTestId('history-row')).toHaveLength(2);
    expect(screen.getAllByTestId('history-change')[0]).toHaveTextContent('+31');
    const cell = screen.getAllByTestId('history-row')[0].querySelector('td')!;
    expect(cell).toHaveTextContent('2 days ago');
    expect(cell.getAttribute('title')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('history-filter')).getByText('Sync from game'));
    expect(screen.getAllByTestId('history-row')).toHaveLength(1);
    expect(screen.getByTestId('history-row')).toHaveTextContent('global');
  });
});

describe('Sync from game stepper (IE1, IE2, IE5)', () => {
  const setup = (status: Record<string, unknown>) => {
    const request = vi.fn(async (action: string) => (action === 'status' ? status : { ok: true }));
    window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
    return request;
  };
  // No server chosen yet (5.0.135): every test starts without a saved region.
  beforeEach(() => {
    useApp.setState((s) => ({ account: { ...s.account, settings: { ...s.account.settings, syncRegion: undefined, accountSyncIdentity: undefined } } }));
  });

  it('offers Install first, then marks steps done as the state moves on', async () => {
    setup({ engine: false, trusted: false, thumbprint: '', running: false, routingPresent: false });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Install sync component'));
    expect(screen.getByTestId('sync-step-1')).toHaveAttribute('data-done', 'no');
    cleanup();
    setup({ engine: true, trusted: false, consented: true, thumbprint: '', running: false, routingPresent: false });
    useApp.setState({ appInfo: { elevated: true } as never });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    // The server must be chosen first (5.0.135, the owner): no default region.
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Choose your server first'));
    expect(screen.getByTestId('sync-next')).toBeDisabled();
    await userEvent.selectOptions(screen.getByTestId('sync-region'), 'asia');
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Start sync'));
    expect(useApp.getState().account.settings.syncRegion).toBe('asia');
    expect(screen.getByTestId('sync-step-1')).toHaveAttribute('data-done', 'yes');
    expect(screen.getByTestId('sync-step-2')).toHaveAttribute('data-done', 'yes');
    expect(screen.getByTestId('sync-step-3')).toHaveAttribute('data-done', 'no');
    useApp.setState({ appInfo: null });
  });

  it('offers Restart as administrator when not elevated, inline in the notice', async () => {
    setup({ engine: true, trusted: false, consented: true, thumbprint: '', running: false, routingPresent: false });
    useApp.setState({ appInfo: { elevated: false } as never });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    // Restart as administrator also waits for the server choice (5.0.135): the admin copy opens with it saved.
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Choose your server first'));
    expect(within(screen.getByTestId('sync-admin-hint')).getByTestId('sync-admin-inline')).toBeDisabled();
    expect(screen.getByTestId('sync-restart-admin')).toBeDisabled();
    await userEvent.selectOptions(screen.getByTestId('sync-region'), 'global');
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Restart as administrator'));
    expect(within(screen.getByTestId('sync-admin-hint')).getByTestId('sync-admin-inline')).toBeEnabled();
    useApp.setState({ appInfo: null });
  });

  it('repairs routing left by an interrupted sync without a server choice (review 5.0.135)', async () => {
    setup({ engine: true, trusted: false, consented: true, thumbprint: '', running: false, routingPresent: true });
    useApp.setState({ appInfo: { elevated: false } as never });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Restart as administrator'));
    expect(screen.getByTestId('sync-next')).toBeEnabled();
    expect(screen.getByTestId('sync-restart-admin')).toBeEnabled();
    cleanup();
    useApp.setState({ appInfo: { elevated: true } as never });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Stop / repair routing first'));
    // Start sync itself still waits for the server.
    expect(screen.getByTestId('sync-start')).toBeDisabled();
    useApp.setState({ appInfo: null });
  });

  it('saves the server before the administrator restart, and does not restart when that save fails (5.0.135)', async () => {
    setup({ engine: true, trusted: false, consented: true, thumbprint: '', running: false, routingPresent: false });
    const restartAsAdmin = vi.fn(async () => ({ ok: true as const, result: undefined }));
    window.czno = { ...window.czno!, scan: { restartAsAdmin } } as unknown as NonNullable<Window['czno']>;
    const flush = vi.fn(async () => {});
    const realFlush = useApp.getState().flush;
    useApp.setState({ appInfo: { elevated: false } as never, flush });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await userEvent.selectOptions(await screen.findByTestId('sync-region'), 'asia');
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Restart as administrator'));
    await userEvent.click(screen.getByTestId('sync-next'));
    await waitFor(() => expect(restartAsAdmin).toHaveBeenCalledTimes(1));
    expect(flush).toHaveBeenCalled();
    expect(useApp.getState().account.settings.syncRegion).toBe('asia');
    useApp.setState({ save: { state: 'error', at: null, error: 'disk full' } });
    await userEvent.click(screen.getByTestId('sync-next'));
    await waitFor(() => expect(useUi.getState().toasts.some((t) => /could not be saved/.test(t.text))).toBe(true));
    expect(restartAsAdmin).toHaveBeenCalledTimes(1);
    useApp.setState({ appInfo: null, flush: realFlush, save: { state: 'idle', at: null, error: null } });
  });

  it('starts on the linked account region and sends the chosen region to Start sync (5.0.135)', async () => {
    const request = setup({ engine: true, trusted: true, thumbprint: '', running: false, routingPresent: false });
    useApp.setState((s) => ({ appInfo: { elevated: true } as never, account: { ...s.account, settings: { ...s.account.settings, accountSyncIdentity: { account: 'A1', region: 'asia' } } } }));
    useApp.getState().updateSettings({ helperConsents: { ...useApp.getState().account.settings.helperConsents, sync: new Date().toISOString() } } as never);
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('sync-next')).toHaveTextContent('Start sync'));
    expect((screen.getByTestId('sync-region') as HTMLSelectElement).value).toBe('asia');
    await userEvent.click(screen.getByTestId('sync-next'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('start', { region: 'asia' }));
    useApp.setState({ appInfo: null });
  });

  it('keeps the single steps under a collapsed Advanced section', async () => {
    setup({ engine: true, trusted: true, thumbprint: '', running: false, routingPresent: false });
    render(<AccountSyncPanel onSnapshot={vi.fn()} />);
    await screen.findByTestId('sync-next');
    const adv = screen.getByTestId('sync-advanced') as HTMLDetailsElement;
    expect(adv.open).toBe(false);
    // the owner 2026-12-01: the label is just "Advanced" ("the single steps" made no sense to a user).
    expect(adv.querySelector('summary')!.textContent).toBe('Advanced');
    expect(within(adv).getByTestId('sync-start')).toBeTruthy();
  });
});
