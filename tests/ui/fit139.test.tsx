// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';
import { advisorCharacter, buildRoleOf } from '@/domain/relics/advisor';

// 5.0.139 (1.6): the "Better in some fights" fold, the "Fits if met" chip and the pop-over's "When it fits" section. The pool is forced to two weapons:
// Obsidian Sword (the pick, +12%) and Needle of the Severed Overseer (a Weakness piece, +40% when met).
const force = vi.hoisted(() => ({ pool: null as unknown[] | null }));
const actualRef = vi.hoisted(() => ({ fn: null as null | ((...a: never[]) => unknown) }));
vi.mock('@/domain/relics/advisor', async (orig) => {
  const actual = await orig<typeof import('@/domain/relics/advisor')>();
  actualRef.fn = actual.adviseRelics;
  return { ...actual, adviseRelics: (c: Parameters<typeof actual.adviseRelics>[0], o: Parameters<typeof actual.adviseRelics>[1] = {}) => actual.adviseRelics(c, force.pool ? { ...o, pool: force.pool as never } : o) };
});
import { emptyAccount } from '@/persistence/schema';
import { defaultCharacterState } from '@/domain/calc/stats';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { FIT_BADGE, FIT_LABEL } from '@/ui/components/RelicPopover';

const gd = bundledGameData();
const actualAdvise = (...a: Parameters<typeof import('@/domain/relics/advisor').adviseRelics>) => (actualRef.fn as unknown as typeof import('@/domain/relics/advisor').adviseRelics)(...a);
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
// Anika's default play style is a support one (GB-C11); these panels judge her on her Damage style.
const anikaOnDamage = () => { const a = emptyAccount(); a.characters.anika = { ...defaultCharacterState(gd, 'anika'), playStyle: 'damage' }; return a; };
beforeEach(() => {
  act(() => useApp.setState({ gd, account: anikaOnDamage() }));
  force.pool = [relic('eq_pub_006'), relic('eq_g05_003')];
});
afterEach(() => { cleanup(); force.pool = null; });
// Layout round 2026-12-03: no global fold; each slot has its own "Choices and conditions" disclosure (a details element) holding the alternatives and the situational rows.
const openSlot = (slot: string) => {
  const d = screen.getByTestId(`advisor-slot-choices-${slot}`) as HTMLDetailsElement;
  if (!d.open) fireEvent.click(d.querySelector('summary')!);
  return d;
};

describe('Relic advisor: "Fits if met" and "Better in some fights" (5.0.139)', () => {
  it('the new fit labels exist with their chip colours', () => {
    expect(FIT_LABEL.if).toBe('Fits if met');
    expect(FIT_LABEL.utility).toBe('Utility effect');
    expect(FIT_BADGE.if).toBe(FIT_BADGE.partial); // the amber family
    expect(FIT_BADGE.utility).toBe('muted');
  });

  it('shows the situational rows with the condition and both numbers, and the pop-over explains when it fits', async () => {
    render(<SuggestedRelicsPanel characterId="anika" />);
    const choices = screen.getByTestId('advisor-slot-choices-weapon') as HTMLDetailsElement;
    expect(choices.open).toBe(false);
    expect(screen.getByTestId('advisor-situational-weapon')).not.toBeVisible(); // hidden until the slot's disclosure opens
    openSlot('weapon');
    expect(screen.getByTestId('advisor-situational-weapon')).toBeVisible();
    const slot = screen.getByTestId('advisor-slot-weapon');
    expect(within(screen.getByTestId('advisor-pick-weapon')).getByText('Obsidian Sword')).toBeInTheDocument();
    // not an alternative
    expect(within(slot).queryByTestId('advisor-alternatives-weapon')).toBeNull();
    const fold = screen.getByTestId('advisor-situational-weapon');
    expect(fold).toHaveTextContent('Better in some fights (1)');
    const row = within(fold).getByTestId('advisor-situational-row');
    expect(within(row).getByText('Needle of the Severed Overseer')).toBeInTheDocument();
    expect(within(row).getByText('Fits if met')).toBeInTheDocument();
    expect(within(row).getByTestId('advisor-situational-line')).toHaveTextContent(/^Against enemies weak to \w+: about \+40.0% damage vs Obsidian Sword about \+12.0%$/);
    // the "How these are picked" pop-up now explains "Fits if met" itself; the relic pop-over below explains the badge for this relic
    await userEvent.click(screen.getByTestId('relic-advisor-how'));
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent('Not part of your build');
    expect(screen.getByTestId('relic-advisor-why')).toHaveTextContent(/Fits if met means the relic helps when its condition is met/);
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(row).getAllByRole('button')[0]);
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).getByTestId('relic-pop-why-label')).toHaveTextContent('When it fits');
    // the condition appears once, in the reason
    expect(within(pop).getByTestId('advisor-reason')).toHaveTextContent(/^Against enemies weak to \w+, .+ deal about 40% more damage\.$/);
    expect((pop.textContent ?? '').match(/weak to/g)).toHaveLength(1);
    expect(within(pop).getByTestId('advisor-if-met')).toHaveTextContent(/Measured on .+ \(generic build\)\. Obsidian Sword adds about \+12.0% damage in every fight: better when this is met\./);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('relic-pop')).toBeNull();
  });

  it('the slot disclosure is keyboard-reachable (a details element with a named summary) and holds the situational rows', () => {
    render(<SuggestedRelicsPanel characterId="anika" />);
    const fold = screen.getByTestId('advisor-slot-choices-weapon');
    expect(fold.tagName).toBe('DETAILS');
    const summary = fold.querySelector('summary')!;
    expect(summary).not.toBeNull();
    expect(summary).toHaveAttribute('aria-label', 'Weapon choices and conditions');
    expect(fold.contains(screen.getByTestId('advisor-situational-weapon'))).toBe(true);
  });

  it('a slot with no "Fits if met" piece has no situational section', () => {
    force.pool = [relic('eq_pub_006')];
    render(<SuggestedRelicsPanel characterId="anika" />);
    expect(screen.queryByTestId('advisor-situational-weapon')).toBeNull();
  });

  it('F3: with no estimated pick the section is "In some fights" and each line is "When {condition}: +x%" with no "vs" part; the pop-over has no pick sentence', async () => {
    force.pool = [relic('eq_pub_034'), relic('eq_p_inv_009'), relic('eq_chr_002')];
    render(<SuggestedRelicsPanel characterId="anika" />);
    openSlot('accessory');
    const fold = screen.getByTestId('advisor-situational-accessory');
    expect(fold.querySelector('b')).toHaveTextContent(/^In some fights \(2\)$/);
    for (const line of within(fold).getAllByTestId('advisor-situational-line')) expect(line.textContent).toMatch(/^[A-Z].*: about \+\d+\.\d% damage$/);
    expect(fold.textContent).not.toMatch(/ vs /);
    await userEvent.click(within(within(fold).getAllByTestId('advisor-situational-row')[0]).getAllByRole('button')[0]);
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).getByTestId('advisor-if-met').textContent).toMatch(/^Measured on .+\(generic build\)\.$/);
    expect(within(pop).getByTestId('advisor-if-met').textContent).not.toMatch(/in every fight/);
  });

  it('an alternative that adds less than the pick says "adds more" first under "Why this ranks lower"', async () => {
    // Find a real weapon pair for Anika: a pick and an alternative that fits but adds less (all Chaos worlds), then force exactly that pair.
    const who = advisorCharacter('anika', gd.gameTables?.growthGuide?.anika?.validSubstats ?? null, buildRoleOf(gd, anikaOnDamage(), 'anika'))!;
    const slot = actualAdvise(who, { chaos: 'all' }).find((s) => s.alternatives.some((a) => a.vsPick))!;
    const alt = slot.alternatives.find((a) => a.vsPick)!;
    force.pool = [slot.pick!.item, alt.item];
    render(<SuggestedRelicsPanel characterId="anika" />);
    openSlot(slot.slot);
    const fold = screen.getByTestId(`advisor-alternatives-${slot.slot}`);
    await userEvent.click(within(fold).getAllByRole('button')[0]);
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).getByTestId('relic-pop-why-label')).toHaveTextContent('Why this ranks lower');
    // 2026-12-12 (item 9 / 11): both numbers are labelled damage at the peak, with the card, and the effect-text % is said not to be the damage %.
    const vs = within(pop).getByTestId('advisor-vs-pick').textContent ?? '';
    expect(vs.startsWith(`${slot.pick!.item.name}: about +${alt.vsPick!.pickGain.toFixed(1)}% damage per `)).toBe(true);
    expect(vs).toContain(` hit vs about +${alt.vsPick!.gain.toFixed(1)}% for ${alt.item.name}.`);
  });
});
