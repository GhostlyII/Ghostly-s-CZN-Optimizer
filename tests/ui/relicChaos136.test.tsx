// @vitest-environment jsdom
// 5.0.136: the shared Chaos world choice for Suggested relics (advisor, Dashboard widget, Relics page).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch, searchOptionLabels, searchOptionValues, searchValue } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { clearRelicAdvisorCache, relicPicksByPiece } from '@/domain/relics/advisor';
import { CHAOS_WORLDS_NEWEST_FIRST, chaosWorldName, chaosWorldNumber, NEWEST_CHAOS, newestChaosName, relicData } from '@/domain/relics/relics';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { SuggestedRelicsWidget } from '@/ui/components/DashboardExtras';
import { RelicsPage } from '@/ui/pages/RelicsPage';

const gd = bundledGameData();
beforeEach(() => {
  localStorage.clear();
  clearRelicAdvisorCache();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => cleanup());
// Source badges live in each relic's pop-over now (no global fold): open the first pick's pop-over to read one.
const openFirstPop = () => { fireEvent.click(screen.getByTestId('advisor-pick-open-armor')); };

describe('Chaos world choice for Suggested relics', () => {
  it('the advisor select lists the newest first, the other worlds newest to oldest, and All Chaos worlds last; it opens on the newest', async () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    const select = screen.getByTestId('relic-advisor-chaos');
    expect(searchValue(select)).toBe('newest');
    const labels = await searchOptionLabels(select);
    const values = await searchOptionValues(select);
    expect(labels[0]).toBe(`${newestChaosName()} (newest)`);
    expect(labels[labels.length - 1]).toBe('All Chaos worlds');
    const middle = values.slice(1, -1);
    expect(middle).toEqual(CHAOS_WORLDS_NEWEST_FIRST.filter((w) => w !== NEWEST_CHAOS));
    const nums = middle.map(chaosWorldNumber);
    for (let i = 1; i < nums.length; i++) expect(nums[i]).toBeLessThan(nums[i - 1]);
  });

  it('picking an older world stores it and every source badge reads that world or General; picking the newest stores "newest"', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    await pickSearch(screen.getByTestId('relic-advisor-chaos'), 'chaos_03');
    expect(useApp.getState().account.settings.relicChaos).toBe('chaos_03');
    screen.queryAllByTestId('advisor-source').forEach((b) => expect(b).not.toBeVisible()); // badges are only in the closed disclosures and the pop-overs
    for (const slot of ['weapon', 'armor', 'accessory']) {
      const open = screen.queryByTestId(`advisor-pick-open-${slot}`);
      if (!open) continue;
      await user.click(open);
      const b = within(screen.getByTestId('relic-pop')).getByTestId('advisor-source');
      expect([chaosWorldName('chaos_03'), 'General']).toContain(b.textContent);
      await user.keyboard('{Escape}');
    }
    openFirstPop();
    const badges = screen.getAllByTestId('advisor-source');
    expect(badges.length).toBeGreaterThan(0);
    for (const b of badges) expect([chaosWorldName('chaos_03'), 'General']).toContain(b.textContent);
    await pickSearch(screen.getByTestId('relic-advisor-chaos'), 'newest');
    expect(useApp.getState().account.settings.relicChaos).toBe('newest');
  });

  it('the Dashboard widget shares the choice with the advisor', async () => {
    const user = userEvent.setup();
    const ross = gd.characterById.rossweisse!;
    render(
      <>
        <SuggestedRelicsPanel characterId="rossweisse" />
        <SuggestedRelicsWidget characters={[ross]} />
      </>,
    );
    expect(screen.getByTestId('dash-relics')).toHaveTextContent('Suggested relics');
    await pickSearch(screen.getByTestId('relic-advisor-chaos'), 'all');
    expect(searchValue(screen.getByTestId('dash-relic-chaos'))).toBe('all');
    await pickSearch(screen.getByTestId('dash-relic-chaos'), 'chaos_05');
    expect(searchValue(screen.getByTestId('relic-advisor-chaos'))).toBe('chaos_05');
    expect(useApp.getState().account.settings.relicChaos).toBe('chaos_05');
  });

  it('uses the browsed world for card and list picks and the roster chip, preserving the advisor choice', async () => {
    const account = emptyAccount();
    account.settings.relicChaos = 'chaos_10';
    account.characters.nine = { ...defaultCharacterState(gd, 'nine'), owned: true };
    act(() => useApp.setState({ account }));
    render(<RelicsPage />);
    const world = screen.getByTestId('relic-world');
    await pickSearch(world, 'chaos_07');
    const roster = screen.getByTestId('relic-roster-filter');
    expect(roster.title).toContain('Burning Life + General');
    for (const mode of ['Cards', 'List']) {
      fireEvent.click(within(screen.getByTestId('relic-view')).getByText(mode));
      // 2026-12-12: the footer texts are gone from cards and rows; the roster filter still follows the browsed world.
      expect(screen.queryByTestId('relic-fits')).toBeNull();
      fireEvent.click(roster);
      const pick = screen.getByTestId('relic-eq_g02_010');
      expect(pick).toBeInTheDocument();
      expect(within(pick).queryByTestId('relic-fits')).toBeNull();
      fireEvent.click(roster);
    }
    for (const fallback of ['general', '']) {
      await pickSearch(world, fallback);
      expect(roster.title).toContain('Celestial Bulwark + General');
    }
    expect(useApp.getState().account.settings.relicChaos).toBe('chaos_10');
  });

  it('the Relics page lists its world filter newest first, and with All Chaos worlds an older world piece is listed (no Suggested-for footer any more)', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateSettings({ relicChaos: 'all' }));
    render(<RelicsPage />);
    const worldBox = screen.getByTestId('relic-world');
    const worldLabels = await searchOptionLabels(worldBox);
    expect(worldLabels.slice(0, 2)).toEqual(['All Chaos worlds', 'General (not tied to one world)']);
    expect((await searchOptionValues(worldBox)).slice(2)).toEqual(CHAOS_WORLDS_NEWEST_FIRST);
    expect(worldLabels[2]).toBe('Celestial Bulwark');
    await userEvent.keyboard('{Escape}');
    // a picked piece that is not in the newest world
    const picks = relicPicksByPiece((id) => gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, { chaos: 'all' });
    const older = relicData.items.find((i) => picks.has(i.id) && (i.chaosWorlds ?? []).length > 0 && !(i.chaosWorlds ?? []).includes(NEWEST_CHAOS!))!;
    expect(older).toBeTruthy();
    await pickSearch(screen.getByTestId('relic-world'), older.chaosWorlds![0]);
    await user.type(screen.getByTestId('relic-search'), older.name);
    const card = screen.getAllByTestId(`relic-${older.id}`)[0];
    expect(card).toBeInTheDocument();
    expect(within(card).queryByTestId('relic-fits')).toBeNull();
  });
});
