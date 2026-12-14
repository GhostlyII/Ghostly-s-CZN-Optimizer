// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { CharactersPage } from '@/ui/pages/CharactersPage';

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
  await useApp.getState().init(new MemoryStorageAdapter());
  // The pop-up opens by itself only in the desktop app (or web build); pretend to be the desktop app after start-up.
  (window as unknown as { czno?: object }).czno = {};
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { czno?: object }).czno;
});

// Release 1.0 (the owner 2026-12-12): N1, the owned-characters pop-up on Characters, reusing the Teams roster picker.
describe('Which characters do you own?', () => {
  it('opens on a blank account with nothing owned, marks owned, and stays closed after Done', () => {
    const first = render(<CharactersPage />);
    expect(screen.getByTestId('owned-picker')).toBeInTheDocument();
    expect(screen.getByTestId('roster-count')).toHaveTextContent(/^0\//);
    const id = useApp.getState().gd.characters[0].id;
    fireEvent.click(screen.getByTestId(`roster-${id}`));
    expect(useApp.getState().account.characters[id]?.owned).toBe(true);
    fireEvent.click(screen.getByTestId('owned-picker-done'));
    expect(screen.queryByTestId('owned-picker')).toBeNull();
    first.unmount();
    act(() => useApp.getState().updateCharacter(id, { owned: false }));
    render(<CharactersPage />);
    expect(screen.queryByTestId('owned-picker')).toBeNull();
    fireEvent.click(screen.getByTestId('owned-picker-open'));
    expect(screen.getByTestId('owned-picker')).toBeInTheDocument();
  });
});
