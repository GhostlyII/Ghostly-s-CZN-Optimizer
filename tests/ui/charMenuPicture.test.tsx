// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/ui/App';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';

function fakeDesktop(stored: Record<string, string>, withProfiles: boolean) {
  const czno = {
    files: { openImages: vi.fn(async () => ({ canceled: false, files: [{ name: 'me.png', dataUrl: 'data:image/png;base64,AAAA' }] })) },
    portraits: {
      set: vi.fn(async (id: string, url: string) => ((stored[id] = url), { ok: true })),
      remove: vi.fn(async (id: string) => void delete stored[id]),
      list: vi.fn(async () => ({ ...stored })),
    },
    profiles: withProfiles
      ? {
          list: vi.fn(async () => ({ active: 'p1', profiles: [{ id: 'p1', name: 'Main' }] })),
          setPicture: vi.fn(async () => ({ ok: true })),
        }
      : undefined,
  };
  (window as { czno?: unknown }).czno = czno;
  return czno;
}

/** Boots the app in the browser setup, then (optionally) pretends to be the desktop app and opens the first portrait's menu. */
async function openMenu(opts: { desktop?: boolean; profiles?: boolean; custom?: boolean } = {}) {
  const { desktop = true, profiles = true, custom = false } = opts;
  await useApp.getState().init(new MemoryStorageAdapter());
  render(<App />);
  await screen.findByTestId('page-dashboard');
  await userEvent.click(screen.getByTestId('nav-characters'));
  await screen.findByTestId('page-characters');
  const av = document.querySelector('[data-char-id]') as HTMLElement;
  const id = av.getAttribute('data-char-id')!;
  const stored: Record<string, string> = custom ? { [id]: 'data:image/png;base64,BBBB' } : {};
  const czno = desktop ? fakeDesktop(stored, profiles) : null;
  if (custom) await act(async () => useApp.getState().refreshPortraits());
  fireEvent.contextMenu(av);
  await screen.findByTestId('char-menu');
  return { id, czno, stored };
}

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
afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
  useApp.setState({ portraits: {} });
});

describe('Character right-click menu: picture commands', () => {
  it('without a custom picture: Change Picture and Use as Profile Picture only', async () => {
    await openMenu();
    expect(screen.getByTestId('char-menu-picture-change').textContent).toBe('Change Picture');
    expect(screen.getByTestId('char-menu-profile-picture')).toBeTruthy();
    expect(screen.queryByTestId('char-menu-picture-adjust')).toBeNull();
    expect(screen.queryByTestId('char-menu-picture-restore')).toBeNull();
  });

  it('outside the desktop app the picture commands are hidden', async () => {
    await openMenu({ desktop: false });
    expect(screen.getByTestId('char-menu-build')).toBeTruthy();
    expect(screen.queryByTestId('char-menu-picture-change')).toBeNull();
    expect(screen.queryByTestId('char-menu-profile-picture')).toBeNull();
  });

  it('Use as Profile Picture is hidden when profiles are unavailable', async () => {
    await openMenu({ profiles: false });
    expect(screen.getByTestId('char-menu-picture-change')).toBeTruthy();
    expect(screen.queryByTestId('char-menu-profile-picture')).toBeNull();
  });

  it('Change Picture runs the same chooser and save as the picture buttons', async () => {
    const { id, czno } = await openMenu();
    await userEvent.click(screen.getByTestId('char-menu-picture-change'));
    await waitFor(() => expect(czno!.portraits.set).toHaveBeenCalledWith(id, 'data:image/png;base64,AAAA'));
    await waitFor(() => expect(useApp.getState().portraits[id]).toBe('data:image/png;base64,AAAA'));
    // the position and zoom dialog opens straight away so the new picture can be framed
    expect(await screen.findByTestId('adjust-image-dialog')).toBeTruthy();
  });

  it('Use as Profile Picture sets the open profile to this character', async () => {
    const { id, czno } = await openMenu();
    await userEvent.click(screen.getByTestId('char-menu-profile-picture'));
    await waitFor(() => expect(czno!.profiles!.setPicture).toHaveBeenCalledWith('p1', { kind: 'character', id }));
  });

  it('with a custom picture: Adjust Picture and Restore Default Picture appear; End reaches the last one; Restore removes it', async () => {
    const { id, czno } = await openMenu({ custom: true });
    expect(screen.getByTestId('char-menu-picture-adjust').textContent).toBe('Adjust Picture');
    expect(screen.getByTestId('char-menu-picture-restore').textContent).toBe('Restore Default Picture');
    fireEvent.keyDown(window, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByTestId('char-menu-picture-restore'));
    await userEvent.click(screen.getByTestId('char-menu-picture-restore'));
    expect(czno!.portraits.remove).toHaveBeenCalledWith(id);
    await waitFor(() => expect(useApp.getState().portraits[id]).toBeUndefined());
  });

  it('Escape closes the menu', async () => {
    await openMenu({ custom: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('char-menu')).toBeNull();
  });

  it('Adjust Picture opens the Adjust image dialog for the clicked character', async () => {
    await openMenu({ custom: true });
    await userEvent.click(screen.getByTestId('char-menu-picture-adjust'));
    expect(await screen.findByTestId('adjust-image-dialog')).toBeTruthy();
    expect(screen.queryByTestId('char-menu')).toBeNull();
  });
});

it('uses Arrow, Home, End, Tab and Escape in the portrait menu', async () => {
  await openMenu({ desktop: false });
  const first = screen.getByTestId('char-menu-build');
  const items = screen.getAllByRole('menuitem');
  const last = items.at(-1)!;
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(items[1]).toHaveFocus();
  fireEvent.keyDown(items[1], { key: 'ArrowUp' });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'End' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Home' });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'Escape' });
  expect(screen.queryByTestId('char-menu')).toBeNull();
});
