// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/ui/App';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { ESC_SKIP_WINDOW_MS, isEscSkip, readTourDone, readTourPending, shouldAutoStartTour, TOUR_STEPS, useTour } from '@/ui/tour';
import { TutorialTour } from '@/ui/components/TutorialTour';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  localStorage.clear();
  act(() => useTour.setState({ open: false, step: 0 }));
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('5.0.134 first-run tutorial', () => {
  it('has 8 steps in the order a new player needs them', () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(['welcome', 'import', 'inventory', 'assessment', 'characters', 'optimizer', 'dashboard', 'finish']);
    expect(TOUR_STEPS[0].page).toBeUndefined();
    expect(TOUR_STEPS.at(-1)!.body).toMatch(/Quick Search \(Ctrl\+K\) or Settings/);
  });

  it('starts by itself only on a first start of the desktop app or the web build', () => {
    const base = { desktop: true, web: false, smoke: false, existingUser: false, done: false, fragments: 0 };
    expect(shouldAutoStartTour(base)).toBe(true);
    expect(shouldAutoStartTour({ ...base, desktop: false, web: true })).toBe(true);
    // a plain browser run of the dev server, a test or a render script: no overlay
    expect(shouldAutoStartTour({ ...base, desktop: false })).toBe(false);
    expect(shouldAutoStartTour({ ...base, smoke: true })).toBe(false);
    expect(shouldAutoStartTour({ ...base, existingUser: true })).toBe(false);
    expect(shouldAutoStartTour({ ...base, done: true })).toBe(false);
    expect(shouldAutoStartTour({ ...base, fragments: 3 })).toBe(false);
  });

  it('skips on three quick Esc presses, not on one or on slow ones', () => {
    expect(isEscSkip([0])).toBe(false);
    expect(isEscSkip([0, 400])).toBe(false);
    expect(isEscSkip([0, 400, 800])).toBe(true);
    expect(isEscSkip([0, 400, ESC_SKIP_WINDOW_MS + 1])).toBe(false);
    render(<TutorialTour />);
    act(() => useTour.getState().start());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('tour')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(readTourDone()).toBe(true);
  });

  it('walks the pages with Next / Back, shows the empty-inventory text, and Finish ends it', () => {
    render(<TutorialTour />);
    act(() => useTour.getState().start());
    expect(screen.getByTestId('tour-step-welcome')).toBeInTheDocument();
    expect(screen.getByTestId('tour-next')).toHaveTextContent('Start the tour');
    fireEvent.click(screen.getByTestId('tour-next'));
    expect(useUi.getState().page).toBe('import');
    expect(screen.getByTestId('tour-count')).toHaveTextContent('Step 2 of 8');
    fireEvent.click(screen.getByTestId('tour-next'));
    expect(useUi.getState().page).toBe('inventory');
    expect(screen.getByTestId('tour-step-inventory')).toHaveTextContent(/Your fragments appear here/);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByTestId('tour-step-import')).toBeInTheDocument();
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByTestId('tour-next'));
    expect(screen.getByTestId('tour-step-finish')).toBeInTheDocument();
    expect(screen.getByTestId('tour-next')).toHaveTextContent('Finish');
    fireEvent.click(screen.getByTestId('tour-next'));
    expect(screen.queryByTestId('tour')).toBeNull();
  });

  it('ignores the second click in a double-click on Next or Back', () => {
    render(<TutorialTour />);
    act(() => useTour.getState().start());
    fireEvent.click(screen.getByTestId('tour-next'), { detail: 1 });
    fireEvent.click(screen.getByTestId('tour-next'), { detail: 2 });
    expect(screen.getByTestId('tour-step-import')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tour-next'), { detail: 1 });
    expect(screen.getByTestId('tour-step-inventory')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tour-back'), { detail: 1 });
    fireEvent.click(screen.getByTestId('tour-back'), { detail: 2 });
    expect(screen.getByTestId('tour-step-import')).toBeInTheDocument();
  });

  it('Skip tutorial ends it at once; Restart Tutorial is in Quick Search and Settings', async () => {
    useUi.setState({ page: 'settings' });
    render(<App />);
    await screen.findByTestId('page-settings');
    // The browser build never starts the tour by itself.
    expect(screen.queryByTestId('tour')).toBeNull();
    fireEvent.click(screen.getByTestId('settings-restart-tour'));
    expect(await screen.findByTestId('tour-step-welcome')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tour-skip'));
    expect(screen.queryByTestId('tour')).toBeNull();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByPlaceholderText(/Go to a page or character/);
    fireEvent.change(input, { target: { value: 'restart tut' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByTestId('tour-step-welcome')).toBeInTheDocument();
  });
  it('first-run tour is mandatory: no Skip, Esc x3 does nothing; a restarted tour can be skipped (Release 1.0, the owner)', () => {
    render(<TutorialTour />);
    act(() => useTour.getState().start({ mandatory: true }));
    expect(screen.getByTestId('tour-step-welcome')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-skip')).toBeNull();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('tour-step-welcome')).toBeInTheDocument();
    act(() => useTour.getState().end());
    act(() => useTour.getState().start());
    expect(screen.getByTestId('tour-skip')).toBeInTheDocument();
    act(() => useTour.getState().end());
  });
});

describe('Pre-1.0 tutorial fixes', () => {
  it('an interrupted mandatory first run stays pending and starts again', () => {
    const base = { desktop: true, web: false, smoke: false, existingUser: true, done: false, fragments: 0 };
    expect(shouldAutoStartTour(base)).toBe(false);
    act(() => useTour.getState().start({ mandatory: true }));
    expect(readTourPending()).toBe(true);
    expect(shouldAutoStartTour({ ...base, pending: readTourPending() })).toBe(true);
    act(() => useTour.getState().end());
    expect(readTourPending()).toBe(false);
    expect(shouldAutoStartTour({ ...base, done: readTourDone(), pending: readTourPending() })).toBe(false);
  });

  it('keeps Tab inside the bubble and ignores Space on the page behind it', () => {
    const outside = document.createElement('button');
    let clicked = 0;
    outside.onclick = () => clicked++;
    document.body.appendChild(outside);
    render(<TutorialTour />);
    act(() => useTour.getState().start({ mandatory: true }));
    act(() => useTour.getState().next());
    const next = screen.getByTestId('tour-next');
    next.focus();
    fireEvent.keyDown(next, { key: 'Tab' });
    expect(screen.getByTestId('tour').contains(document.activeElement)).toBe(true);
    outside.focus();
    fireEvent.keyDown(outside, { key: ' ' });
    expect(screen.getByTestId('tour').contains(document.activeElement)).toBe(true);
    expect(clicked).toBe(0);
    act(() => useTour.getState().end());
    outside.remove();
  });
});
