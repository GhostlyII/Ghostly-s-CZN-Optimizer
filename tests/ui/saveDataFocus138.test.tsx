// @vitest-environment jsdom
// 5.0.138 Phase 1b: the Save Data focus cards in the Relics compare panel and the Suggested relics wording.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { kitOf, mainCard } from '@/domain/relics/kit';
import { damagingFocusCards } from '@/domain/relics/saveDataFocus';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
beforeEach(() => {
  localStorage.clear();
  clearRelicAdvisorCache();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('Relics compare: the Save Data focus card', () => {
  it('with no saved card choice the card is the first damaging focus card, and the picker marks the focus cards', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), relic('eq_pub_031').name);
    await user.click(document.querySelector('[data-testid="relic-compare-eq_pub_031"]') as HTMLElement);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'tressa');
    // Tressa's main card is not her Save Data card
    expect(mainCard(kitOf('tressa'))!.name).not.toBe('Shadow Dagger');
    expect(damagingFocusCards('tressa')[0].name).toBe('Shadow Dagger');
    expect(screen.getByTestId('relic-damage-card').textContent).toBe('Shadow Dagger');
    await user.click(screen.getByTestId('relic-damage-change-card'));
    const picker = screen.getByTestId('relic-card-picker');
    const focusOption = within(picker).getByTestId(`relic-card-option-${damagingFocusCards('tressa')[0].id}`).closest('.card-picker-item') as HTMLElement;
    expect(within(focusOption).getByTestId('relic-card-focus')).toHaveTextContent('Game Save Data focus');
    expect(within(picker).getAllByTestId('relic-card-focus')).toHaveLength(1);
  });
});

describe('Suggested relics wording', () => {
  it('names the cards the game\'s Save Data builds around for a damage dealer', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="tressa" />);
    expect(screen.queryByTestId('relic-advisor-focus')).toBeNull(); // inside the How these are picked pop-up until it opens
    await user.click(screen.getByTestId('relic-advisor-how'));
    expect(screen.getByTestId('relic-advisor-focus')).toHaveTextContent("Estimates use the game's Save Data cards for Tressa (Shadow Dagger).");
  });
});
