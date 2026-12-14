// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { damageCards, kitAbilities, kitOf, madeBy, mainCard, type KitCard } from '@/domain/relics/kit';
import { kitGain } from '@/domain/relics/kitGain';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

/**
 * 5.0.128 (the owner's 5.0.127 notes, 2026-11-28): Amorphous Cube showed no gain (44 pieces had no effects: their bonus sits in a shared buff or a
 * passive stat row), Veronica's Ballistas were missing from the card list, and the card being estimated should be visible as a card.
 */
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 20, dotDmg: 10, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '',
};
const kitInput = (id: string, card?: KitCard | null): KitInput => {
  const kit = kitOf(id);
  const c = card === undefined ? mainCard(kit) : card;
  return { name: gd.characterById[id]?.name ?? id, kit, card: c, abilities: kitAbilities(kit, c ? [c] : []), ap: 3, enemies: 1 };
};
const cardNamed = (id: string, name: string) => kitOf(id).find((c) => c.name === name && c.role !== 'epiphany')!;

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.128 relic effects', () => {
  it('every piece with a stat in its text has that stat as an effect (Max HP aside, which no row uses)', () => {
    const missing = relicData.items.flatMap((i) => {
      const want = i.lines.flatMap((l) => l.stats ?? []).filter((s) => s.stat !== 'hpPct');
      return want.filter((s) => !(i.effects ?? []).some((e) => e.kind === s.stat && e.value === s.value)).map((s) => `${i.name}: ${s.stat} ${s.value}`);
    });
    expect(missing).toEqual([]);
  });

  it('Amorphous Cube +25%, Madman\'s Masterpiece +50%, Dull Bone Blade +10% Attack -5% Crit, Light Combat Suit +20% Shield Gain', () => {
    expect(relic('eq_pub_031').effects).toEqual([expect.objectContaining({ kind: 'damageAmount', value: 25 })]);
    expect(relic('eq_pub_ca_031').effects).toEqual([expect.objectContaining({ kind: 'damageAmount', value: 40 })]);
    expect(relic('eq_chr_002').effects).toEqual([expect.objectContaining({ kind: 'damageAmount', value: 50, condition: 'cd_eli_spot_1st_tn' })]);
    expect(relic('eq_chr_003').effects!.map((e) => [e.kind, e.value])).toEqual([['atkPct', 10], ['critRate', -5]]);
    expect(relic('eq_tut_001').effects).toEqual([expect.objectContaining({ kind: 'shieldGain', value: 20 })]);
  });

  it('statuses reached through a shared buff are not read as Damage Amount (Viadeus\'s Reactor: Damage Reduction)', () => {
    // 5.0.129: its Damage Reduction is kept as a status (the status row explains it), never as Damage Amount.
    expect(relic('eq_p_dll_009').effects!.some((e) => e.kind === 'damageAmount')).toBe(false);
    expect(relic('eq_p_dll_009').effects!.map((e) => [e.kind, e.status])).toEqual([['status', 'cs00_0062']]);
  });

  it('limits only the text states: "to Extra Attacks", "Cost of 1 or less"; a trigger\'s cost is not a card limit', () => {
    expect(relic('eq_pub_001').effects![0].cards).toMatchObject({ extraOnly: true });
    expect(relic('eq_inv_001').effects![0].cards).toMatchObject({ types: ['CARD_ATK'], maxCost: 1 });
    expect(relic('eq_nih_011').effects![0].cards?.minCost).toBeUndefined();
  });
});

describe('5.0.128 estimate', () => {
  it("Amorphous Cube raises Arabella's Pathetic End by 25% and says it always applies", () => {
    const k = kitInput('arabella', cardNamed('arabella', 'Pathetic End'));
    const none = estimateColumn(null, input, k);
    const cube = estimateColumn(relic('eq_pub_031'), input, k);
    expect(cube.rows.normal! / none.rows.normal!).toBeCloseTo(1.25, 6);
    expect(cube.applies).toMatchObject({ status: 'always', text: 'Always' });
  });

  it("Madman's Masterpiece counts, only at the start of an Elite Battle (the piece's own words)", () => {
    const k = kitInput('arabella', cardNamed('arabella', 'Pathetic End'));
    const col = estimateColumn(relic('eq_chr_002'), input, k);
    expect(col.rows.normal! / estimateColumn(null, input, k).rows.normal!).toBeCloseTo(1.5, 6);
    expect(col.applies).toMatchObject({ status: 'when', text: 'At the start of an Elite Battle' });
  });

  it("The Famished One's Belly never applies for a character whose cards never Exhaust, and says why", () => {
    const k = kitInput('arabella', cardNamed('arabella', 'Pathetic End'));
    const col = estimateColumn(relic('eq_nih_003'), input, k);
    expect(col.rows.normal).toBeCloseTo(estimateColumn(null, input, k).rows.normal!, 6);
    expect(col.applies.status).toBe('never');
    expect(col.applies.text).toMatch(/doesn't innately Exhaust/);
  });

  it("a Ballista's hit is its Extra Attack with Extra Attack DMG; Second Method reaches it, Amorphous Cube too", () => {
    const ballista = cardNamed('veronica', 'Ballista');
    const k = kitInput('veronica', ballista);
    const none = estimateColumn(null, input, k);
    // 150% Extra Attack, x 0.36 x (1 + 20% Extra Attack DMG)
    expect(none.rows.normal).toBeCloseTo(1.5 * 1000 * 0.36 * 1.2, 6);
    // Against the same weapon without its effect (its 5-star Attack stat counts in both).
    const bare = estimateColumn({ ...relic('eq_pub_001'), effects: [] }, input, k);
    // 2026-12-12 (revised): Extra Attack DMG and Damage Amount are separate multipliers again, as in the Optimizer: x1.35.
    expect(estimateColumn(relic('eq_pub_001'), input, k).rows.normal! / bare.rows.normal!).toBeCloseTo(1.35, 6);
    expect(estimateColumn(relic('eq_pub_001'), input, k).applies.status).toBe('always');
  });

  it('Second Method does not raise a card without an Extra Attack part', () => {
    const k = kitInput('arabella', cardNamed('arabella', 'Pathetic End'));
    const bare = estimateColumn({ ...relic('eq_pub_001'), effects: [] }, input, k);
    expect(estimateColumn(relic('eq_pub_001'), input, k).rows.normal).toBeCloseTo(bare.rows.normal!, 6);
  });
});

describe('5.0.128 cards', () => {
  it('the card list has every Ballista, Homing Arrow and End of the Line (Extra Attack / DoT cards)', () => {
    const names = (id: string) => damageCards(kitOf(id)).map((c) => c.name);
    expect(names('veronica')).toEqual(expect.arrayContaining(['Ballista', 'Piercing Ballista', 'Enhanced Ballista', 'Giant Ballista', 'Shelling Ballista', 'Micro Ballista']));
    expect(names('hilde')).toEqual(expect.arrayContaining(['Homing Arrow', 'Homing Arrow (Fracture)', 'Homing Arrow (Grand)']));
    expect(names('olga')).toContain('End of the Line');
  });

  it('cards the game defines twice with the same name and numbers are listed once', () => {
    for (const id of Object.keys(gd.characterById)) {
      const list = damageCards(kitOf(id));
      const keys = list.map((c) => `${c.name}|${c.text}|${JSON.stringify(c.effects)}`);
      expect(new Set(keys).size, id).toBe(keys.length);
    }
  });

  it('created cards say where they come from; Renoa has Dirge Bullet: Finale', () => {
    const kit = kitOf('veronica');
    expect(madeBy(kit, cardNamed('veronica', 'Ballista'))).toBe('from Firing Preparation');
    expect(madeBy(kit, cardNamed('veronica', 'Piercing Ballista'))).toBe('from Firing Preparation, Epiphany 2');
    expect(kitOf('renoa').some((c) => c.name === 'Dirge Bullet: Finale')).toBe(true);
  });

  it('every character card has its art in public/game/cards', () => {
    const missing = Object.keys(gd.characterById).flatMap((id) => kitOf(id).filter((c) => !c.art || !existsSync(join('public', 'game', 'cards', `${c.art}.webp`))).map((c) => c.id));
    expect(missing).toEqual([]);
  });
});

describe('5.0.128 compare panel', () => {
  const openCompare = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), relic(id).name);
    const btn = document.querySelector(`[data-testid="relic-compare-${id}"]`) as HTMLElement | null;
    expect(btn).not.toBeNull();
    await user.click(btn!);
  };

  it('shows the picked card as a card; Change card opens the picker with every Ballista, picking one closes it', async () => {
    const user = userEvent.setup();
    await openCompare(user, 'eq_pub_031');
    await pickSearch(screen.getByTestId('relic-damage-who'), 'veronica');
    expect(screen.getByTestId('relic-damage-card-face')).toBeInTheDocument();
    await user.click(screen.getByTestId('relic-damage-change-card'));
    const picker = screen.getByTestId('relic-card-picker');
    for (const n of ['Ballista', 'Piercing Ballista', 'Micro Ballista']) expect(within(picker).getAllByText(n).length).toBeGreaterThan(0);
    await user.click(screen.getByTestId('relic-card-option-c_1033_cre2'));
    expect(screen.queryByTestId('relic-card-picker')).toBeNull();
    expect(screen.getByTestId('relic-damage-card').textContent).toBe('Piercing Ballista');
    await user.click(screen.getByTestId('relic-damage-change-card'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('relic-card-picker')).toBeNull();
  });

  it('the Applies row explains each column; an unchanged number shows +0', async () => {
    const user = userEvent.setup();
    await openCompare(user, 'eq_nih_003');
    await pickSearch(screen.getByTestId('relic-damage-who'), 'arabella');
    expect(screen.getByTestId('relic-damage-applies')).toBeInTheDocument();
    expect(screen.getByTestId('relic-applies-never').textContent).toMatch(/doesn't innately Exhaust/);
    expect(screen.getAllByTestId('relic-diff-zero').length).toBeGreaterThan(0);
  });

  it('Expand fills the page area and Esc returns', async () => {
    const user = userEvent.setup();
    await openCompare(user, 'eq_pub_031');
    await user.click(screen.getByTestId('relic-compare-expand'));
    expect(screen.getByTestId('relic-compare').className).toMatch(/expanded/);
    expect(screen.getByTestId('relic-compare-spacer')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('relic-compare').className).not.toMatch(/expanded/);
  });
});

describe('5.0.128 review fixes', () => {
  it('Bangle of Valor counts only for Arena cards, which no kit has', () => {
    const k = kitInput('arabella', cardNamed('arabella', 'Pathetic End'));
    const col = estimateColumn(relic('eq_arena_011'), input, k);
    expect(col.applies.status).toBe('never');
    expect(col.applies.text).toMatch(/Arena/);
  });

  it('cost limits: Sun-Setting Bow 2-Cost or higher, Mutation Formica only its Critical Chance for 1-Cost or lower', () => {
    expect(relic('eq_p_sec_003').effects![0].cards).toMatchObject({ minCost: 2 });
    const f = relic('eq_inv_ca_003').effects!;
    expect(f.find((e) => e.kind === 'damageAmount')!.cards?.maxCost).toBeUndefined();
    expect(f.find((e) => e.kind === 'critRate')!.cards).toMatchObject({ maxCost: 1 });
  });

  it('a cost limit reaches a card of that cost only, and never an X-cost card', () => {
    const bow = relic('eq_p_sec_003');
    const bare = { ...bow, effects: [] };
    const kit = kitOf('veronica');
    const cheap = kit.find((c) => c.role === 'start' && c.category === 'CARD_ATK' && c.cost < 2)!;
    const k1 = kitInput('veronica', cheap);
    expect(estimateColumn(bow, input, k1).rows.normal).toBeCloseTo(estimateColumn(bare, input, k1).rows.normal!, 6);
    // Fei's Soulfire Dance: an X-cost Attack Card.
    const kx = kitInput('fei', kitOf('fei').find((c) => c.id === 'c_30048_uni3')!);
    expect(estimateColumn(bow, input, kx).notCounted.join(' ')).toMatch(/X-cost card/);
  });

  it('a negative Critical Chance reads -5%, not +-5%', () => {
    const col = estimateColumn(relic('eq_chr_003'), input, kitInput('arabella'));
    expect(col.notCounted.join(' ')).toMatch(/Critical Chance -5%/);
    expect(col.notCounted.join(' ')).not.toMatch(/\+-/);
  });

  it('the advisor gain uses the same numbers: Amorphous Cube +25% for Arabella', () => {
    expect(kitGain(relic('eq_pub_031'), 'arabella', 'Arabella', gd.characterById.arabella.attribute).gain).toBeCloseTo(25, 6); // 2026-12-12: the generic build has no other Damage Amount (median 0), so the full +25%
  });

  it('Esc with the picker open while expanded closes only the picker', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), relic('eq_pub_031').name);
    await user.click(document.querySelector('[data-testid="relic-compare-eq_pub_031"]') as HTMLElement);
    await user.click(screen.getByTestId('relic-compare-expand'));
    await user.click(screen.getByTestId('relic-damage-change-card'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('relic-card-picker')).toBeNull();
    expect(screen.getByTestId('relic-compare').className).toMatch(/expanded/);
  });
});
