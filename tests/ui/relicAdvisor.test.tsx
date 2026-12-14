// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, relicPoolLabel } from '@/domain/relics/advisor';
import { relicData } from '@/domain/relics/relics';

// The default pool has no empty slot, so the "No good fit" panel is tested with a forced one-piece pool (a piece that cannot trigger).
const force = vi.hoisted(() => ({ pool: null as unknown[] | null }));
vi.mock('@/domain/relics/advisor', async (orig) => {
  const actual = await orig<typeof import('@/domain/relics/advisor')>();
  return { ...actual, adviseRelics: (c: Parameters<typeof actual.adviseRelics>[0], o: Parameters<typeof actual.adviseRelics>[1] = {}) => actual.adviseRelics(c, force.pool ? { ...o, pool: force.pool as never } : o) };
});
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';

const gd = bundledGameData();
/** The advice the panel shows for a character with no choice made (the newest Chaos world + General), computed the same way. */
const adviceFor = (id: string) => adviseRelics(advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), id))!, { chaos: 'newest' });
beforeEach(() => act(() => useApp.setState({ gd, account: emptyAccount() })));
afterEach(() => { cleanup(); force.pool = null; });
/** 5.0.137: the effects, reasons and costs live in a pop-over opened by clicking the relic; this opens the one inside `root` (the first button) and returns its panel. */
const openPop = async (root: HTMLElement) => {
  await userEvent.click(within(root).getAllByRole('button')[0]);
  return screen.getByTestId('relic-pop');
};
const closePop = async () => { await userEvent.keyboard('{Escape}'); };
/** Layout round 2026-12-03: no global fold. Each slot has a "Choices and conditions" details element (alternatives, situational rows, fallback line, no-stack ticks); this opens it. */
const openSlot = (slot: string) => {
  const d = screen.getByTestId(`advisor-slot-choices-${slot}`) as HTMLDetailsElement;
  if (!d.open) fireEvent.click(d.querySelector('summary')!);
  return d;
};
const openAllSlots = () => ['weapon', 'armor', 'accessory'].forEach((x) => { if (screen.queryByTestId(`advisor-slot-choices-${x}`)) openSlot(x); });
/** The "How these are picked" pop-up (role, world, Save Data focus); returns its panel. */
const openHow = async () => {
  await userEvent.click(screen.getByTestId('relic-advisor-how'));
  return screen.getByTestId('relic-advisor-why');
};

describe('Relic advisor panel (Recommendations tab, 2026-11-22)', () => {
  it('shows a pick with its reason per slot for Rossweisse, the Crown cost, and says it is display only', async () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent(/Not part of your build/);
    expect(await openHow()).toHaveTextContent(/Only chosen relics can affect the combat score/);
    await closePop();
    expect(within(screen.getByTestId('advisor-pick-armor')).getByText('Crown of Corruption')).toBeInTheDocument();
    const armorPop = await openPop(screen.getByTestId('advisor-pick-armor'));
    expect(within(armorPop).getByTestId('advisor-cost')).toHaveTextContent('Decrease max HP by 10%');
    await closePop();
    // 2026-12-11 (the owner): Overloaded Power Engine is her in-game pick in Celestial Bulwark. The estimate (generic stats) can still rank another piece higher, so the pick is an IN_GAME_PICKS entry.
    expect(within(screen.getByTestId('advisor-pick-accessory')).getByText('Overloaded Power Engine')).toBeInTheDocument();
    const accPop = await openPop(screen.getByTestId('advisor-pick-accessory'));
    expect(accPop).toHaveTextContent(/In-game pick: Overloaded Power Engine/);
    expect(accPop).toHaveTextContent(/10 Bind stacks/);
    expect(accPop).not.toHaveTextContent(/3 AP/);
    await closePop();
    // 5.0.136: a General piece can outrank the season's own weapons, so the expected pick comes from the same advice. Not the Fragment: Equilux is not a Bind card (the owner, 2026-11-22).
    const weaponPick = adviceFor('rossweisse').find((x) => x.slot === 'weapon')!.pick!;
    expect(weaponPick.item.id).not.toBe('eq_g05_002');
    expect(within(screen.getByTestId('advisor-pick-weapon')).getByText(weaponPick.item.name)).toBeInTheDocument();
    expect(within(await openPop(screen.getByTestId('advisor-pick-weapon'))).getByTestId('advisor-reason')).not.toHaveTextContent(/^DPS:/);
    await closePop();
  });

  it('follows the build role: Blazebell is a support build, so no damage relic is picked and the reason says "Support:" (the owner, 2026-11-22)', async () => {
    render(<SuggestedRelicsPanel characterId="blazebell" />);
    await openHow();
    expect(screen.getByTestId('relic-advisor-role')).toHaveTextContent(/This build is a support \(its build recommendation\)/);
    await closePop();
    for (const slot of ['weapon', 'armor', 'accessory']) {
      const pick = screen.getByTestId(`advisor-pick-${slot}`);
      expect(within(pick).queryByText('Fragment of Condensed Radiance')).toBeNull();
      expect(within(pick).queryByText('Overloaded Power Engine')).toBeNull();
      expect(within(pick).queryByText('Crown of Corruption')).toBeNull();
      expect(within(await openPop(pick)).getByTestId('advisor-reason')).not.toHaveTextContent(/Support: /);
      await closePop();
    }
  });

  it('a chosen DPS build turns the same character into a damage dealer for the advice', async () => {
    // A damage build of her own (the guide's DPS builds are gone, game round 2026-12-05) is a custom one; Mika's recommended build is a Support build.
    const mikaDps = { ...gd.profilesByCharacter.mika![0], id: 'custom-mika-dps', name: 'Mika damage', role: 'dps-atk' as const, defaultObjective: 'damage' as const, custom: true, source: 'custom' };
    const account = emptyAccount();
    account.customProfiles = [mikaDps];
    account.characters.mika = { ...(account.characters.mika ?? {}), activeProfileId: mikaDps.id } as never;
    act(() => useApp.setState({ gd, account }));
    render(<SuggestedRelicsPanel characterId="mika" />);
    await openHow();
    expect(screen.getByTestId('relic-advisor-role')).toHaveTextContent(/This build deals damage/);
  });

  it('shows the relic picture for every pick and every alternative (the owner, 2026-11-23: pictures wherever relevant)', () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    openAllSlots();
    for (const slot of ['weapon', 'armor', 'accessory']) {
      const pick = screen.getByTestId(`advisor-pick-${slot}`);
      expect(within(pick).getByTestId('relic-picture')).toHaveAttribute('src', expect.stringMatching(/relics\/relic_\d+(_\d+)?\.webp$/));
      // 1.7: the alternatives list only exists when the slot has alternatives (at most 5, all of them acceptable picks)
      const list = screen.queryByTestId(`advisor-alternatives-${slot}`);
      const expected = adviceFor('rossweisse').find((x) => x.slot === slot)!.alternatives.length;
      expect(list === null, slot).toBe(expected === 0);
      if (list) {
        expect(list).toBeVisible();
        for (const alt of within(list).getAllByTestId('advisor-alternative')) expect(within(alt).getByTestId('relic-picture')).toBeInTheDocument();
      }
    }
  });

  it('lists only acceptable alternatives (at most 5), each with its reason; a piece that does not fit is not listed (Phase 1.7)', async () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    const weapon = adviceFor('rossweisse').find((x) => x.slot === 'weapon')!;
    expect(screen.getByTestId('advisor-alternatives-weapon')).not.toBeVisible(); // hidden until the slot's disclosure opens
    openSlot('weapon');
    expect(within(await openPop(screen.getByTestId('advisor-pick-weapon'))).getByTestId('advisor-reason')).toHaveTextContent(weapon.pick!.reasons[0]);
    await closePop();
    expect(weapon.alternatives.length).toBeGreaterThan(0);
    expect(weapon.alternatives.length).toBeLessThanOrEqual(5);
    const alts = within(screen.getByTestId('advisor-alternatives-weapon')).getAllByTestId('advisor-alternative');
    expect(alts).toHaveLength(weapon.alternatives.length);
    // The Fragment of Condensed Radiance does not fit her (Skill cards; it needs Bind Attack cards): it is not listed at all.
    expect(alts.some((a) => /Fragment of Condensed Radiance/.test(a.textContent ?? ''))).toBe(false);
    expect(within(await openPop(alts[0])).getByTestId('advisor-reason')).toHaveTextContent(weapon.alternatives[0].reasons[0]);
  });

  it('says "No good fit in <pool>" when no piece of a slot fits or helps in any tier (forced pool: RFS-17 without a 0-cost Attack card)', () => {
    force.pool = [relicData.items.find((i) => i.id === 'eq_pub_003')!];
    render(<SuggestedRelicsPanel characterId="renoa" />);
    expect(screen.getByTestId('advisor-none-weapon')).toHaveTextContent(`No good fit in ${relicPoolLabel('newest')}`);
    expect(screen.queryByTestId('advisor-pick-weapon')).toBeNull();
    expect(screen.queryByTestId('advisor-alternatives-weapon')).toBeNull();
    expect(screen.getByTestId('suggested-relics-none')).toHaveTextContent('Try another Chaos world');
  });

  it('a slot with no regular pick shows a marked fallback with its line, in the panel and in the pop-over (Phase 1.7)', async () => {
    force.pool = relicData.items.filter((item) => item.id === 'eq_pub_022');
    const found = Object.keys(gd.characterById).flatMap((id) => adviceFor(id).filter((x) => x.pick?.fallback).map((x) => ({ id, slot: x.slot, pick: x.pick! })))[0];
    expect(found, 'a survival-only pool has a fallback slot').toBeTruthy();
    render(<SuggestedRelicsPanel characterId={found.id} />);
    expect(screen.getByTestId(`advisor-fallback-${found.slot}`)).not.toBeVisible();
    openSlot(found.slot);
    const slot = screen.getByTestId(`advisor-slot-${found.slot}`);
    expect(within(slot).queryByTestId(`advisor-fit-${found.slot}`)).toBeNull();
    expect(within(slot).getByTestId('fallback-chip')).toHaveTextContent(/^(Utility pick|Fallback)$/);
    expect(within(slot).getByTestId(`advisor-fallback-${found.slot}`)).toHaveTextContent(found.pick.fallbackNote!);
    expect(within(await openPop(screen.getByTestId(`advisor-pick-${found.slot}`))).getByTestId('fallback-note')).toHaveTextContent(found.pick.fallbackNote!);
  });

  it('flags a piece that does not stack and re-ranks when another combatant already has it', async () => {
    // 1.0: Runic Hammer is no longer a support's default weapon, so Tentacles of a Ruined Age (Adelheid's pick) stands in as the piece that does not stack.
    const tent = relicData.items.find((i) => i.id === 'eq_pub_039')!;
    tent.noStack = true;
    clearRelicAdvisorCache();
    try {
      const user = userEvent.setup();
      render(<SuggestedRelicsPanel characterId="adelheid" />);
      openSlot('weapon');
      const weapon = screen.getByTestId('advisor-slot-weapon');
      expect(within(weapon).getByTestId('advisor-pick-weapon').textContent).toContain('Tentacles of a Ruined Age');
      expect(within(weapon).getAllByText('Does not stack').length).toBeGreaterThan(0);
      await user.click(within(weapon).getByTestId('advisor-taken-eq_pub_039'));
      // with it taken it is no longer the pick (the wider pool may offer another piece, else the slot says so) and keeps its box
      const after = screen.getByTestId('advisor-slot-weapon');
      expect(within(after).queryByTestId('advisor-pick-weapon')?.textContent ?? '').not.toContain('Tentacles of a Ruined Age');
      if (!within(after).queryByTestId('advisor-pick-weapon')) expect(within(after).getByTestId('advisor-none-weapon')).toHaveTextContent(`No good fit in ${relicPoolLabel('newest')}`);
      // 1.7: the taken piece keeps its box (so it can be unticked), whatever the alternatives list shows
      expect(within(after).getByTestId('advisor-taken-eq_pub_039')).toBeChecked();
    } finally {
      tent.noStack = false;
      clearRelicAdvisorCache();
    }
  });
});
