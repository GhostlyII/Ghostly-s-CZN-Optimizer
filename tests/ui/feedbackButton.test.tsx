// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App, FEEDBACK_URL } from '@/ui/App';
import { KOFI_URL, OFFICIAL_URL } from '@/ui/links';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { MemoryStorageAdapter } from '@/persistence/adapters';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { czno?: unknown }).czno;
});

describe('Feedback button (the owner, 2026-11-28)', () => {
  it("opens the owner's Google Form from the sidebar in the browser build", async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    useUi.setState({ page: 'dashboard' });
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<App />);
    await screen.findByTestId('page-dashboard');
    fireEvent.click(screen.getByTestId('open-feedback'));
    expect(FEEDBACK_URL).toBe('https://forms.gle/KbkFSWVoagEbCZoLA');
    expect(open).toHaveBeenCalledWith(FEEDBACK_URL, '_blank', 'noopener');
  });

  it('has a Support on Ko-fi button (browser tab) and a free-software notice in Settings with the official page', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    useUi.setState({ page: 'settings' });
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<App />);
    await screen.findByTestId('page-settings');
    expect(KOFI_URL).toBe('https://ko-fi.com/O6R62BJC3E');
    expect(OFFICIAL_URL).toBe('https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer');
    fireEvent.click(screen.getByTestId('open-kofi'));
    expect(open).toHaveBeenCalledWith(KOFI_URL, '_blank', 'noopener');
    expect(screen.getByTestId('free-notice')).toHaveTextContent(/If you paid for it, you were scammed/);
    fireEvent.click(screen.getByTestId('open-official'));
    expect(open).toHaveBeenCalledWith(OFFICIAL_URL, '_blank', 'noopener');
    fireEvent.click(screen.getByTestId('settings-kofi'));
    expect(open).toHaveBeenLastCalledWith(KOFI_URL, '_blank', 'noopener');
  });

  it('opens it through the desktop bridge in the desktop app', async () => {
    const openExternal = vi.fn(async () => {});
    useUi.setState({ page: 'dashboard' });
    await useApp.getState().init(new MemoryStorageAdapter());
    render(<App />);
    await screen.findByTestId('page-dashboard');
    // The bridge is set after start-up, so only the click goes through it.
    window.czno = { app: { openExternal } } as unknown as NonNullable<Window['czno']>;
    fireEvent.click(screen.getByTestId('open-feedback'));
    expect(openExternal).toHaveBeenCalledWith(FEEDBACK_URL);
  });
});
