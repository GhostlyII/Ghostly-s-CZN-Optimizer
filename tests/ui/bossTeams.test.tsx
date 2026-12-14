// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/ui/App';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { bossEntries } from '@/domain/teams/bosses';
import { pickSearch, searchOptionLabels } from '../helpers/searchSelect';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const heraldId = bossEntries().find((e) => e.name === 'Herald of Judgment')!.id;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(() => {
  localStorage.removeItem('czn.teams.boss');
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'dashboard', characterId: null, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
});
afterEach(() => {
  cleanup();
  localStorage.removeItem('czn.teams.boss');
});

async function openTeams() {
  await useApp.getState().init(new MemoryStorageAdapter());
  render(<App />);
  await screen.findByTestId('page-dashboard');
  act(() => {
    for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true });
  });
  await userEvent.click(screen.getByTestId('nav-account'));
  return screen.findByTestId('page-teams');
}

describe('Teams page: boss picker (TM1, TM12)', () => {
  it('lists the bosses with the current season first, and the manual chips stay as a fallback', async () => {
    const page = await openTeams();
    const picker = within(page).getByTestId('boss-picker');
    const cards = within(picker).getAllByRole('listitem');
    expect(cards.length).toBe(bossEntries().length);
    expect(cards[0]).toHaveTextContent('Celestial Bulwark');
    expect(cards[0]).toHaveTextContent('current');
    expect(within(page).getByTestId('weak-instinct')).toBeInTheDocument();
    expect(within(page).getByTestId('weak-all')).toBeInTheDocument();
  });

  it('filters by mode and season', async () => {
    const page = await openTeams();
    await userEvent.click(within(page).getByTestId('boss-mode-rift'));
    const cards = within(page).getAllByRole('listitem');
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) expect(c).toHaveTextContent('The Great Rift season 3');
    await userEvent.click(within(page).getByTestId('boss-mode-all'));
    await pickSearch(within(page).getByTestId('boss-season'), '2');
    // Season 2: its Chaos fights name the world (Burning Life), Full-Scale Offensive keeps the season.
    for (const c of within(page).getAllByRole('listitem')) expect(c).toHaveTextContent(/Burning Life|season 2/);
    const options = await searchOptionLabels(within(page).getByTestId('boss-season'));
    expect(options[0]).toBe('All Chaos worlds');
    expect(options).toContain('Celestial Bulwark (season 5, current)');
    expect(options).toContain('Burning Life (season 2)');
    // The plain search box is gone (the searchable dropdown replaced it); a mode with no boss in this world leaves the strip empty.
    await userEvent.click(within(page).getByTestId('boss-mode-rift'));
    expect(within(page).queryAllByRole('listitem')).toHaveLength(0);
    expect(within(page).getByText('No boss matches these filters.')).toBeInTheDocument();
  });

  it('picking a boss fills the weakness, shows the game text, and recommends teams with a why line (TM2, TM3)', async () => {
    const page = await openTeams();
    await userEvent.click(within(page).getByTestId(`boss-${heraldId}`));
    const panel = within(page).getByTestId('boss-panel');
    expect(panel).toHaveTextContent('Herald of Judgment');
    expect(within(panel).getByTestId('boss-weakness')).toHaveTextContent(/Instinct/);
    expect(within(panel).getByTestId('boss-weakness')).toHaveTextContent(/Justice/);
    expect(within(panel).getByTestId('boss-mechanics')).toHaveTextContent('Iniquity');
    expect(within(panel).getByTestId('boss-game-teams')).toHaveTextContent('Arabella, Olga, Mika');
    // The chips follow the boss.
    expect(within(page).getByTestId('weak-instinct')).toHaveClass('on');
    expect(within(page).getByTestId('weak-justice')).toHaveClass('on');
    expect(within(page).getByTestId('weak-passion')).not.toHaveClass('on');
    await userEvent.click(within(panel).getByTestId('boss-find'));
    const grid = await within(page).findByTestId('team-grid');
    expect(grid.querySelectorAll('[data-testid="team-pick"]').length).toBeGreaterThan(0);
    // Choosing a chip by hand drops the boss but keeps working.
    await userEvent.click(within(page).getByTestId('weak-passion'));
    expect(within(page).queryByTestId('boss-panel')).toBeNull();
  });

  it('saves a team for a boss, keeps it in the account, and removes it (TM4)', async () => {
    const page = await openTeams();
    await userEvent.click(within(page).getByTestId(`boss-${bossEntries().find((e) => e.name === 'Kentris')!.id}`));
    await userEvent.click(within(page).getByTestId('boss-find'));
    const picks = await within(page).findAllByTestId('team-pick');
    expect(picks[0].querySelector('[data-testid="team-why"]')).toHaveTextContent('Kentris');
    await userEvent.click(within(picks[0]).getByTestId('team-save'));
    const saved = within(page).getAllByTestId('saved-team');
    expect(saved).toHaveLength(1);
    expect(Object.values(useApp.getState().account.settings.bossTeams ?? {}).flat()).toHaveLength(1);
    expect(within(picks[0]).getByTestId('team-save')).toBeDisabled();
    await userEvent.click(within(saved[0]).getByTestId('saved-remove'));
    expect(within(page).queryAllByTestId('saved-team')).toHaveLength(0);
    expect(useApp.getState().account.settings.bossTeams).toEqual({});
  });

  it('remembers the last boss picked (TM11)', async () => {
    let page = await openTeams();
    await userEvent.click(within(page).getByTestId(`boss-${heraldId}`));
    expect(localStorage.getItem('czn.teams.boss')).toBe(heraldId);
    cleanup();
    useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    useUi.setState({ ...initialUi, page: 'dashboard' }, true);
    page = await openTeams();
    expect(within(page).getByTestId('boss-panel')).toHaveTextContent('Herald of Judgment');
    expect(within(page).getByTestId('weak-instinct')).toHaveClass('on');
  });
});

describe('Teams page: roster and hints (TM5, TM9)', () => {
  it('shows no build grade, gear % or "Geared only": every owned character counts (the owner, 2026-11-22)', async () => {
    const page = await openTeams();
    expect(within(page).queryAllByTestId(/^roster-grade-/)).toHaveLength(0);
    expect(within(page).queryByTestId('geared-only')).toBeNull();
    await userEvent.click(within(page).getByTestId('weak-instinct'));
    await userEvent.click(within(page).getByTestId('find-teams'));
    expect((await within(page).findAllByTestId('team-pick')).length).toBeGreaterThan(0);
    expect(within(page).queryAllByTestId('team-gear')).toHaveLength(0);
    expect(page.textContent).not.toMatch(/Gear ready/);
  });

  it('says why Find recommended teams is disabled', async () => {
    const page = await openTeams();
    expect(within(page).getByTestId('find-teams')).toBeDisabled();
    expect(within(page).getByTestId('find-hint')).toHaveTextContent('needs a weakness');
    act(() => {
      for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: false });
    });
    expect(within(page).getByTestId('find-hint')).toHaveTextContent('needs owned characters');
  });
});
