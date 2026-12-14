// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, buildRoleOf, clearRelicAdvisorCache, judgeRelic } from '@/domain/relics/advisor';
import { PEAK_AP, kitOf } from '@/domain/relics/kit';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicPopover } from '@/ui/components/RelicPopover';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

// 2026-12-12 (the owner, items 9-10): the Relics compare tray starts at the same peak AP as Suggested relics, and the pop-over has "Show the math".
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;

beforeEach(() => {
  localStorage.clear();
  clearRelicAdvisorCache();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('compare tray AP', () => {
  it('an X-cost card starts at PEAK_AP (the same number Suggested relics counts), and the AP input still changes it', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.type(screen.getByTestId('relic-search'), relic('eq_pub_036').name);
    const btn = document.querySelector('[data-testid="relic-compare-eq_pub_036"]') as HTMLElement | null;
    expect(btn).not.toBeNull();
    await user.click(btn!);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'rossweisse');
    // Flicker Blade (Unbound) is the X-cost epiphany (5) of Flicker Blade.
    const base = kitOf('rossweisse').find((c) => c.name === 'Flicker Blade' && c.role !== 'epiphany')!;
    await user.click(screen.getByTestId('relic-damage-change-card'));
    await user.click(screen.getByTestId(`relic-card-option-${base.id}`));
    await user.click(screen.getByTestId('relic-damage-epiphany-5'));
    const ap = screen.getByTestId('relic-damage-ap') as HTMLInputElement;
    expect(Number(ap.value)).toBe(PEAK_AP);
    await user.clear(ap);
    await user.type(ap, '4');
    expect(Number((screen.getByTestId('relic-damage-ap') as HTMLInputElement).value)).toBe(4);
    // Show the math states the inputs.
    await user.click(screen.getByTestId('relic-damage-math-toggle'));
    // Changed 2026-12-12 (the owner, item 4): was /Crit Chance .*AP counted 4 \(default 9/. The compared pieces have no crit effect, so Crit Chance is no longer listed; the AP row stays (X-cost card).
    const inputs = screen.getByTestId('relic-damage-inputs').textContent ?? '';
    expect(inputs).toMatch(/Action Points spent: 4 for X-cost cards/);
    expect(inputs).not.toMatch(/Crit Chance/);
  });
});

describe('pop-over "Show the math"', () => {
  it('lists the relevant crit, AP and stack inputs and a single hit change', async () => {
    const user = userEvent.setup();
    const c = advisorCharacter('rossweisse', gd.gameTables?.growthGuide?.rossweisse?.validSubstats ?? null, buildRoleOf(gd, null, 'rossweisse'), null)!;
    const v = judgeRelic(relic('eq_ds05_007'), c);
    render(<RelicPopover verdict={v} chaos="all" characterName="Rossweisse" trigger={<span>open</span>} />);
    await user.click(screen.getByText('open'));
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).queryByTestId('relic-pop-math')).toBeNull();
    await user.click(within(pop).getByTestId('relic-pop-math-toggle'));
    const math = within(pop).getByTestId('relic-pop-math').textContent ?? '';
    // Changed 2026-12-12 (the owner, item 4): was one "Inputs: Crit Chance ...; AP counted 9 (...); stacks counted ...; card ...; generic build: ..." sentence plus "X adds ..." and "X: about +N% damage per ... hit (...)" lines.
    // Now "label: value" rows; this piece is a stacking Crit DMG effect on an X-cost card, so Crit, AP and stacks all stay.
    expect(math).toMatch(/Card: Flicker Blade \(Unbound\)/);
    expect(math).toMatch(/Crit Chance: \d+\.\d%/);
    expect(math).toMatch(/Crit DMG: \d+%/);
    expect(math).toMatch(/Action Points spent: 9 for X-cost cards/);
    expect(math).toMatch(/Stacks: 10/);
    // Changed round 3b: was "Measured on: generic build: 50% Crit Chance, 200% Crit Damage"; Crit Chance / Crit DMG are already rows above, so the subtitle does not repeat them.
    expect(math).toMatch(/Measured on: a generic build(?!:)/);
    expect(math).toMatch(/Hit with the piece: ~[\d,]+ → ~[\d,]+ \(\+[\d,]+\)$/);
    // The restating line and the estimate sentence are gone from the math.
    expect(math).not.toMatch(/adds \+3%/);
    expect(math).not.toMatch(/damage per Flicker Blade/);
  });
});
