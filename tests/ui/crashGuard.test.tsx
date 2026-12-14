// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/ui/App';
import { CrashGuard, CrashTestTrigger } from '@/ui/components/CrashGuard';
import { act } from '@testing-library/react';
import { addStep, armCrashTest, crashTestIsArmed, formatCrashReport, installStepTrail, recentSteps } from '@/ui/crash';
import { CHANGELOG, compareVersions, displayVersion, entriesSince, isBetaVersion, parseChangelog, startupEntries, useChangelog, writeSeenVersion } from '@/ui/changelog';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';

const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

beforeEach(() => {
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: null, toasts: [], confirmReq: null }, true);
  useChangelog.getState().close();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { czno?: unknown }).czno;
  localStorage.clear();
});

function Boom(props: { message: string }): never {
  throw new Error(props.message);
}

function fakeDesktop() {
  const crashReport = vi.fn(async (_text: string) => ({ ok: true as const, name: 'crash-2026-11-16_14-32-05.log', path: 'x' }));
  const openCrashReports = vi.fn(async () => '');
  const log = vi.fn(async () => ({ ok: true as const, picture: null }));
  (window as { czno?: unknown }).czno = { app: { crashReport, openCrashReports, log } };
  return { crashReport, openCrashReports, log };
}

describe('crash guard', () => {
  it('replaces only the failed part with a recoverable message and writes a dated report', async () => {
    const desk = fakeDesktop();
    function Flaky() {
      const [broken, setBroken] = useState(true);
      return (
        <CrashGuard area="page" resetKey="optimizer">
          {broken ? <Boom message="Cannot read properties of undefined (reading 'slots')" /> : <p>Page is back</p>}
          <button onClick={() => setBroken(false)}>never shown</button>
        </CrashGuard>
      );
    }
    render(
      <div>
        <nav>Sidebar still here</nav>
        <Flaky />
      </div>,
    );
    expect(await screen.findByTestId('page-crash')).toHaveTextContent('This page stopped working');
    expect(screen.getByText('Sidebar still here')).toBeInTheDocument();
    await waitFor(() => expect(desk.crashReport).toHaveBeenCalledTimes(1));
    const text = desk.crashReport.mock.calls[0][0];
    expect(text).toContain('WHAT HAPPENED');
    expect(text).toContain("Error: Error: Cannot read properties of undefined (reading 'slots')");
    expect(text).toContain('Page: Optimizer');
    expect(text).toContain('STEPS JUST BEFORE THE CRASH');
    expect(text).toContain('HOW TO RECREATE');
    expect(text).toContain('Component stack:');
    expect(await screen.findByText('crash-2026-11-16_14-32-05.log')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('crash-open-folder'));
    expect(desk.openCrashReports).toHaveBeenCalled();
  });

  it('gives the page a fresh start on Try again and when another page opens', async () => {
    let fail = true;
    function Maybe() {
      if (fail) throw new Error('first draw fails');
      return <p>Drawn fine</p>;
    }
    const { rerender } = render(<CrashGuard area="page" resetKey="a"><Maybe /></CrashGuard>);
    expect(await screen.findByTestId('page-crash')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByTestId('crash-retry'));
    expect(await screen.findByText('Drawn fine')).toBeInTheDocument();
    fail = true;
    rerender(<CrashGuard area="page" resetKey="b"><Maybe /></CrashGuard>);
    expect(await screen.findByTestId('page-crash')).toBeInTheDocument();
    fail = false;
    rerender(<CrashGuard area="page" resetKey="c"><Maybe /></CrashGuard>);
    expect(await screen.findByText('Drawn fine')).toBeInTheDocument();
  });

  it('test builds can start one crash on purpose, and Try again recovers', async () => {
    render(<CrashGuard area="page" resetKey="x"><p>Normal page</p><CrashTestTrigger /></CrashGuard>);
    expect(screen.getByText('Normal page')).toBeInTheDocument();
    act(() => armCrashTest());
    expect(await screen.findByTestId('page-crash')).toHaveTextContent('started on purpose');
    expect(crashTestIsArmed()).toBe(false);
    fireEvent.click(screen.getByTestId('crash-retry'));
    expect(await screen.findByText('Normal page')).toBeInTheDocument();
  });

  it('shows a reload screen for the whole window', async () => {
    render(<CrashGuard area="app"><Boom message="window failed" /></CrashGuard>);
    expect(await screen.findByTestId('app-crash')).toHaveTextContent('The app hit an error');
    expect(screen.getByTestId('crash-reload')).toBeInTheDocument();
  });

  it('records pages and pressed buttons for the report, never typed text', async () => {
    installStepTrail();
    useUi.getState().go('inventory');
    render(
      <div>
        <input aria-label="Search" />
        <button>Run optimizer</button>
      </div>,
    );
    await userEvent.type(screen.getByLabelText('Search'), 'secret-typed-words');
    await userEvent.click(screen.getByText('Run optimizer'));
    const trail = recentSteps().map((s) => s.text);
    expect(trail).toContain('Opened Inventory');
    expect(trail).toContain('Pressed button "Run optimizer"');
    const report = formatCrashReport({ error: new Error('x'), area: 'page' });
    expect(report).not.toContain('secret-typed-words');
    expect(report).toMatch(/\d+\. Pressed button "Run optimizer"\./);
    for (let i = 0; i < 40; i++) addStep(`step ${i}`);
    expect(recentSteps()).toHaveLength(25);
  });
});

describe('changelog', () => {
  it('reads versions and lines from CHANGELOG.md, newest first', () => {
    // 1.0 (2026-12-10): the shipped changelog restarts at 1.0; the earlier history is kept privately.
    expect(CHANGELOG.length).toBeGreaterThanOrEqual(1);
    expect(CHANGELOG[0].version).toBe(__APP_VERSION__);
    expect(CHANGELOG[0].items.length).toBeGreaterThan(0);
    for (let i = 1; i < CHANGELOG.length; i++) expect(compareVersions(CHANGELOG[i - 1].version, CHANGELOG[i].version)).toBeGreaterThan(0);
  });

  it('shows what changed since the last version once, and nothing on a first-ever start', () => {
    const log = parseChangelog('# Changelog\n\n## 5.0.101 - 2026-11-16\n\n- New A\n- New B\n\n## 5.0.100 - 2026-11-12\n\n- Old\n\n## 5.0.99 - x\n- Older\n');
    expect(log.map((e) => e.version)).toEqual(['5.0.101', '5.0.100', '5.0.99']);
    expect(entriesSince('5.0.99', '5.0.101', log).map((e) => e.version)).toEqual(['5.0.101', '5.0.100']);
    expect(entriesSince(null, '5.0.101', log).map((e) => e.version)).toEqual(['5.0.101']);
    expect(entriesSince('5.0.101', '5.0.101', log)).toEqual([]);
    expect(compareVersions('5.0.100', '5.0.99')).toBeGreaterThan(0);
    expect(startupEntries(__APP_VERSION__, false)).toEqual([]);
    expect(startupEntries(__APP_VERSION__, true).map((e) => e.version)).toEqual([__APP_VERSION__]);
    writeSeenVersion(__APP_VERSION__);
    expect(startupEntries(__APP_VERSION__, true)).toEqual([]);
  });

  it('opens from the sidebar button', async () => {
    useUi.setState({ page: 'dashboard' });
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<App />);
    await screen.findByTestId('page-dashboard');
    fireEvent.click(screen.getByTestId('open-changelog'));
    const dialog = await screen.findByTestId('changelog');
    expect(dialog).toHaveTextContent(isBetaVersion(__APP_VERSION__) ? displayVersion(__APP_VERSION__) : __APP_VERSION__);
    // The restarted changelog's first entry describes what the 1.0 app does.
    expect(dialog).toHaveTextContent('Grade every Memory Fragment');
  });
});

describe('failed actions (2026-11-20)', () => {
  it('writes one dated report and one toast for an unhandled failure, and ignores browser noise and repeats', async () => {
    const { reportFailedAction, isIgnoredFailure } = await import('@/ui/crash');
    const crashReport = vi.fn(async (_text: string) => ({ ok: true as const, name: 'crash-2026-11-20_10-00-00.log', path: 'x' }));
    (window as { czno?: unknown }).czno = { app: { crashReport, log: vi.fn(async () => undefined) } };
    useUi.setState({ page: 'inventory', toasts: [] });
    await reportFailedAction(new Error('Saving the build failed in test A'));
    expect(crashReport).toHaveBeenCalledTimes(1);
    const text = crashReport.mock.calls[0][0];
    expect(text).toContain('Something failed while you were using the Inventory page');
    expect(text).toContain('Saving the build failed in test A');
    const toast = useUi.getState().toasts.at(-1);
    expect(toast?.kind).toBe('warning');
    expect(toast?.text).toContain('crash-2026-11-20_10-00-00.log');
    // The same failure again is not written twice.
    await reportFailedAction(new Error('Saving the build failed in test A'));
    expect(crashReport).toHaveBeenCalledTimes(1);
    // Browser layout notices, cancelled work and cross-origin noise are not reported.
    for (const noise of ['ResizeObserver loop completed with undelivered notifications.', 'Script error.', Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })]) {
      expect(isIgnoredFailure(noise)).toBe(true);
      await reportFailedAction(noise);
    }
    expect(crashReport).toHaveBeenCalledTimes(1);
    delete (window as { czno?: unknown }).czno;
  });

  it('records an optimizer worker failure through the worker client hook', async () => {
    const { OptimizerClient } = await import('@/domain/optimizer/client');
    const seen: string[] = [];
    OptimizerClient.onFailure = (m) => seen.push(m);
    // failAll is private and runs when a worker dies with a run pending; exercise it the way the client does.
    const client = new OptimizerClient() as unknown as { listeners: Map<string, (m: unknown) => void>; failAll(m: string): void };
    const got: unknown[] = [];
    client.listeners.set('r1', (m) => got.push(m));
    client.failAll('The optimizer worker stopped unexpectedly. Please run the search again.');
    expect(seen).toEqual(['The optimizer worker stopped unexpectedly. Please run the search again.']);
    expect(got).toHaveLength(1);
    // Nothing pending: no report.
    client.failAll('again');
    expect(seen).toHaveLength(1);
    OptimizerClient.onFailure = null;
  });
});

describe('helper messages in crash reports (2026-11-20)', () => {
  it('lists what the game helpers last said, without screen contents, and never the player\'s typed text', async () => {
    const { installHelperTrail, recentHelperSteps, addHelperStep } = await import('@/ui/crash');
    const { useEquipScan } = await import('@/state/equipScan');
    const { useMarkPass } = await import('@/state/markPass');
    installHelperTrail();
    useEquipScan.setState({ status: 'running', message: 'Reading Olga…' });
    useEquipScan.setState({ status: 'paused', message: 'You touched the mouse or keyboard more than 3 times in this run, so I stopped. Nothing was clicked.' });
    useMarkPass.setState({ status: 'paused', message: 'Marking Tetra’s Authority…' });
    // Repeats are not recorded twice; blank messages are ignored.
    addHelperStep('Marking Tetra’s Authority…');
    addHelperStep('   ');
    const texts = recentHelperSteps().map((s) => s.text);
    expect(texts.some((t) => t.includes('Reading Olga'))).toBe(true);
    expect(texts.some((t) => /more than 3 times/.test(t))).toBe(true);
    const report = formatCrashReport({ error: new Error('x'), area: 'action' });
    expect(report).toContain('GAME HELPER MESSAGES');
    expect(report).toContain('Reading Olga');
    // The trail keeps only the last few messages.
    for (let i = 0; i < 30; i++) addHelperStep(`message ${i}`);
    expect(recentHelperSteps()).toHaveLength(12);
    expect(recentHelperSteps().at(-1)?.text).toBe('message 29');
  });
});
