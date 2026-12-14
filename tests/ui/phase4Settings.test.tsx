// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { SettingsPage } from '@/ui/pages/SettingsPage';
import { accountCounts, cpuBench, critExample, filterShortcuts, restorePreviewLines, threadAdvice } from '@/ui/phase4/settingsMeta';

afterEach(() => { cleanup(); delete window.czno; });

const tab = (id: string) => userEvent.click(screen.getByTestId(`settings-tab-${id}`));

describe('Settings helpers', () => {
  it('counts an account and words the restore preview (ST4)', () => {
    const c = accountCounts(JSON.stringify({ inventory: [1, 2, 3], characters: { a: 1 }, loadouts: [], partners: [1] }));
    expect(c).toEqual({ inventory: 3, characters: 1, loadouts: 0, partners: 1 });
    expect(accountCounts('nope')).toBeNull();
    const lines = restorePreviewLines({ inventory: 10, characters: 2, loadouts: 0, partners: 1 }, c!);
    expect(lines[0]).toBe('Fragments: 10 now, 3 after the restore (-7)');
    expect(lines[3]).toBe('Partners: 1 (no change)');
  });

  it('gives worked examples, shortcut search and thread advice (ST3, ST5, ST6)', () => {
    expect(critExample(150).multiplier).toContain('×1.50');
    expect(critExample(150).bonus).toContain('×2.50');
    expect(filterShortcuts('zoom').length).toBe(1);
    expect(filterShortcuts('').length).toBeGreaterThan(5);
    expect(filterShortcuts('zzzz')).toHaveLength(0);
    expect(threadAdvice(8, 0)).toMatch(/Automatic/);
    expect(threadAdvice(8, 12)).toMatch(/more threads than this PC/);
    let t = 0;
    const r = cpuBench(5, () => (t += 1));
    expect(r.millionOps).toBeGreaterThan(0);
  });
});

describe('Settings page tabs', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
  });

  it('ST1: splits the page into tabs and keeps every setting reachable', async () => {
    render(<SettingsPage />);
    expect(screen.getByTestId('theme-seg')).toBeTruthy();
    expect(screen.getByTestId('threads-select')).toBeTruthy(); // one scrolling page: every section is on it
    await tab('calculation');
    expect(screen.getByText('Advanced: calculation model')).toBeTruthy();
    expect(screen.getByText('Behavior')).toBeTruthy();
    await tab('performance');
    for (const id of ['threads-select', 'goal-select', 'performance-card']) expect(screen.getByTestId(id)).toBeTruthy();
    await tab('backups');
    expect(screen.getByTestId('create-backup')).toBeTruthy();
    await tab('helpers');
    expect(screen.getByTestId('helper-consents')).toBeTruthy();
    await tab('shortcuts');
    expect(screen.getByTestId('shortcuts-card')).toBeTruthy();
    await tab('about');
    expect(screen.getByTestId('settings-changelog')).toBeTruthy();
    expect(screen.getByTestId('danger-zone')).toBeTruthy();
  });

  it('ST2: shows a live preview and a zoom slider in the desktop app', async () => {
    window.czno = { app: {}, backups: {} } as unknown as NonNullable<Window['czno']>;
    render(<SettingsPage />);
    expect(screen.getByTestId('appearance-preview')).toHaveTextContent('Theme: Dark');
    await userEvent.click(within(screen.getByTestId('theme-seg')).getByText('Eye-saver'));
    expect(screen.getByTestId('appearance-preview')).toHaveTextContent('Theme: Eye-saver');
    await userEvent.click(within(screen.getByTestId('theme-seg')).getByText('High contrast'));
    expect(screen.getByTestId('appearance-preview')).toHaveTextContent('Theme: High contrast');
    fireEvent.change(screen.getByTestId('zoom-slider'), { target: { value: '6' } });
    expect(useApp.getState().account.settings.zoom).toBe(1); // R7: nothing applies until release
    fireEvent.pointerUp(screen.getByTestId('zoom-slider'));
    expect(useApp.getState().account.settings.zoom).toBe(1.25);
  });

  it('R7: a typed zoom asks to keep it and reverts when declined', async () => {
    window.czno = { app: {}, backups: {} } as unknown as NonNullable<Window['czno']>;
    render(<SettingsPage />);
    await userEvent.clear(screen.getByTestId('zoom-box'));
    await userEvent.type(screen.getByTestId('zoom-box'), '150');
    await userEvent.click(screen.getByTestId('zoom-apply'));
    expect(useApp.getState().account.settings.zoom).toBe(1.5);
    expect(useUi.getState().confirmReq?.title).toBe('Keep this zoom?');
    act(() => useUi.getState().confirmReq?.resolve(false));
    await waitFor(() => expect(useApp.getState().account.settings.zoom).toBe(1));
  });

  it('ST3: has a worked example for each calculation option', async () => {
    render(<SettingsPage />);
    await tab('calculation');
    expect(screen.getByTestId('crit-example')).toHaveTextContent('×1.50');
    expect(screen.getByTestId('stack-example')).toHaveTextContent('once');
  });

  it('ST4: type chips and a restore preview before anything is replaced', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    await act(async () => { await useApp.getState().createBackup('keep'); });
    const confirm = vi.fn(async (_r: { body: string }) => false);
    useUi.setState({ confirm });
    render(<SettingsPage />);
    await tab('backups');
    expect((await screen.findByTestId('backup-kind')).textContent).toBe('Manual');
    await userEvent.click(await screen.findByRole('button', { name: /Restore/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].body).toMatch(/This will change:/);
    expect(confirm.mock.calls[0][0].body).toMatch(/Fragments: 0 \(no change\)/);
    // The user said no: nothing was restored and no extra safety copy was made.
    expect((await adapter.listBackups()).filter((b) => b.kind === 'pre-restore')).toHaveLength(0);
  });

  it('ST5: the shortcut cheat sheet is searchable', async () => {
    render(<SettingsPage />);
    await tab('shortcuts');
    const before = within(screen.getByTestId('shortcut-list')).getAllByText(/./).length;
    await userEvent.type(screen.getByTestId('shortcut-search'), 'zoom');
    expect(within(screen.getByTestId('shortcut-list')).getAllByText(/./).length).toBeLessThan(before);
    expect(screen.getByTestId('shortcut-list')).toHaveTextContent('Zoom in');
  });

  it('ST6: Test speed shows a result and thread advice', async () => {
    render(<SettingsPage />);
    await tab('performance');
    expect(screen.getByTestId('thread-advice')).toHaveTextContent('Automatic');
    await userEvent.click(screen.getByTestId('test-speed'));
    expect(screen.getByTestId('bench-result')).toHaveTextContent(/million simple steps/);
  });

  it('ST7/ST8: automation summary, overlay reset, and the consent table with Withdraw', async () => {
    act(() => useApp.getState().updateSettings({ helperConsents: { reader: new Date().toISOString() } }));
    localStorage.setItem('czno.upgradeWatch.offset', '{"dx":5,"dy":5}');
    render(<SettingsPage />);
    await tab('helpers');
    expect(screen.getByTestId('consent-count')).toHaveTextContent('1 of');
    expect(screen.getByTestId('consent-row-reader')).toHaveTextContent('given');
    expect(screen.getByTestId('consent-row-reader')).toHaveTextContent('never reads');
    await userEvent.click(screen.getByTestId('reset-overlay-position'));
    expect(localStorage.getItem('czno.upgradeWatch.offset')).toBeNull();
    await userEvent.click(screen.getByTestId('withdraw-consent-reader'));
    expect(useApp.getState().account.settings.helperConsents?.reader).toBeUndefined();
  });

  it('ST9: without the desktop updater (web build) About shows no update button', async () => {
    render(<SettingsPage />);
    await tab('about');
    expect(screen.getByTestId('update-check')).toHaveTextContent('Changelog lists what each version changed');
    expect(screen.queryByTestId('check-updates')).toBeNull();
    expect(screen.getByTestId('whats-new-badge')).toBeTruthy();
  });

  it('ST10: Erase sits in a collapsed Danger zone and needs ERASE typed', async () => {
    render(<SettingsPage />);
    await tab('about');
    expect((screen.getByTestId('danger-zone') as HTMLDetailsElement).open).toBe(false);
    const confirm = vi.fn(async (_r: { typeToConfirm?: string }) => false);
    useUi.setState({ confirm });
    await userEvent.click(screen.getByRole('button', { name: /^Erase all data$/ }));
    expect(confirm.mock.calls[0][0].typeToConfirm).toBe('ERASE');
  });

  it('ST11/ST12: shows the data size, and the log and diagnostics buttons are labelled', async () => {
    window.czno = { app: { openLogsFolder: vi.fn(), openDataFolder: vi.fn(), diagnostics: vi.fn() }, backups: {} } as unknown as NonNullable<Window['czno']>;
    render(<SettingsPage />);
    await tab('about');
    expect(screen.getByTestId('data-size')).toHaveTextContent(/about .*(B|KB)/);
    expect(screen.getByTestId('open-logs')).toHaveTextContent('Open latest error log');
    expect(screen.getByTestId('copy-diagnostics')).toHaveTextContent('no personal data');
  });
});

describe('Q9: a note can be hidden for good', () => {
  it('remembers "Don\'t show again"', async () => {
    localStorage.clear();
    const { Callout } = await import('@/ui/components/common');
    const { unmount } = render(<Callout dismissKey="t1">Hello note</Callout>);
    expect(screen.getByText('Hello note')).toBeTruthy();
    await userEvent.click(screen.getByTestId('hide-note-t1'));
    expect(screen.queryByText('Hello note')).toBeNull();
    unmount();
    render(<Callout dismissKey="t1">Hello note</Callout>);
    expect(screen.queryByText('Hello note')).toBeNull();
    localStorage.clear();
  });
});
