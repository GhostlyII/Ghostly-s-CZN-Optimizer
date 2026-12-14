// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, rowCardFor, rowLabel, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { bestCardFor, cardSummary, damageParts, estimateCardOf, hasNumbers, kitAbilities, kitOf, mainCard, pickerCards, type KitCard } from '@/domain/relics/kit';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

/** 5.0.130 (the owner, 2026-11-28): "Doesn't Adelheid have more cards than this? ... ALL cards listed for ALL characters" in the Relics card picker. */
const gd = bundledGameData();
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '',
};
const kitInput = (id: string, card: KitCard): KitInput => {
  const kit = kitOf(id);
  return { name: gd.characterById[id]?.name ?? id, kit, card, abilities: kitAbilities(kit, [card]), ap: 3, enemies: 1 };
};
const byId = (id: string, cid: string) => kitOf(id).find((c) => c.id === cid)!;

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.130 every card in the picker', () => {
  it("Adelheid's picker has all her cards: starting, unique, Ego, split and created (identical copies once with a count)", () => {
    const entries = pickerCards(kitOf('adelheid'));
    const names = entries.map((x) => x.card.name);
    for (const n of ['Gather Around', "Fairy's Protection", 'Once Upon A Time', 'Protect Us', 'Friends from Fairy Tales', 'Truth Behind A Story', 'Garden of Secrets', 'Happy Ending', 'Teddy', 'Teddy (Morphed)']) {
      expect(names).toContain(n);
    }
    expect(entries.find((x) => x.card.name === "Fairy's Protection")!.copies).toBe(2);
  });

  it('for every character the picker covers every card of the kit except the epiphanies', () => {
    for (const id of Object.keys(gd.characterById)) {
      const kit = kitOf(id);
      const total = pickerCards(kit).reduce((s, x) => s + x.copies, 0);
      expect(total, id).toBe(kit.filter((c) => c.role !== 'epiphany').length);
    }
  });

  it('a split choice without numbers stands for the card it gives (Doggie -> the created Doggie)', () => {
    const kit = kitOf('adelheid');
    const choice = byId('adelheid', 'c_1055_uni2_mut1');
    expect(estimateCardOf(kit, choice).id).toBe('c_1055_cre1');
    expect(cardSummary(kit, choice)).toBe('gives Doggie');
    expect(cardSummary(kit, byId('adelheid', 'c_1055_srt4'))).toBe('Draw');
    expect(cardSummary(kit, byId('adelheid', 'c_1055_eps'))).toBe('Shield + Heal');
    expect(cardSummary(kit, byId('adelheid', 'c_1055_uni2'))).toBe('choice: Doggie or Teddy');
  });

  it("a Shield card picked: no damage rows, the Shield row uses that card's own Shield", () => {
    const fairy = byId('adelheid', 'c_1055_srt2');
    const k = kitInput('adelheid', fairy);
    const col = estimateColumn(null, input, k);
    expect(col.rows.normal).toBeUndefined();
    expect(col.rows.shield).toBeCloseTo(0.3 * (500 + 0.5 * 300) * 1.0, 6);
    expect(rowLabel('shield', k)).toBe("Shield (Fairy's Protection, 100%)");
  });

  it('a damage bonus for a card without damage says the card deals no damage', () => {
    const amorphous = relicData.items.find((i) => i.id === 'eq_pub_031')!;
    const col = estimateColumn(amorphous, input, kitInput('adelheid', byId('adelheid', 'c_1055_srt4')));
    expect(col.applies.status).toBe('none');
    expect(col.applies.text).toMatch(/Once Upon A Time deals no damage/);
  });
});

describe('5.0.130 picker page', () => {
  it('groups by Starting / Unique / Ego / Created and split, marks the main card and copies', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), 'Amorphous Cube');
    await user.click(document.querySelector('[data-testid="relic-compare-eq_pub_031"]') as HTMLElement);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'adelheid');
    await user.click(screen.getByTestId('relic-damage-change-card'));
    const picker = screen.getByTestId('relic-card-picker');
    expect(Array.from(picker.querySelectorAll('.card-picker-title')).map((t) => t.textContent)).toEqual(['Starting cards', 'Unique cards', 'Ego', 'Created and split cards']);
    const notes = within(picker).getAllByTestId('relic-card-option-note').map((n) => n.textContent);
    expect(notes.some((n) => /^Main card · Defense-Based Damage/.test(n ?? ''))).toBe(true);
    expect(notes.some((n) => /x2 in the deck/.test(n ?? ''))).toBe(true);
    expect(screen.getByTestId('relic-damage-change-card').textContent).toMatch(/Change card \(15\)/);
    await user.click(screen.getByTestId('relic-card-option-c_1055_srt4'));
    expect(screen.getByTestId('relic-damage-card-summary').textContent).toMatch(/This card has no damage value to estimate here/);
  });
});

describe('5.0.130 review fixes', () => {
  it("the default main card never moves a Shield / Heal row (Owen, Tiphera, Narja)", () => {
    for (const id of ['owen', 'tiphera', 'narja']) {
      const kit = kitOf(id);
      const k = kitInput(id, mainCard(kit)!);
      for (const kind of ['shield', 'heal'] as const) expect(rowCardFor(k, kind)?.card.id, `${id} ${kind}`).toBe(bestCardFor(kit, kind)?.card.id);
    }
  });

  it("Khalipe's Absolute Protection (X-cost Shield): X is worked out and the Shield row is % x X", () => {
    const card = byId('khalipe', 'c_1008_uni4');
    const col = estimateColumn(null, input, kitInput('khalipe', card));
    expect(col.x).toBe(3);
    const pct = card.effects.find((e) => e.kind === 'shield')!.value;
    expect(rowCardFor(kitInput('khalipe', card), 'shield')).toMatchObject({ card: { id: 'c_1008_uni4' }, value: pct * 3 });
  });

  it('a Fixed Damage card is not called "deals no damage"', () => {
    // A character without Extra Attack / DoT rows (those would still show the bonus) that has a Fixed Damage card.
    const owner = Object.keys(gd.characterById).find((id) => { const kit = kitOf(id); const ab = kitAbilities(kit, []); return !ab.extra && !ab.dot && kit.some((c) => c.role !== 'epiphany' && c.effects.some((e) => e.kind === 'damage' && !e.status) && !damageParts(c).length); })!;
    const fixed = kitOf(owner).find((c) => c.role !== 'epiphany' && c.effects.some((e) => e.kind === 'damage' && !e.status) && !damageParts(c).length)!;
    const amorphous = relicData.items.find((i) => i.id === 'eq_pub_031')!;
    const text = estimateColumn(amorphous, input, kitInput(owner, fixed)).applies.text;
    expect(text).toMatch(/Fixed or changes in the fight/);
    expect(text).not.toMatch(/deals no damage/);
  });

  it('created epiphany cards are named after their base card; status-only cards say so', () => {
    const kit = kitOf('sereniel');
    const maker = kit.find((c) => (c.gives ?? []).some((id) => kit.find((k) => k.id === id)?.role === 'epiphany'));
    if (maker) expect(cardSummary(kit, maker)).toMatch(/creates .+, Epiphany \d/);
    const statusOnly = Object.keys(gd.characterById).flatMap((id) => kitOf(id).map((c) => ({ id, c }))).find(({ c }) => c.role !== 'epiphany' && !hasNumbers(c) && c.effects.some((e) => e.status && e.kind === 'damage'))!;
    expect(cardSummary(kitOf(statusOnly.id), statusOnly.c)).toMatch(/Damage through a status/);
  });
});
