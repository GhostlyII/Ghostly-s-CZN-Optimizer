// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildRank } from '@/domain/calc/buildRank';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { resetProfilesStore } from '@/state/profilesStore';
import { useUi } from '@/state/ui';
import { readFileSync } from 'node:fs';
import { rankBaseline, resetRankBaseline, saveRankSnapshot } from '@/ui/pagePrefs';

const gd = bundledGameData();

// ---- U1: the showcase picture follows the request it was made for ----
const renders: { id: string; resolve: (u: string) => void; reject: (e: Error) => void }[] = [];
vi.mock('@/ui/showcase', async (orig) => {
  const real = await orig<typeof import('@/ui/showcase')>();
  return { ...real, renderShowcase: vi.fn((input: { character: { id: string } }) => new Promise<string>((resolve, reject) => renders.push({ id: input.character.id, resolve, reject }))) };
});

describe('U1 showcase picture lags behind a quick switch', () => {
  afterEach(cleanup);
  it('ignores a slow first render after a switch, and is only current once the new render is done', async () => {
    const { useShowcaseImage } = await import('@/ui/components/ShowcaseDialog');
    renders.length = 0;
    act(() => useApp.setState({ gd, account: emptyAccount() }));
    const { result, rerender } = renderHook(({ id }) => useShowcaseImage(id, 'dark', 'class'), { initialProps: { id: 'beryl' } });
    expect(result.current.current).toBe(false);
    const first = renders.at(-1)!;
    rerender({ id: 'olga' });
    const second = renders.at(-1)!;
    expect(second).not.toBe(first);
    expect(result.current.current).toBe(false);
    // the slow Beryl render finishes after the switch: it must not become the picture
    await act(async () => first.resolve('data:beryl'));
    expect(result.current.url).toBeNull();
    expect(result.current.current).toBe(false);
    await act(async () => second.resolve('data:olga'));
    expect(result.current.url).toBe('data:olga');
    expect(result.current.current).toBe(true);
    // a switch back keeps the old picture on screen but not "current" until the render is done
    rerender({ id: 'beryl' });
    expect(result.current.url).toBe('data:olga');
    expect(result.current.current).toBe(false);
  });

  it('the list view has a Showcase PNG button that opens the dialog; Save PNG there waits for the render, then exports the name and picture', async () => {
    const { CharacterListView } = await import('@/ui/components/CharacterListView');
    renders.length = 0;
    const savePng = vi.fn(async () => ({ canceled: false, path: 'x.png' }));
    (window as unknown as { czno: unknown }).czno = { files: { savePng } };
    try {
      localStorage.clear();
      act(() => useApp.setState({ gd, account: emptyAccount() }));
      const ids = gd.characters.slice(0, 2).map((c) => c.id);
      render(<CharacterListView characters={gd.characters} ranks={new Map<string, BuildRank>()} onOpen={() => undefined} />);
      fireEvent.click(screen.getByTestId(`char-row-${ids[1]}`));
      expect(screen.queryByRole('button', { name: /^Save PNG/ })).toBeNull(); // no Save PNG in the list view itself
      fireEvent.click(screen.getByRole('button', { name: /Showcase PNG/ }));
      const save = () => screen.getByTestId('showcase-save');
      expect(save()).toBeDisabled(); // nothing rendered yet
      await act(async () => renders.filter((r) => r.id === ids[1]).forEach((r) => r.resolve('data:second')));
      await waitFor(() => expect(save()).not.toBeDisabled());
      await act(async () => fireEvent.click(save()));
      expect(savePng).toHaveBeenCalledWith(`${gd.characterById[ids[1]].name} build.png`, 'data:second');
    } finally {
      delete (window as unknown as { czno?: unknown }).czno;
    }
  });
});

describe('U1 failed render', () => {
  afterEach(cleanup);
  it('leaves Save PNG in the Showcase dialog disabled after a render that rejects, and shows the error', async () => {
    const { CharacterListView } = await import('@/ui/components/CharacterListView');
    renders.length = 0;
    const savePng = vi.fn(async () => ({ canceled: false, path: 'x.png' }));
    (window as unknown as { czno: unknown }).czno = { files: { savePng } };
    try {
      localStorage.clear();
      act(() => useApp.setState({ gd, account: emptyAccount() }));
      const ids = gd.characters.slice(0, 2).map((c) => c.id);
      render(<CharacterListView characters={gd.characters} ranks={new Map<string, BuildRank>()} onOpen={() => undefined} />);
      fireEvent.click(screen.getByTestId(`char-row-${ids[1]}`));
      fireEvent.click(screen.getByRole('button', { name: /Showcase PNG/ }));
      await act(async () => renders.filter((r) => r.id === ids[1]).forEach((r) => r.reject(new Error('render failed'))));
      await waitFor(() => expect(screen.getAllByText(/render failed/).length).toBeGreaterThan(0));
      expect(screen.getByTestId('showcase-save')).toBeDisabled();
      expect(savePng).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { czno?: unknown }).czno;
    }
  });
});

// ---- U2: Escape and a click outside close the partner passive popover ----
describe('U2 partner passive popover', () => {
  afterEach(cleanup);
  it('opens under the button and closes with Escape and with a click outside', async () => {
    const { PartnerPassive } = await import('@/ui/components/CharacterListExtras');
    const { account: previous } = useApp.getState();
    const def = gd.partners[0];
    act(() => {
      useApp.setState({ account: emptyAccount() });
      const id = useApp.getState().addPartner(def.id);
      useApp.getState().updateCharacter('adelheid', { partnerInstanceId: id });
    });
    try {
      render(
        <div>
          <PartnerPassive characterId="adelheid" />
          <button>Elsewhere</button>
        </div>,
      );
      const user = userEvent.setup();
      const button = screen.getByRole('button', { name: 'Partner passive' });
      await user.click(button);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('region', { name: 'Partner passive' })).toHaveTextContent(def.passive.name);
      await user.keyboard('{Escape}');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      await user.click(button);
      await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
      expect(button).toHaveAttribute('aria-expanded', 'false');
    } finally {
      cleanup();
      act(() => useApp.setState({ account: previous }));
    }
  });
});

// ---- U4a: the dashboard baseline is per profile ----
describe('U4a rank baseline per profile', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRankBaseline();
  });
  it('keeps two profiles apart and shows no baseline for one without history', () => {
    saveRankSnapshot('main', { renoa: 80 });
    saveRankSnapshot('alt', { renoa: 20 });
    resetRankBaseline();
    expect(rankBaseline('main')?.ranks.renoa).toBe(80);
    expect(rankBaseline('alt')?.ranks.renoa).toBe(20);
    expect(rankBaseline('fresh')).toBeNull();
  });
  it('drops the old unscoped baseline instead of showing it for a new profile', () => {
    localStorage.setItem('czno.dashboardRanks', JSON.stringify({ at: '2026-11-01T00:00:00Z', ranks: { renoa: 50 } }));
    expect(rankBaseline('fresh')).toBeNull();
    expect(localStorage.getItem('czno.dashboardRanks')).toBeNull();
  });
});

// ---- U4b: one shared profile list ----
describe('U4b status-bar profile dot', () => {
  afterEach(() => {
    cleanup();
    delete (window as { czno?: unknown }).czno;
    resetProfilesStore();
  });
  it('updates at once when a profile is deleted from Profiles', async () => {
    const { ProfileName } = await import('@/ui/App');
    const { ProfilesPage } = await import('@/ui/pages/ProfilesPage');
    const state = {
      active: 'main',
      profiles: [
        { id: 'main', name: 'Main', createdAt: null, savedAt: null },
        { id: 'p1', name: 'Alt', createdAt: 'now', savedAt: null },
      ],
    };
    (window as { czno?: unknown }).czno = {
      profiles: {
        list: vi.fn(async () => JSON.parse(JSON.stringify(state))),
        remove: vi.fn(async (id: string) => {
          state.profiles = state.profiles.filter((p) => p.id !== id);
          return { ok: true as const };
        }),
      },
    };
    useUi.setState({ confirm: vi.fn(async () => true) });
    render(
      <>
        <ProfileName />
        <ProfilesPage />
      </>,
    );
    await screen.findByTestId('statusbar-profile');
    await screen.findByTestId('profile-p1');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Delete/ })));
    await waitFor(() => expect(screen.queryByTestId('statusbar-profile')).toBeNull());
  });
});

// ---- Grade marks ----
describe('tier stripe grades', () => {
  afterEach(cleanup);

  it.each(['dark', 'eye-saver', 'high-contrast'])('uses the same scalable tier grade in %s', async (theme) => {
    const { BuildRankBadge } = await import('@/ui/components/common');
    const rank = { rank: 'sss', label: 'SSS+', modifier: '+', percent: 117.89, perfectPercent: null, nextAt: null, unmet: [], zero: { missing: [] }, usefulRolls: null } as unknown as BuildRank;
    const { rerender } = render(<section data-theme={theme}><BuildRankBadge r={rank} height={22} showPercent /></section>);
    const badge = screen.getByTestId('build-rank').querySelector('.grade-mark');
    expect(badge).toHaveAttribute('data-grade', 'sss');
    expect(badge).toHaveTextContent('SSS+');
    expect(badge).toHaveStyle({ minHeight: '22px', fontSize: '16px' });
    expect(screen.getByTestId('build-rank')).toHaveTextContent('117.89%');
    rerender(<section data-theme={theme}><BuildRankBadge r={{ ...rank, rank: 'b', modifier: '-' }} /></section>);
    expect(screen.getByTestId('build-rank')).toHaveTextContent('B\u2212');
  });

  it('has distinct marks for every grade and double stripes for ZERO and WTF', async () => {
    const { GradeMark } = await import('@/ui/components/common');
    const tiers = ['zero', 'wtf', 'sss', 'ss', 's', 'a', 'b', 'c', 'd', 'e', 'f'] as const;
    const css = readFileSync('src/ui/styles/app.css', 'utf8');
    render(<>{tiers.map((rank) => <GradeMark key={rank} rank={rank} />)}</>);
    for (const tier of tiers) {
      expect(screen.getByText(tier.toUpperCase()).closest('.grade-mark')).toHaveAttribute('data-grade', tier);
      expect(css).toContain(`.grade-mark[data-grade='${tier}']`);
    }
    expect(css).toMatch(/\.grade-mark:is\(\[data-grade='zero'\], \[data-grade='wtf'\]\)::before\s*\{\s*border-inline-start: 4px double currentColor/);
  });
});
