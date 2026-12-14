// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import type { UpdateResult } from '@/shared/czno-api';
import { App } from '@/ui/App';
import { ChangelogModal } from '@/ui/components/ChangelogModal';
import { compareVersions, displayVersion, entriesSince, parseChangelog, shortVersion, startupEntries, useChangelog } from '@/ui/changelog';
import { SettingsPage } from '@/ui/pages/SettingsPage';
import { currentChannel, useUpdates } from '@/ui/updates';

// The app's own changelog is replaced by a small one with betas, so the split can be checked.
vi.mock('../../docs/CHANGELOG.md?raw', () => ({
  default: [
    '# Changelog',
    '## 1.0.1-beta.2701010000 - 2027-01-01', '- Beta two',
    '## 1.0.0 - 2026-12-20', '- Release one',
    '## 1.0.0-beta.2612031530 - 2026-12-03', '- Beta one',
    '## 5.0.143 - 2026-12-02', '- Old history',
  ].join('\n'),
}));

const UPDATE: UpdateResult = { status: 'update', current: '1.0.0', version: '1.0.1', date: '2026-12-10', notes: ['Fixed a crash'], pageUrl: 'https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/latest' };
const BETA = '1.0.0-beta.2612031530';
const initialApp = useApp.getState();
const initialUi = useUi.getState();

function mockDesktop(opts: { check?: UpdateResult; updateFeed?: boolean } = {}) {
  const app = {
    info: vi.fn(async () => ({ version: '1.0.0', release: true, updateFeed: opts.updateFeed ?? true })),
    updateCheck: vi.fn(async (_channel: string): Promise<UpdateResult> => opts.check ?? UPDATE),
    updateInstall: vi.fn(async (_channel: string): Promise<UpdateResult> => ({ status: 'installing', ok: true, version: '1.0.1' })),
    requestClose: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined),
    setZoom: vi.fn(),
    setAlwaysOnTop: vi.fn(async () => undefined),
    onBeforeClose: vi.fn(() => () => undefined),
    closeReady: vi.fn(),
  };
  window.czno = { app, backups: {} } as unknown as NonNullable<Window['czno']>;
  return app;
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'dashboard', characterId: null, toasts: [], confirmReq: null }, true);
  useUpdates.setState({ phase: 'idle', info: null, later: false, message: '', errorKind: '', noRelease: false });
  useChangelog.getState().close();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as { czno?: unknown }).czno;
});

async function openApp(appInfo?: Record<string, unknown>) {
  await useApp.getState().init(new MemoryStorageAdapter());
  if (appInfo) useApp.setState({ appInfo: appInfo as never });
  render(<App />);
  await screen.findByTestId('page-dashboard');
}

const LOG = parseChangelog([
  '# Changelog',
  '## 1.0.1-beta.2701010000 - 2027-01-01', '- Beta two',
  '## 1.0.0 - 2026-12-20', '- Release one',
  '## 1.0.0-beta.2612031530 - 2026-12-03', '- Beta one',
  '## 5.0.143 - 2026-12-02', '- Old history',
].join('\n'));

describe('version text', () => {
  it('orders versions the semver way and shows the display forms', () => {
    const order = ['5.0.143', BETA, '1.0.0-beta.2612040900', '1.0.0', '1.0.1-beta.2701010000', '1.0.1'];
    for (let i = 1; i < order.length; i++) expect(compareVersions(order[i - 1], order[i])).toBeLessThan(0);
    expect(displayVersion(BETA, 'Dahlia')).toBe('Beta 1.0.0 (2026-12-03 15:30) - Dahlia');
    expect(displayVersion('1.0.0', 'Dahlia')).toBe('Release 1.0 - Dahlia');
    expect(shortVersion('1.0.1-beta.2701010000')).toBe('1.0.1 beta');
    expect(LOG.map((e) => e.version)).toEqual(['1.0.1-beta.2701010000', '1.0.0', BETA, '5.0.143']);
    expect(LOG[2].items).toEqual(['Beta one']);
  });
});

describe('sidebar entry and version label', () => {
  it('are hidden or plain text when updates are unsupported (web build)', async () => {
    await openApp();
    expect(screen.queryByTestId('nav-check-updates')).toBeNull();
    expect(screen.getByTestId('version-label').tagName).toBe('SPAN');
  });

  it('are hidden or plain text in a private test build without a feed', async () => {
    mockDesktop({ updateFeed: false });
    await openApp({ updateFeed: false });
    expect(screen.queryByTestId('nav-check-updates')).toBeNull();
    expect(screen.getByTestId('version-label').tagName).toBe('SPAN');
  });

  it('click runs a check and opens Settings > About; the version label does the same', async () => {
    const app = mockDesktop();
    await openApp({ updateFeed: true });
    const item = screen.getByTestId('nav-check-updates');
    expect(item).toHaveTextContent('Check for updates');
    expect(screen.queryByTestId('update-dot')).toBeNull();
    await userEvent.click(item);
    await waitFor(() => expect(app.updateCheck).toHaveBeenCalledTimes(1));
    expect(useUi.getState().page).toBe('settings');
    expect(await screen.findByTestId('update-card')).toBeTruthy();
    // A dot and the version appear once an update is known.
    expect(screen.getByTestId('nav-check-updates')).toHaveTextContent('Update 1.0.1 available');
    expect(screen.getByTestId('update-dot')).toBeTruthy();
    // The label in the corner is a button with a tooltip, focusable, and runs the same action.
    const label = screen.getByTestId('version-label');
    expect(label.tagName).toBe('BUTTON');
    expect(label).toHaveAttribute('title', 'Check for updates');
    act(() => useUi.setState({ page: 'dashboard' }));
    await screen.findByTestId('page-dashboard');
    fireEvent.click(screen.getByTestId('version-label'));
    await waitFor(() => expect(app.updateCheck).toHaveBeenCalledTimes(2));
    expect(useUi.getState().page).toBe('settings');
  });

  it('is hidden once a check says the build has no feed', async () => {
    mockDesktop({ check: { status: 'off' } });
    await openApp({ updateFeed: true });
    await userEvent.click(screen.getByTestId('nav-check-updates'));
    await waitFor(() => expect(screen.queryByTestId('nav-check-updates')).toBeNull());
  });
});

describe('update channel', () => {
  it('defaults to Stable, and to Beta for a beta build, until a choice is saved', async () => {
    vi.stubGlobal('__APP_VERSION__', '1.0.0');
    await useApp.getState().init(new MemoryStorageAdapter());
    expect(currentChannel()).toBe('stable');
    vi.stubGlobal('__APP_VERSION__', BETA);
    expect(currentChannel()).toBe('beta');
    act(() => useApp.getState().updateSettings({ updateChannel: 'stable' }));
    expect(currentChannel()).toBe('stable');
  });

  it('the dropdown saves the choice and the check sends it', async () => {
    vi.stubGlobal('__APP_VERSION__', '1.0.0');
    const app = mockDesktop();
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<SettingsPage />);
    await userEvent.click(screen.getByTestId('settings-tab-about'));
    const select = screen.getByTestId('update-channel') as HTMLSelectElement;
    expect(select.value).toBe('stable');
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Stable (recommended)', 'Beta']);
    await userEvent.click(screen.getByTestId('check-updates'));
    await waitFor(() => expect(app.updateCheck).toHaveBeenLastCalledWith('stable'));
    await userEvent.selectOptions(select, 'beta');
    expect(useApp.getState().account.settings.updateChannel).toBe('beta');
    await userEvent.click(screen.getByTestId('check-updates'));
    await waitFor(() => expect(app.updateCheck).toHaveBeenLastCalledWith('beta'));
  });

  it('a beta build starts on Beta, and shows the stay-on-beta note on Stable', async () => {
    vi.stubGlobal('__APP_VERSION__', BETA);
    mockDesktop();
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<SettingsPage />);
    await userEvent.click(screen.getByTestId('settings-tab-about'));
    expect((screen.getByTestId('update-channel') as HTMLSelectElement).value).toBe('beta');
    expect(screen.queryByTestId('update-channel-note')).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('update-channel'), 'stable');
    expect(screen.getByTestId('update-channel-note')).toHaveTextContent("You'll stay on this beta until a newer stable version is out.");
  });

  it('says "No stable release yet." instead of an error when the Stable feed is missing', async () => {
    mockDesktop({ check: { status: 'none', current: '1.0.0', noRelease: true } });
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<SettingsPage />);
    await userEvent.click(screen.getByTestId('settings-tab-about'));
    await userEvent.click(screen.getByTestId('check-updates'));
    expect(await screen.findByTestId('update-status')).toHaveTextContent('No stable release yet.');
    expect(screen.queryByTestId('update-open-page-error')).toBeNull();
  });
});

describe('changelog tabs and what is new', () => {
  it('Stable channel: no Beta tab, and only stable entries are listed', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    vi.stubGlobal('__APP_VERSION__', '1.0.1');
    render(<ChangelogModal />);
    act(() => useChangelog.getState().show());
    const dialog = await screen.findByTestId('changelog');
    expect(screen.queryByTestId('changelog-tabs')).toBeNull();
    expect(dialog.textContent).not.toContain('Beta one');
    expect(dialog.textContent).toContain('Release one');
  });

  it('Beta channel: Stable and Beta changes tabs split the entries by version', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    act(() => useApp.getState().updateSettings({ updateChannel: 'beta' }));
    vi.stubGlobal('__APP_VERSION__', '1.0.1-beta.2701010000');
    render(<ChangelogModal />);
    act(() => useChangelog.getState().show());
    const dialog = await screen.findByTestId('changelog');
    expect(screen.getByTestId('changelog-tabs')).toBeTruthy();
    // A beta build opens on Beta changes.
    expect(dialog.textContent).toContain('Beta two');
    await userEvent.click(screen.getByTestId('changelog-tab-stable'));
    expect(dialog.textContent).toContain('Release one');
    expect(dialog.textContent).not.toContain('Beta two');
    await userEvent.click(screen.getByTestId('changelog-tab-beta'));
    expect(dialog.textContent).toContain('Beta 1.0.1 (2027-01-01 00:00)');
    expect(dialog.textContent).toContain('Beta two');
    expect(dialog.textContent).not.toContain('Release one');
    await userEvent.click(screen.getByTestId('changelog-tab-stable'));
    expect(dialog.textContent).toContain('Release one');
  });

  it('what is new: Stable skips betas, Beta includes them', () => {
    // A beta never triggers What is new on Stable; a stable release does.
    expect(entriesSince('1.0.0', '1.0.1-beta.2701010000', LOG, 'stable')).toEqual([]);
    expect(entriesSince('5.0.143', '1.0.1-beta.2701010000', LOG, 'stable').map((e) => e.version)).toEqual(['1.0.0']);
    expect(entriesSince('1.0.0', '1.0.1-beta.2701010000', LOG, 'beta').map((e) => e.version)).toEqual(['1.0.1-beta.2701010000']);
    expect(entriesSince(null, '1.0.1-beta.2701010000', LOG, 'stable').map((e) => e.version)).toEqual(['1.0.0']);
    expect(entriesSince(null, '1.0.1-beta.2701010000', LOG, 'beta').map((e) => e.version)).toEqual(['1.0.1-beta.2701010000']);
    // Between the first beta and the release, Beta users see both new entries.
    expect(entriesSince(BETA, '1.0.1-beta.2701010000', LOG, 'beta').map((e) => e.version)).toEqual(['1.0.1-beta.2701010000', '1.0.0']);
  });

  it('start-up entries follow the channel', () => {
    localStorage.setItem('czno.changelog.seen', '1.0.0');
    expect(startupEntries('1.0.0', true, 'stable')).toEqual([]);
  });
});
