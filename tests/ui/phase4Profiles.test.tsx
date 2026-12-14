// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { generateFragments } from '@/domain/inventory/sample';
import { bundledGameData } from '@/domain/gameData';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { App } from '@/ui/App';
import { ProfilesPage } from '@/ui/pages/ProfilesPage';
import { lastProfile, moveProfile, orderProfiles, rememberLastProfile, savedOrder, staleDays, summarizeAccount } from '@/ui/phase4/profileMeta';

const gd = bundledGameData();
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
afterEach(() => { cleanup(); delete (window as { czno?: unknown }).czno; localStorage.removeItem('czno.profileOrder'); localStorage.removeItem('czno.lastProfile'); });

type P = { id: string; name: string; createdAt: string | null; savedAt: string | null };
function fake(profiles: P[], active = 'main') {
  const state = { active, profiles };
  const api = {
    list: vi.fn(async () => JSON.parse(JSON.stringify(state))),
    create: vi.fn(async () => ({ ok: true as const, id: 'x' })),
    rename: vi.fn(async () => ({ ok: true as const })),
    switch: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async () => ({ ok: true as const })),
    setPicture: vi.fn(async (id: string, picture: { kind: 'character'; id: string } | null) => {
      const p = state.profiles.find((x) => x.id === id) as P & { picture?: unknown };
      if (picture) p.picture = picture;
      else delete p.picture;
      return { ok: true as const };
    }),
  };
  (window as { czno?: unknown }).czno = { profiles: api };
  return api;
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

describe('profile helpers', () => {
  it('PR12: orders and moves profiles, keeping unknown ones at the end', () => {
    const ps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(orderProfiles(ps, ['c', 'a']).map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(moveProfile(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveProfile(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
  });

  it('PR4/PR5: counts stale days and remembers the last profile', () => {
    expect(staleDays({ savedAt: daysAgo(27) })).toBe(27);
    expect(staleDays({ savedAt: null })).toBeNull();
    rememberLastProfile('p9');
    expect(lastProfile()).toBe('p9');
    expect(savedOrder()).toEqual([]);
  });

  it('PR1/PR9: summarises the open profile (fragments, roster, last sync, region)', () => {
    const acc = {
      inventory: [1, 2, 3] as never[],
      characters: { a: { owned: true }, b: { owned: false } } as never,
      partners: [1] as never[],
      importHistory: [{ id: 'x', at: '2026-11-01T00:00:00Z', fileName: 'Game sync (asia)', format: 'hub-czn', added: 1, updated: 0, skipped: 0, errors: 0 }],
      settings: { accountSyncIdentity: { account: '1', region: 'asia' } } as never,
    };
    expect(summarizeAccount(acc, 40)).toEqual({ fragments: 3, owned: 1, total: 40, partners: 1, lastSyncAt: '2026-11-01T00:00:00Z', region: 'asia' });
  });
});

describe('Profiles page improvements', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null, page: 'profiles' });
  });

  it('PR2/PR1/PR9/PR10: shows what the open profile holds', async () => {
    act(() => useApp.getState().addFragments(generateFragments(gd, { count: 7, seed: 1, levels: 'max' })));
    fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: daysAgo(0) }]);
    render(<ProfilesPage />);
    await screen.findByTestId('profile-main');
    expect(screen.getByTestId('sum-fragments')).toHaveTextContent('7');
    expect(screen.getByTestId('sum-roster')).toHaveTextContent(`/${gd.characters.length}`);
    expect(screen.getByTestId('profile-detail-main')).toHaveTextContent('7 fragments');
    expect(screen.getByTestId('sum-backup')).toBeTruthy();
  });

  it('PR7: replaces the long sentence with a per-profile / shared table', async () => {
    fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }]);
    render(<ProfilesPage />);
    await screen.findByTestId('profile-main');
    const t = screen.getByTestId('profile-scope');
    expect(t).toHaveTextContent('Kept per profile');
    expect(t).toHaveTextContent('Helper consents');
  });

  it('PR3: every card shows the accent colour (the owner 2026-12-03 / round 3 N5)', async () => {
    fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }, { id: 'p1', name: 'Alt', createdAt: null, savedAt: null }]);
    render(<ProfilesPage />);
    await screen.findByTestId('profile-p1');
    expect(screen.getByTestId('profile-colour-p1').style.background).toBe('var(--accent)');
    expect(screen.getByTestId('profile-colour-main').style.background).toBe('var(--accent)');
  });

  it('C4: a profile can take a character face and go back to the colour and initial', async () => {
    const api = fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }, { id: 'p1', name: 'Alt', createdAt: null, savedAt: null }]);
    render(<ProfilesPage />);
    await screen.findByTestId('profile-p1');
    expect(screen.getByTestId('profile-colour-p1')).toHaveTextContent('A');
    expect(screen.queryByTestId('profile-unpick-p1')).toBeNull();
    // C3 (5.0.2612): the button says "Change icon"
    expect(screen.getByTestId('profile-pick-p1')).toHaveTextContent('Change icon');
    expect(screen.getByTestId('profile-colour-p1').style.background).toBeTruthy();
    await userEvent.click(screen.getByTestId('profile-pick-p1'));
    const grid = await screen.findByTestId('face-grid');
    const face = within(grid).getByTestId('face-renoa');
    expect(face.querySelector('img')!.getAttribute('src')).toMatch(/^game\/faces\/\d+\.webp$/);
    await userEvent.click(face);
    expect(api.setPicture).toHaveBeenCalledWith('p1', { kind: 'character', id: 'renoa' });
    await waitFor(() => expect(screen.getByTestId('profile-colour-p1').querySelector('img')).toBeTruthy());
    // the picture has no coloured background; its thin ring follows the accent through CSS (round 3 N5), not a per-profile colour
    expect(screen.getByTestId('profile-colour-p1').style.background).toBe('');
    expect(screen.getByTestId('profile-colour-p1').style.getPropertyValue('--profile-ring')).toBe('');
    expect(screen.getByTestId('profile-colour-p1').className).toContain('has-face');
    await userEvent.click(await screen.findByTestId('profile-unpick-p1'));
    expect(api.setPicture).toHaveBeenLastCalledWith('p1', null);
    await waitFor(() => expect(screen.getByTestId('profile-colour-p1').querySelector('img')).toBeNull());
    expect(screen.getByTestId('profile-colour-p1')).toHaveTextContent('A');
  });

  it('PR4/PR8: flags an old profile and links Export to Import / Export', async () => {
    fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: daysAgo(0) }, { id: 'p1', name: 'Test', createdAt: null, savedAt: daysAgo(27) }]);
    render(<ProfilesPage />);
    expect(await screen.findByTestId('profile-stale-p1')).toHaveTextContent('27 days');
    await userEvent.click(screen.getByTestId('profile-export'));
    expect(useUi.getState().page).toBe('import');
  });

  it('PR6: the delete confirmation lists what is removed and still needs the name typed', async () => {
    const api = fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }, { id: 'p1', name: 'Alt', createdAt: null, savedAt: null }]);
    const confirm = vi.fn(async (_r: { body: string; typeToConfirm?: string }) => false);
    useUi.setState({ confirm });
    render(<ProfilesPage />);
    await screen.findByTestId('profile-p1');
    await userEvent.click(screen.getByRole('button', { name: /Delete/ }));
    expect(confirm.mock.calls[0][0].body).toMatch(/fragments, characters and settings, partners, saved builds, backups/);
    expect(confirm.mock.calls[0][0].body).toMatch(/saved first as a backup/);
    expect(confirm.mock.calls[0][0].typeToConfirm).toBe('Alt');
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('PR12: profiles move with the arrow buttons and the order is remembered', async () => {
    fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }, { id: 'p1', name: 'Alt', createdAt: null, savedAt: null }]);
    render(<ProfilesPage />);
    await screen.findByTestId('profile-p1');
    await userEvent.click(screen.getByTestId('profile-left-p1'));
    const ids = Array.from(document.querySelectorAll('.profile-card:not(.add)')).map((e) => e.getAttribute('data-testid'));
    expect(ids).toEqual(['profile-p1', 'profile-main']);
    expect(savedOrder()).toEqual(['p1', 'main']);
  });

  it('PR5: Ctrl+K offers to switch to another profile, the last one first', async () => {
    useUi.setState({ page: 'dashboard' });
    render(<App />);
    await screen.findByTestId('page-dashboard');
    const api = fake([{ id: 'main', name: 'Main', createdAt: null, savedAt: null }, { id: 'p1', name: 'Alt', createdAt: null, savedAt: null }, { id: 'p2', name: 'Other', createdAt: null, savedAt: null }]);
    rememberLastProfile('p2');
    const base = (window as { czno?: Record<string, unknown> }).czno!;
    const quiet = () => new Proxy(() => () => undefined, { get: (_t, k) => (k === 'then' ? undefined : quiet()), apply: () => undefined });
    (window as { czno?: unknown }).czno = new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : quiet()) });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByPlaceholderText('Go to a page or character…');
    await userEvent.type(input, 'Switch to profile');
    await waitFor(() => expect(document.querySelectorAll('.palette-item').length).toBe(2));
    const items = Array.from(document.querySelectorAll('.palette-item'));
    expect(items[0]).toHaveTextContent('Switch to profile: Other');
    expect(items[0]).toHaveTextContent('Last profile');
    expect(api.switch).not.toHaveBeenCalled();
    within(items[0] as HTMLElement);
  });
});
