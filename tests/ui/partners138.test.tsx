// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PartnersPage } from '@/ui/pages/PartnersPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';

// 5.0.138: bigger portraits in the Partners list (rows and grouped rows) and a bigger "Equipped on" avatar.
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(async () => {
  localStorage.removeItem('czno.partnersView');
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'partners', characterId: null, toasts: [], confirmReq: null }, true);
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

const add = (id: string) => {
  let out = '';
  act(() => {
    out = useApp.getState().addPartner(id, {});
  });
  return out;
};
const widthOf = (el: HTMLElement) => el.style.width;

describe('Partners list sizes (5.0.138)', () => {
  it('a single partner row has a 64 px portrait (the height of the progression block), and the "Equipped on" character avatar is 32 px', () => {
    const id = add('ivy');
    act(() => useApp.getState().updateCharacter('renoa', { owned: true }));
    act(() => useApp.getState().equipPartner('renoa', id));
    render(<PartnersPage />);
    const row = screen.getByTestId('partner-row');
    expect(widthOf(within(row).getByTestId('partner-avatar'))).toBe('64px');
    expect(within(row).getByTestId('partner-avatar').style.height).toBe('64px');
    const holder = within(row).getByTestId('partner-holder-link').querySelector('.avatar') as HTMLElement;
    expect(holder.style.width).toBe('32px');
  });

  it('a grouped row keeps its 40 px portrait for now, and its opened copies get the list size', async () => {
    const user = userEvent.setup();
    add('kiara');
    add('kiara');
    render(<PartnersPage />);
    const group = screen.getByTestId('partner-group');
    expect(widthOf(within(group).getByTestId('partner-avatar'))).toBe('40px');
    await user.click(screen.getByTestId('group-toggle-kiara'));
    for (const row of screen.getAllByTestId('partner-row')) expect(widthOf(within(row).getByTestId('partner-avatar'))).toBe('64px');
  });

  it('the grid view keeps its larger portrait, so it is never smaller than the list', () => {
    add('kiara');
    localStorage.setItem('czno.partnersView', 'grid');
    render(<PartnersPage />);
    const card = screen.getByTestId('partner-card');
    expect(parseInt(widthOf(within(card).getByTestId('partner-avatar')), 10)).toBeGreaterThanOrEqual(64);
  });
});
