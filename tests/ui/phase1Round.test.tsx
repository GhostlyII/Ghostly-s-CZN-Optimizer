// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/ui/App';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { generateFragments } from '@/domain/inventory/sample';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { clearZoomPending, markZoomPending, nearestZoomIndex, takeZoomPending, ZOOM_STEPS } from '@/ui/zoom';

const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(() => {
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'dashboard', characterId: null, toasts: [], confirmReq: null, pendingDropFile: null }, true);
  sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function renderApp() {
  await useApp.getState().init(new MemoryStorageAdapter());
  render(<App />);
  await screen.findByTestId('page-dashboard');
}

describe('Phase 1 round (2026-11-26)', () => {
  it('Q2: the footer "Saved" opens Settings > Backups', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('save-status'));
    expect(useUi.getState().page).toBe('settings');
  });

  it('R7: an unanswered "Keep this zoom?" answers no by itself after its time limit', async () => {
    vi.useFakeTimers();
    const p = useUi.getState().confirm({ title: 'Keep?', body: 'x', confirmLabel: 'OK', timeoutMs: 15000 });
    expect(useUi.getState().confirmReq?.title).toBe('Keep?');
    await vi.advanceTimersByTimeAsync(15001);
    await expect(p).resolves.toBe(false);
    expect(useUi.getState().confirmReq).toBeNull();
  });

  it('R7: a newer dialog is not closed by an older one\'s timer', async () => {
    vi.useFakeTimers();
    void useUi.getState().confirm({ title: 'Old', body: 'x', confirmLabel: 'OK', timeoutMs: 1000 });
    void useUi.getState().confirm({ title: 'New', body: 'y', confirmLabel: 'OK' });
    await vi.advanceTimersByTimeAsync(1500);
    expect(useUi.getState().confirmReq?.title).toBe('New');
  });

  it('R7: zoom helpers snap to the nearest step and remember an unanswered change', () => {
    expect(ZOOM_STEPS[nearestZoomIndex(1.4)]).toBe(1.5);
    expect(ZOOM_STEPS[nearestZoomIndex(1.24)]).toBe(1.25);
    expect(ZOOM_STEPS[nearestZoomIndex(0.5)]).toBe(0.67);
    markZoomPending(1.25);
    expect(takeZoomPending()).toBe(1.25);
    expect(takeZoomPending()).toBeNull();
    markZoomPending(1);
    clearZoomPending();
    expect(takeZoomPending()).toBeNull();
  });

  it('R7: at start, an unanswered typed zoom goes back to the earlier value', async () => {
    markZoomPending(1);
    await useApp.getState().init(new MemoryStorageAdapter());
    useApp.getState().updateSettings({ zoom: 1.75 });
    render(<App />);
    await screen.findByTestId('page-dashboard');
    await waitFor(() => expect(useApp.getState().account.settings.zoom).toBe(1));
  });

  it('Q13 (5.0.124): only the Import / Export page takes a dragged-in file; elsewhere nothing shows and the drop is ignored', async () => {
    await renderApp();
    const file = new File(['{}'], 'x.json', { type: 'application/json' });
    const dt = { types: ['Files'], files: [file] };
    act(() => { fireEvent.dragEnter(window, { dataTransfer: dt }); });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    act(() => { fireEvent.drop(window, { dataTransfer: dt }); });
    expect(useUi.getState().page).toBe('dashboard');
    expect(useUi.getState().pendingDropFile).toBeNull();
    // On Import the cover shows, leaves with the drag, and the file is handed over.
    act(() => useUi.getState().go('import'));
    act(() => { fireEvent.dragEnter(window, { dataTransfer: dt }); });
    expect(screen.getByTestId('drop-overlay')).toBeTruthy();
    act(() => { fireEvent.dragLeave(window, { dataTransfer: dt }); });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    const handed: (File | null)[] = [];
    const off = useUi.subscribe((st) => handed.push(st.pendingDropFile));
    act(() => { fireEvent.drop(window, { dataTransfer: dt }); });
    off();
    expect(handed).toContain(file); // the Import page picks it up and clears it
  });

  it('Q13 (5.0.124): a drag that starts inside the app is never an import, and the cover never sticks (Esc, drag end, drop)', async () => {
    await renderApp();
    act(() => useUi.getState().go('import'));
    const dt = { types: ['Files', 'text/x-czno-relic'], files: [] as File[] };
    // A relic or picture dragged inside the app: dragstart marks it internal, so no cover.
    act(() => { fireEvent.dragStart(window, { dataTransfer: dt }); });
    act(() => { fireEvent.dragEnter(window, { dataTransfer: dt }); });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    act(() => { fireEvent.dragEnd(window, { dataTransfer: dt }); });
    // An outside file drag whose cover is showing: Esc, a swallowed drop and the window losing focus all clear it.
    const ext = { types: ['Files'], files: [new File(['{}'], 'x.json')] };
    for (const clear of [() => fireEvent.keyDown(window, { key: 'Escape' }), () => fireEvent.dragEnd(window, { dataTransfer: ext }), () => fireEvent.blur(window), () => fireEvent.drop(window, { dataTransfer: ext })]) {
      act(() => { fireEvent.dragEnter(window, { dataTransfer: ext }); });
      expect(screen.getByTestId('drop-overlay')).toBeTruthy();
      act(() => { clear(); });
      expect(screen.queryByTestId('drop-overlay')).toBeNull();
    }
  });

  it('Q13: a drop is ignored while a pop-up is open', async () => {
    await renderApp();
    act(() => useUi.getState().go('import'));
    const dlg = document.createElement('div');
    dlg.setAttribute('role', 'dialog');
    document.body.appendChild(dlg);
    const file = new File(['{}'], 'x.json');
    act(() => { fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [file] } }); });
    expect(useUi.getState().pendingDropFile).toBeNull();
    dlg.remove();
  });

  it('R3+R4: Assessment and Compare are tabs, not sidebar rows, and every way in still works', async () => {
    await renderApp();
    expect(screen.queryByTestId('nav-assessment')).toBeNull();
    expect(screen.queryByTestId('nav-compare')).toBeNull();
    await userEvent.click(screen.getByTestId('nav-inventory'));
    expect(screen.getByTestId('tab-assessment')).toBeTruthy();
    await userEvent.click(screen.getByTestId('tab-assessment'));
    expect(useUi.getState().page).toBe('assessment');
    expect(screen.getByTestId('nav-inventory').className).toContain('active');
    await userEvent.click(screen.getByTestId('tab-inventory'));
    expect(useUi.getState().page).toBe('inventory');
    // Alt+A and Alt+5 still go there.
    fireEvent.keyDown(window, { key: 'a', altKey: true });
    expect(useUi.getState().page).toBe('assessment');
    fireEvent.keyDown(window, { key: '5', altKey: true });
    expect(useUi.getState().page).toBe('compare');
    expect(screen.getByTestId('nav-optimizer').className).toContain('active');
    expect(screen.getByTestId('tab-compare')).toBeTruthy();
  });

  it('R3+R4: the Compare tab appears only while there is something to compare', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-optimizer'));
    expect(screen.queryByTestId('tab-compare')).toBeNull();
    act(() => useUi.setState({ compare: { characterId: 'renoa', left: 'current', right: 'result:0' } as never }));
    expect(screen.getByTestId('tab-compare')).toBeTruthy();
  });

  it('Q17: favourite characters sort first, otherwise the order is unchanged', async () => {
    const { favoritesFirst } = await import('@/ui/favorites');
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(favoritesFirst(list, { c: { favorite: true }, b: { favorite: true } }).map((x) => x.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(favoritesFirst(list, {}).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('Q21: the collapsed sidebar is remembered', async () => {
    localStorage.removeItem('czno.sidebarCollapsed');
    await renderApp();
    await userEvent.click(screen.getByTitle('Collapse sidebar'));
    expect(localStorage.getItem('czno.sidebarCollapsed')).toBe('true');
    cleanup();
    useApp.setState({ status: 'loading' });
    await renderApp();
    expect(screen.getByTitle('Expand sidebar')).toBeTruthy();
    localStorage.removeItem('czno.sidebarCollapsed');
  });

  it('Q14: quick search finds settings tabs and actions, and lists recent characters first', async () => {
    localStorage.setItem('czno.recentCharacters', JSON.stringify(['renoa']));
    await renderApp();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const box = await screen.findByPlaceholderText('Go to a page or character…');
    expect(screen.getAllByText('Recent').length).toBe(1);
    await userEvent.type(box, 'backups');
    expect(screen.getByText('Settings: Backups')).toBeTruthy();
    await userEvent.clear(box);
    await userEvent.type(box, 'save now');
    expect(screen.getByText('Save now')).toBeTruthy();
    localStorage.removeItem('czno.recentCharacters');
  });

  it('Q14/Q2: opening a Settings tab works when Settings is already open', async () => {
    const { openSettingsTab } = await import('@/ui/settingsNav');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-settings'));
    act(() => openSettingsTab('shortcuts'));
    await waitFor(() => expect(screen.getByTestId('settings-tab-shortcuts').getAttribute('aria-current')).toBe('location'));
  });

  it('Q16: right-clicking a character portrait offers Build, Optimizer and Teams', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    await screen.findByTestId('page-characters');
    const av = document.querySelector('[data-char-id]') as HTMLElement;
    expect(av).toBeTruthy();
    fireEvent.contextMenu(av);
    expect(screen.getByTestId('char-menu')).toBeTruthy();
    await userEvent.click(screen.getByTestId('char-menu-optimizer'));
    expect(useUi.getState().page).toBe('optimizer');
    expect(useUi.getState().characterId).toBe(av.getAttribute('data-char-id'));
    expect(screen.queryByTestId('char-menu')).toBeNull();
  });

  it('Q19: Up/Down move through the optimizer results and Enter compares the highlighted one', async () => {
    const gd = bundledGameData();
    await renderApp();
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 60, seed: 21, levels: 'max' }));
      useUi.getState().go('optimizer', { characterId: 'haru' });
    });
    await userEvent.click(within(await screen.findByTestId('opt-set-mode')).getByRole('button', { name: 'Any sets' }));
    await userEvent.click(await screen.findByTestId('opt-run'));
    await screen.findAllByTestId('result-card', {}, { timeout: 20000 });
    const box = screen.getByTestId('opt-results-kb');
    box.focus();
    // 5.0.137: the first row is already selected after a run, so one ArrowDown reaches row 1.
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe('0');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.querySelectorAll('.kb-on')).toHaveLength(1);
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe('1');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe('0');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(useUi.getState().page).toBe('compare');
    expect(useUi.getState().compare?.right).toBe('result:0');
  }, 40000);

  it('Q1: Relics filters are remembered and "Reset this page" clears them', async () => {
    localStorage.removeItem('czno.relics.text');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-relics'));
    const search = (await screen.findByPlaceholderText(/search/i)) as HTMLInputElement;
    await userEvent.type(search, 'crit');
    expect(localStorage.getItem('czno.relics.text')).toBe('"crit"');
    cleanup();
    useApp.setState({ status: 'loading' });
    useUi.setState({ page: 'dashboard' });
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-relics'));
    expect(((await screen.findByPlaceholderText(/search/i)) as HTMLInputElement).value).toBe('crit');
    const { resetCurrentPage } = await import('@/ui/pagePrefs');
    act(() => resetCurrentPage());
    await waitFor(() => expect(((screen.getByPlaceholderText(/search/i)) as HTMLInputElement).value).toBe(''));
    localStorage.removeItem('czno.relics.text');
  });

  it('Q1: bad remembered Relics values are ignored instead of crashing the page', async () => {
    localStorage.setItem('czno.relics.text', '12');
    localStorage.setItem('czno.relics.world', '{"a":1}');
    localStorage.setItem('czno.relics.slot', '"nonsense"');
    localStorage.setItem('czno.relics.section', '7');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-relics'));
    expect(((await screen.findByPlaceholderText(/search/i)) as HTMLInputElement).value).toBe('');
    for (const k of ['text', 'world', 'slot', 'section']) localStorage.removeItem(`czno.relics.${k}`);
  });
});
