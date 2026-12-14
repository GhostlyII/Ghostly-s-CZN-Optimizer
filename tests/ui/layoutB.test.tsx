// @vitest-environment jsdom
// Layout round lane B (2026-12-03): the Suggested relics panel (slot cards, Why fold, show-only) and its place on the character page.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { relicData } from '@/domain/relics/relics';
import { FIT_LABEL } from '@/ui/components/RelicPopover';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { CharacterPage } from '@/ui/pages/CharacterPage';

const gd = bundledGameData();
const adviceFor = (id: string) => adviseRelics(advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), id))!, { chaos: 'newest' });
const SLOTS = ['weapon', 'armor', 'accessory'];

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  clearRelicAdvisorCache();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => cleanup());

// Per-slot disclosure ("Choices and conditions"): every slot that has alternatives, situational rows, a fallback note or a no-stack tick has one.
const choicesOf = (slot: string) => screen.queryByTestId(`advisor-slot-choices-${slot}`) as HTMLDetailsElement | null;
const openChoices = async (user: ReturnType<typeof userEvent.setup>, slot: string) => {
  const d = choicesOf(slot)!;
  if (!d.open) await user.click(within(d).getByText('Choices and conditions'));
  return d;
};
const closeChoices = async (user: ReturnType<typeof userEvent.setup>, slot: string) => {
  const d = choicesOf(slot);
  if (d?.open) await user.click(within(d).getByText('Choices and conditions'));
};

// 1.0: no piece a character picks by default is a no-stack piece any more (Runic Hammer lost the support weapon pick), so the taken-box tests mark Nia's weapon pick no-stack here.
beforeAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = true; clearRelicAdvisorCache(); });
afterAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = false; clearRelicAdvisorCache(); });
describe('Suggested relics panel (layout round lane B)', () => {
  it('shows three slot cards with one chip each; the world select is in the header; no Suggestions only fold, and nothing of the choices shows while closed', () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    expect(screen.getByTestId('relic-advisor-chaos')).toBeInTheDocument();
    const labels = ['Weapon', 'Armor', 'Accessory'];
    SLOTS.forEach((slot, i) => {
      const card = screen.getByTestId(`advisor-slot-${slot}`);
      expect(card.tagName).toBe('LI');
      expect(card).toHaveClass('sd-slot');
      expect(card).toHaveTextContent(labels[i]);
      const pick = within(card).queryByTestId(`advisor-pick-${slot}`);
      if (pick) {
        expect(within(pick).getAllByTestId('relic-picture')).toHaveLength(1);
        const fit = within(card).queryAllByTestId(`advisor-fit-${slot}`);
        const fb = within(card).queryAllByTestId('fallback-chip');
        expect(fit.length + fb.length).toBe(1);
        if (fit.length) expect(fit[0]).toHaveTextContent('Top pick'); // 2026-12-12: the slot's top pick is BiS instead of a Fits badge
      } else {
        expect(within(card).getByTestId(`advisor-none-${slot}`)).toBeInTheDocument();
      }
      const d = choicesOf(slot);
      if (d) {
        expect(d.open).toBe(false);
        expect(within(d).getByTestId(`advisor-slot-why-${slot}`)).not.toBeVisible();
      }
    });
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull();
    // The rarity and source badges sit inside each slot's closed disclosure, not on the card.
    screen.queryAllByTestId('advisor-source').forEach((b) => expect(b).not.toBeVisible());
    expect(screen.getByTestId('relic-weakness')).toBeInTheDocument(); // the switch stays visible while Why is closed (2026-12-04)
    expect(screen.queryByTestId('relic-advisor-why')).toBeNull();
    screen.queryAllByTestId(/^advisor-alternatives-/).forEach((el) => expect(el).not.toBeVisible());
  });

  it('the real default pool has no fallback pick any more (5.0.144: 69 pieces found in every Chaos world are General)', () => {
    expect(Object.keys(gd.characterById).flatMap((id) => adviceFor(id).filter((x) => x.pick?.fallback))).toHaveLength(0);
  });

  it('a fallback pick shows its chip text on the card, with no fit chip (limited pool: the pieces new in the live season)', () => {
    const all = relicData.items;
    relicData.items = all.filter((i) => i.newInSeason === 'disaster_s05');
    clearRelicAdvisorCache();
    try {
      const found = Object.keys(gd.characterById).flatMap((id) => adviceFor(id).filter((x) => x.pick?.fallback).map((x) => ({ id, slot: x.slot })))[0];
      expect(found).toBeTruthy();
      render(<SuggestedRelicsPanel characterId={found.id} />);
      const card = screen.getByTestId(`advisor-slot-${found.slot}`);
      expect(within(card).getByTestId('fallback-chip').textContent).toMatch(/^(Utility pick|Fallback|Own damage|Fixed Damage)$/);
      expect(within(card).queryByTestId(`advisor-fit-${found.slot}`)).toBeNull();
    } finally {
      relicData.items = all;
      clearRelicAdvisorCache();
    }
  });

  it('a pick opens its pop-over with reasons; Escape closes it', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    await user.click(screen.getByTestId('advisor-pick-open-armor'));
    expect(within(screen.getByTestId('relic-pop')).getAllByTestId('advisor-reason').length).toBeGreaterThan(0);
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('relic-pop')).toBeNull();
  });

  it('How these are picked opens the explanation (role, world, "Fits if met"); the slot disclosure opens the alternatives; source badges are in the relic pop-over', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent('Not part of your build');
    await user.click(screen.getByTestId('relic-advisor-how'));
    const why = screen.getByTestId('relic-advisor-why');
    expect(screen.getByTestId('relic-weakness')).toBeInTheDocument(); // always visible
    expect(within(why).queryByTestId('relic-weakness')).toBeNull();
    expect(within(why).getByTestId('relic-advisor-role')).toBeInTheDocument();
    expect(why).toHaveTextContent(/Only chosen relics can affect the combat score/);
    expect(why).toHaveTextContent(/Fits if met/);
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('relic-advisor-why')).toBeNull();
    expect(screen.getByTestId('relic-weakness')).toBeInTheDocument();
    const slot = SLOTS.find((x) => choicesOf(x))!;
    expect(slot).toBeTruthy();
    const d = await openChoices(user, slot);
    expect(d.open).toBe(true);
    expect(within(d).getByTestId(`advisor-slot-why-${slot}`)).toBeVisible();
    await closeChoices(user, slot);
    expect(d.open).toBe(false);
    screen.queryAllByTestId('advisor-source').forEach((b) => expect(b).not.toBeVisible());
    await user.click(screen.getByTestId('advisor-pick-open-armor'));
    expect(within(screen.getByTestId('relic-pop')).getByTestId('advisor-source')).toBeInTheDocument();
  });

  it('a slot disclosure belongs to its panel: another character starts with every slot closed', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SuggestedRelicsPanel characterId="rossweisse" />);
    const slot = SLOTS.find((x) => choicesOf(x))!;
    await openChoices(user, slot);
    unmount();
    render(<SuggestedRelicsPanel characterId="renoa" />);
    SLOTS.forEach((x) => { if (choicesOf(x)) expect(choicesOf(x)!.open).toBe(false); });
  });

  it('is show-only: no "Use this" button and a click on a pick leaves the hand-set relics alone', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="renoa" />);
    const before = JSON.stringify(useApp.getState().account.characters.renoa?.manualRelics ?? null);
    expect(screen.queryAllByRole('button').filter((b) => /use (this|these)/i.test(b.textContent ?? ''))).toHaveLength(0);
    await user.click(screen.getByTestId('advisor-pick-open-weapon'));
    await user.keyboard('{Escape}');
    expect(JSON.stringify(useApp.getState().account.characters.renoa?.manualRelics ?? null)).toBe(before);
  });

  it('the "already has it" ticks reset when the character changes', async () => {
    const user = userEvent.setup();
    const id = Object.keys(gd.characterById).find((c) => adviceFor(c).some((x) => x.pick?.noStack || x.alternatives.some((a) => a.noStack)))!;
    expect(id).toBeTruthy();
    const other = id === 'renoa' ? 'rossweisse' : 'renoa';
    const { rerender } = render(<SuggestedRelicsPanel characterId={id} />);
    const slotOf = SLOTS.find((x) => adviceFor(id).find((a) => a.slot === x)?.pick?.noStack || adviceFor(id).find((a) => a.slot === x)?.alternatives.some((a) => a.noStack))!;
    await openChoices(user, slotOf);
    const box = screen.getAllByTestId(/^advisor-taken-/)[0] as HTMLInputElement;
    const tid = box.getAttribute('data-testid')!;
    await user.click(box);
    expect((screen.getByTestId(tid) as HTMLInputElement).checked).toBe(true);
    rerender(<SuggestedRelicsPanel characterId={other} />);
    rerender(<SuggestedRelicsPanel characterId={id} />);
    await openChoices(user, slotOf);
    expect((screen.getByTestId(tid) as HTMLInputElement).checked).toBe(false);
  });

  it('the testId prop renames only the root', () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" testId="opt-suggested-relics" />);
    expect(screen.getByTestId('opt-suggested-relics')).toBeInTheDocument();
    expect(screen.queryByTestId('relic-advisor')).toBeNull();
    expect(screen.getByTestId('advisor-slot-weapon')).toBeInTheDocument();
  });

  it('with no character it shows the empty line and the world select only', () => {
    render(<SuggestedRelicsPanel characterId="" />);
    expect(screen.getByTestId('suggested-relics-empty')).toHaveTextContent('Choose a character to see suggested relics.');
    expect(screen.getByTestId('relic-advisor-chaos')).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^advisor-slot-/)).toHaveLength(0);
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull();
  });
});

describe('Character page placement (layout round lane B)', () => {
  it('the panel sits once, under the Save Data card, inside the Relics row', async () => {
    useUi.setState({ page: 'character', characterId: 'renoa', characterBrowseOrder: ['renoa'], toasts: [], confirmReq: null });
    await useApp.getState().init(new MemoryStorageAdapter());
    const { container } = render(<CharacterPage />);
    const panels = screen.getAllByTestId('relic-advisor');
    expect(panels).toHaveLength(1);
    const stack = screen.getByTestId('char-relics-stack');
    expect(stack.contains(panels[0])).toBe(true);
    expect(screen.getByTestId('fold-char.relics').contains(stack)).toBe(true);
    const sd = screen.getByTestId('savedata-card');
    expect(sd.compareDocumentPosition(panels[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.relic-advisor-bar')).toBeNull();
  });
});
