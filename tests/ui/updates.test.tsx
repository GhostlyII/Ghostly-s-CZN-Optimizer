// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import type { UpdateResult } from '@/shared/czno-api';
import { SettingsPage } from '@/ui/pages/SettingsPage';
import { CHECK_EVERY_MS, LAST_CHECK_KEY, launchCheckDue, runLaunchUpdateCheck, useUpdates } from '@/ui/updates';

const PAGE = 'https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/latest';
const UPDATE: UpdateResult = { status: 'update', current: '1.0.0', version: '1.0.1', date: '2026-12-10', notes: ['Fixed a crash', 'Faster start'], pageUrl: PAGE };

function mockDesktop(opts: { check?: UpdateResult; install?: UpdateResult; release?: boolean } = {}) {
  const app = {
    info: vi.fn(async () => ({ version: '1.0.0', release: opts.release ?? true })),
    updateCheck: vi.fn(async (): Promise<UpdateResult> => opts.check ?? UPDATE),
    updateInstall: vi.fn(async (): Promise<UpdateResult> => opts.install ?? { status: 'installing', ok: true, version: '1.0.1' }),
    requestClose: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined),
  };
  window.czno = { app, backups: {} } as unknown as NonNullable<Window['czno']>;
  return app;
}
const tab = (id: string) => userEvent.click(screen.getByTestId(`settings-tab-${id}`));

beforeEach(async () => {
  localStorage.clear();
  await useApp.getState().init(new MemoryStorageAdapter());
  useUi.setState({ toasts: [], confirmReq: null });
  useUpdates.setState({ phase: 'idle', info: null, later: false, message: '', errorKind: '' });
});
afterEach(() => { cleanup(); delete window.czno; });

describe('About: Check for updates', () => {
  it('shows the update card with notes and installs only after the click, then closes this copy', async () => {
    const app = mockDesktop();
    render(<SettingsPage />);
    await tab('about');
    expect(app.updateCheck).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('check-updates'));
    expect(await screen.findByTestId('update-card')).toHaveTextContent('Version 1.0.1 is available');
    expect(screen.getByTestId('update-notes')).toHaveTextContent('Fixed a crash');
    expect(app.updateInstall).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('update-install'));
    await waitFor(() => expect(app.requestClose).toHaveBeenCalled());
    expect(app.updateInstall).toHaveBeenCalledTimes(1);
  });

  it('asks to close the app when this copy is still open after the install started', async () => {
    mockDesktop();
    useUpdates.setState({ phase: 'update', info: { version: '1.0.1', date: '', notes: [], pageUrl: PAGE } });
    vi.useFakeTimers();
    try {
      await act(async () => { await useUpdates.getState().install(); });
      expect(useUpdates.getState().phase).toBe('installing');
      await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
      expect(useUpdates.getState()).toMatchObject({ phase: 'error', message: 'Close the app to finish the update.' });
    } finally { vi.useRealTimers(); }
  });

  it('Later folds the card into one line; Open release page uses the allowed link', async () => {
    const app = mockDesktop();
    render(<SettingsPage />);
    await tab('about');
    await userEvent.click(screen.getByTestId('check-updates'));
    await userEvent.click(await screen.findByTestId('update-open-page'));
    expect(app.openExternal).toHaveBeenCalledWith(PAGE);
    await userEvent.click(screen.getByTestId('update-later'));
    expect(screen.queryByTestId('update-card')).toBeNull();
    expect(screen.getByTestId('update-status')).toHaveTextContent('Version 1.0.1 is available');
    await userEvent.click(screen.getByTestId('update-show'));
    expect(screen.getByTestId('update-card')).toBeTruthy();
    expect(app.updateInstall).not.toHaveBeenCalled();
  });

  it('says when it is up to date, when checks are off in a test build, and shows a plain error', async () => {
    const app = mockDesktop({ check: { status: 'none', current: '1.0.0' } });
    render(<SettingsPage />);
    await tab('about');
    await userEvent.click(screen.getByTestId('check-updates'));
    await waitFor(() => expect(screen.getByTestId('update-status')).toHaveTextContent("You're up to date"));
    app.updateCheck.mockResolvedValueOnce({ status: 'off' });
    await userEvent.click(screen.getByTestId('check-updates'));
    await waitFor(() => expect(screen.getByTestId('update-status')).toHaveTextContent('off in this test build'));
    app.updateCheck.mockResolvedValueOnce({ status: 'error', ok: false, kind: 'network', message: "Couldn't reach the update page." });
    await userEvent.click(screen.getByTestId('check-updates'));
    await waitFor(() => expect(screen.getByTestId('update-status')).toHaveTextContent("Couldn't reach the update page."));
    expect(screen.getByTestId('update-open-page-error')).toBeTruthy();
  });

  it('an install failure keeps the app running and offers the release page', async () => {
    const app = mockDesktop({ install: { status: 'error', ok: false, kind: 'folder', message: "The app's folder can't be changed." } });
    render(<SettingsPage />);
    await tab('about');
    await userEvent.click(screen.getByTestId('check-updates'));
    await userEvent.click(await screen.findByTestId('update-install'));
    await waitFor(() => expect(screen.getByTestId('update-status')).toHaveTextContent("folder can't be changed"));
    expect(app.requestClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('update-open-page-error')).toBeTruthy();
  });

  it('the start-up toggle is on by default and is saved when turned off', async () => {
    mockDesktop();
    render(<SettingsPage />);
    await tab('about');
    const toggle = screen.getByTestId('update-on-start') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    await userEvent.click(toggle);
    expect(useApp.getState().account.settings.checkForUpdates).toBe(false);
    expect((screen.getByTestId('update-on-start') as HTMLInputElement).checked).toBe(false);
  });

  it('is hidden when there is no desktop updater (web build)', async () => {
    render(<SettingsPage />);
    await tab('about');
    expect(screen.queryByTestId('check-updates')).toBeNull();
    expect(screen.queryByTestId('update-on-start')).toBeNull();
  });

  it('the About text no longer claims the app never goes online', async () => {
    mockDesktop();
    render(<SettingsPage />);
    await tab('about');
    expect(document.body.textContent).toContain('only looks online for a newer version');
    expect(document.body.textContent).not.toContain('never contacts the internet');
  });
});

describe('launch check', () => {
  it('asks once, toasts once, and never installs', async () => {
    const app = mockDesktop();
    await runLaunchUpdateCheck();
    expect(app.updateCheck).toHaveBeenCalledTimes(1);
    expect(useUi.getState().toasts.map((t) => t.text)).toEqual(['Update 1.0.1 available']);
    expect(app.updateInstall).not.toHaveBeenCalled();
    // A second start within 24 hours does nothing.
    useUi.setState({ toasts: [] });
    await runLaunchUpdateCheck();
    expect(app.updateCheck).toHaveBeenCalledTimes(1);
    expect(useUi.getState().toasts).toHaveLength(0);
  });

  it('is due again after 24 hours', () => {
    const t0 = 1_800_000_000_000;
    localStorage.setItem(LAST_CHECK_KEY, JSON.stringify(t0));
    expect(launchCheckDue(t0 + CHECK_EVERY_MS - 1000)).toBe(false);
    expect(launchCheckDue(t0 + CHECK_EVERY_MS)).toBe(true);
  });

  it('does nothing when the toggle is off, in test builds, or when there is no desktop updater', async () => {
    const app = mockDesktop();
    act(() => useApp.getState().updateSettings({ checkForUpdates: false }));
    await runLaunchUpdateCheck();
    expect(app.updateCheck).not.toHaveBeenCalled();
    act(() => useApp.getState().updateSettings({ checkForUpdates: true }));
    const test = mockDesktop({ release: false });
    await runLaunchUpdateCheck();
    expect(test.updateCheck).not.toHaveBeenCalled();
    delete window.czno;
    await expect(runLaunchUpdateCheck()).resolves.toBeUndefined();
  });

  it('stays quiet when the check fails', async () => {
    mockDesktop({ check: { status: 'error', ok: false, kind: 'network', message: "Couldn't reach the update page." } });
    await runLaunchUpdateCheck();
    expect(useUi.getState().toasts).toHaveLength(0);
  });
});
