// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { RelicStrip } from '@/ui/components/RelicStrip';

/** 5.0.137: click a relic and a small window shows its effects and why it fits. */
const gd = bundledGameData();
const adviceFor = (id: string) => adviseRelics(advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), id))!, { chaos: 'newest' });
beforeEach(() => act(() => useApp.setState({ gd, account: emptyAccount() })));
afterEach(() => cleanup());

// 1.0: no piece a character picks by default is a no-stack piece any more (Runic Hammer lost the support weapon pick), so the taken-box tests mark Nia's weapon pick no-stack here.
beforeAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = true; clearRelicAdvisorCache(); });
afterAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = false; clearRelicAdvisorCache(); });

describe('relic pop-over (5.0.137)', () => {
  it('a click on a strip relic opens its effects and why it fits; Open calls onOpen; Esc closes', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<RelicStrip characterId="rossweisse" onOpen={onOpen} />);
    const armor = adviceFor('rossweisse').find((s) => s.slot === 'armor')!.pick!;
    expect(screen.queryByTestId('relic-pop')).toBeNull();
    await user.click(screen.getByTestId('list-relic-armor'));
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).getByText(armor.item.name)).toBeInTheDocument();
    expect(within(pop).getByText('Effects')).toBeInTheDocument();
    expect(within(pop).getByTestId('relic-pop-effects').children).toHaveLength(armor.item.lines.length);
    expect(within(pop).getByText(/^Why it fits /)).toBeInTheDocument();
    expect(within(pop).getAllByTestId('advisor-reason')[0]).toHaveTextContent(armor.reasons[0]);
    expect(within(pop).getByTestId('advisor-source')).toBeInTheDocument();
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(within(pop).getByTestId('relic-pop-open'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('relic-pop')).toBeNull();
    await user.click(screen.getByTestId('list-relic-armor'));
    expect(screen.getByTestId('relic-pop')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('relic-pop')).toBeNull();
  });

  it('opened from the keyboard, focus moves to Open and Esc returns it to the relic', async () => {
    const user = userEvent.setup();
    render(<RelicStrip characterId="rossweisse" onOpen={vi.fn()} />);
    const trigger = screen.getByTestId('list-relic-armor');
    trigger.focus();
    await user.keyboard('{Enter}');
    const open = within(screen.getByTestId('relic-pop')).getByTestId('relic-pop-open');
    expect(open).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('relic-pop')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('without onOpen the panel has no Open button', async () => {
    render(<RelicStrip characterId="rossweisse" idPrefix="dash-x" compact />);
    await userEvent.click(screen.getByTestId('dash-x-relic-armor'));
    expect(within(screen.getByTestId('relic-pop')).queryByTestId('relic-pop-open')).toBeNull();
  });

  it('the advisor shows compact rows (effects only in the pop-over) and its pop-overs open', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull();
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent('Click a relic for its effects and why it fits.');
    const pick = screen.getByTestId('advisor-pick-armor');
    // compact: no reasons, estimate, costs or effect lines in the card itself
    expect(within(pick).queryByTestId('advisor-reason')).toBeNull();
    expect(within(pick).queryByTestId('advisor-cost')).toBeNull();
    expect(within(pick).queryByTestId('advisor-source')).toBeNull(); // the source badge is in the pop-over
    await user.click(within(pick).getByTestId('advisor-pick-open-armor'));
    expect(within(screen.getByTestId('relic-pop')).getByTestId('advisor-source')).toBeInTheDocument();
    expect(within(screen.getByTestId('relic-pop')).getByTestId('advisor-cost')).toHaveTextContent('Decrease max HP by 10%');
    await user.keyboard('{Escape}');
    const choices = screen.getByTestId('advisor-slot-choices-weapon') as HTMLDetailsElement;
    expect(screen.getByTestId('advisor-alternatives-weapon')).not.toBeVisible(); // hidden until the slot's disclosure opens
    await user.click(within(choices).getByText('Choices and conditions'));
    expect(choices.open).toBe(true);
    const alt = within(screen.getByTestId('advisor-alternatives-weapon')).getAllByTestId('advisor-alternative')[0];
    expect(within(alt).queryByTestId('advisor-reason')).toBeNull();
    await user.click(within(alt).getAllByRole('button')[0]);
    expect(within(screen.getByTestId('relic-pop')).getAllByTestId('advisor-reason').length).toBeGreaterThan(0);
  });

  it('the "already has it" checkbox still works in the compact card', async () => {
    const user = userEvent.setup();
    const id = Object.keys(gd.characterById).find((c) => adviceFor(c).some((x) => x.pick?.noStack || x.alternatives.some((a) => a.noStack)))!;
    expect(id, 'some character has a non-stacking pick').toBeTruthy();
    render(<SuggestedRelicsPanel characterId={id} />);
    const slotOf = (['weapon', 'armor', 'accessory'] as const).find((x) => adviceFor(id).find((a) => a.slot === x)?.pick?.noStack || adviceFor(id).find((a) => a.slot === x)?.alternatives.some((a) => a.noStack))!;
    const choices = screen.getByTestId(`advisor-slot-choices-${slotOf}`) as HTMLDetailsElement;
    expect(choices.open).toBe(false);
    await user.click(within(choices).getByText('Choices and conditions'));
    const box = screen.getAllByTestId(/^advisor-taken-/)[0] as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    expect((screen.getByTestId(box.getAttribute('data-testid')!) as HTMLInputElement).checked).toBe(true);
  });
});
