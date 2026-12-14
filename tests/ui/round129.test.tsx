// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, mainCard, type KitCard } from '@/domain/relics/kit';
import { kitGain } from '@/domain/relics/kitGain';
import { keywordInfo, keywordParts, statusInfo } from '@/domain/relics/relicKeywords';
import { relicData, relicStatsByStar } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

/**
 * 5.0.129 (the owner, 2026-11-28): explain unique relic effects (statuses such as Punishment) and show whether they change damage; Extra Attacks
 * crit (game tooltip); Shield Gain / Heal Amount only for the wearer's own cards ("... to cards").
 */
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 20, dotDmg: 10, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '', hp: 5000,
};
const kitInput = (id: string, card?: KitCard | null): KitInput => {
  const kit = kitOf(id);
  const c = card === undefined ? mainCard(kit) : card;
  return { name: gd.characterById[id]?.name ?? id, kit, card: c, abilities: kitAbilities(kit, c ? [c] : []), ap: 3, enemies: 1 };
};
/** Attack with the piece's own 5-star stat (a weapon adds Attack). */
const atkWith = (id: string) => {
  const s = relicStatsByStar(relic(id).slot, relic(id).rarity)[4];
  return input.atk + (s?.stat === 'attack' ? s.value : 0);
};

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.129 statuses and keywords from the game data', () => {
  it('Flame of Purification applies 1 Punishment (2 per turn) when a card is Exhausted; Punishment is 200% Fixed Damage on an ally Shield', () => {
    expect(relic('eq_dll_003').effects).toEqual([expect.objectContaining({ kind: 'status', status: 'cs00_0207', value: 1, frequency: '2 per turn', condition: 'cd_exh_oc_1' })]);
    expect(statusInfo('cs00_0207')).toMatchObject({ name: 'Punishment', parts: [expect.objectContaining({ value: 200, fixed: true, noCrit: true })] });
    expect(keywordInfo('punishment')?.text).toMatch(/When Shield is gained by allies, 200% Fixed Damage/);
  });

  it('status numbers are read from the game: Vulnerable +50% damage taken, Morale +20% Damage Amount per stack, Agony 50% Fixed DoT', () => {
    expect(statusInfo('cs00_0002')?.damageTaken).toBe(50);
    expect(statusInfo('cs00_0001')?.damageAmountPerStack).toBe(20);
    expect(statusInfo('cs00_0004')?.parts[0]).toMatchObject({ value: 50, fixed: true, dot: true });
    expect(keywordInfo('weaken')?.text).toBe('Decrease Damage Amount by 25%. When the effect is activated, decrease Weaken by 1.');
  });

  it('keyword parts: every word form, and short keywords only as whole words', () => {
    const parts = keywordParts('When a card is Exhausted, 1 Punishment on a random enemy', ['exhaust', 'punishment']);
    expect(parts.filter((p) => p.info).map((p) => p.text)).toEqual(['Exhausted', 'Punishment']);
    expect(keywordParts('apply 1 Vulnerable', ['ap']).some((p) => p.info)).toBe(false);
  });

  it('every keyword description has its numbers filled in (no raw game markup)', () => {
    for (const p of keywordParts('x', [])) expect(p.info).toBeUndefined();
    const all = relicData.items.flatMap((i) => i.lines.flatMap((l) => l.keywords ?? [])).map((k) => keywordInfo(k)).filter(Boolean);
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((k) => /[#{}$<>]| \.|(^|[^\d])%|--/.test(k!.text))).toEqual([]);
  });

  it('a status the text names gets the text\'s stacks; "random effects" are marked', () => {
    const statusesNamed = relicData.items.flatMap((i) => (i.effects ?? []).filter((e) => e.kind === 'status').map((e) => ({ i, e })));
    expect(statusesNamed.length).toBeGreaterThan(80);
    expect(relic('eq_pub_002').effects![0]).toMatchObject({ kind: 'status', value: 3 });
    const random = relicData.items.find((i) => i.name === 'Source of the Forbidden')!;
    expect(random.effects!.every((e) => e.random)).toBe(true);
  });
});

describe('5.0.129 estimate', () => {
  it('Flame of Purification never works for Arabella (no Exhaust) and says why', () => {
    const col = estimateColumn(relic('eq_dll_003'), input, kitInput('arabella'));
    expect(col.applies).toMatchObject({ status: 'never' });
    expect(col.applies.text).toMatch(/doesn't innately Exhaust/);
    expect(col.statuses).toEqual([expect.objectContaining({ name: 'Punishment', status: 'no' })]);
  });

  it('for an Exhaust character Punishment deals 200% x 0.36 x Attack Fixed Damage per trigger, with who gives the Shield', () => {
    const col = estimateColumn(relic('eq_dll_003'), input, kitInput('adelheid'));
    const st = col.statuses[0];
    expect(st).toMatchObject({ name: 'Punishment', stacks: 1, frequency: '2 per turn', status: 'counts' });
    expect(st.value).toBeCloseTo(2 * atkWith('eq_dll_003') * 0.36, 6);
    expect(st.detail).toMatch(/Fixed Damage each time it triggers/);
    expect(col.applies.status).toBe('when');
  });

  it("Vulnerable shows the column's hit with +50% damage taken; it is not added to the hit row", () => {
    const k = kitInput('arabella');
    const col = estimateColumn(relic('eq_nih_005'), input, k);
    expect(col.statuses[0].value).toBeCloseTo(col.rows.normal! * 1.5, 6);
    expect(col.rows.normal).toBeCloseTo(estimateColumn({ ...relic('eq_nih_005'), effects: [] }, input, k).rows.normal!, 6);
  });

  it('Morale shows the hit with +20% Damage Amount per stack; Agony 3 stacks x 50% Fixed DoT', () => {
    const k = kitInput('arabella');
    const bare = estimateColumn({ ...relic('eq_g04_ca_008'), effects: [] }, input, k);
    expect(estimateColumn(relic('eq_g04_ca_008'), input, k).statuses[0].value! / bare.rows.normal!).toBeCloseTo(1.4, 6);
    // Gastronomicon needs the wearer's own 2-Cost or higher Attack Card.
    const who = Object.keys(gd.characterById).find((id) => kitOf(id).some((c) => c.category === 'CARD_ATK' && c.cost >= 2 && c.role !== 'epiphany'))!;
    const agony = estimateColumn(relic('eq_pub_002'), input, kitInput(who)).statuses[0];
    expect(agony.status).toBe('counts');
    expect(agony.value).toBeCloseTo(3 * 0.5 * atkWith('eq_pub_002') * 0.36, 6);
  });

  it('a Fixed Damage proc gets its amount (Chaos Scripture 400% x 0.36 x Attack); Fixed Damage ignores Damage Amount', () => {
    const p = estimateColumn(relic('eq_chr_005'), input, kitInput('arabella')).procs[0];
    expect(p.value).toBeCloseTo(4 * input.atk * 0.36, 6);
  });

  it('Extra Attacks crit: the Extra Attack row has a critical row', () => {
    const col = estimateColumn(null, input, kitInput('nia'));
    expect(col.rows.extra).toBeGreaterThan(0);
    expect(col.rows.extraCrit).toBeCloseTo(col.rows.extra! * 1.5, 6);
  });

  it('Shield Gain never counts for a character whose own cards give no Shield', () => {
    const col = estimateColumn(relic('eq_tut_001'), input, kitInput('nia'));
    expect(col.applies.status).toBe('never');
    expect(col.applies.text).toMatch(/give no Shield/);
  });
});

describe('5.0.129 pages', () => {
  it('Relics cards underline keywords with the game description; the compare panel has a Status effects row', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), 'Flame of Purification');
    const card = screen.getByTestId('relic-eq_dll_003');
    const kw = within(card).getAllByTestId('relic-keyword');
    expect(kw.map((k) => k.textContent)).toEqual(expect.arrayContaining(['Exhausted', 'Punishment']));
    expect(kw.find((k) => k.textContent === 'Punishment')!.getAttribute('title')).toMatch(/200% Fixed Damage/);
    await user.click(screen.getByTestId('relic-compare-eq_dll_003'));
    await pickSearch(screen.getByTestId('relic-damage-who'), 'adelheid');
    const row = screen.getByTestId('relic-damage-statuses');
    expect(within(row).getByTestId('relic-status-counts').textContent).toMatch(/Punishment x1 \(2 per turn\)/);
    expect(document.body.textContent).not.toMatch(/not yet confirmed/);
  });
});

describe('5.0.129 review fixes', () => {
  it('a stack count that changes in the fight shows no flat number (Bloom: Stele of Heresy)', () => {
    const piece = relicData.items.find((i) => (i.effects ?? []).some((e) => e.kind === 'status' && e.valueType !== 'VALUE_COMMON'))!;
    const col = estimateColumn(piece, input, kitInput('arabella'));
    const st = col.statuses.find((x) => x.varies);
    expect(st?.value ?? null).toBeNull();
    expect(st?.detail).toMatch(/Stacks for each of/);
  });

  it('a status that changes no number does not make the Applies row say Always (Damage Reduction)', () => {
    const core = relicData.items.find((i) => i.name === 'Mutation: Corrupted Core')!;
    expect(core.effects!.map((e) => e.kind)).toEqual(['status']);
    expect(estimateColumn(core, input, kitInput('arabella')).applies.status).toBe('none');
  });

  it('the advisor sees a status that never triggers (Flame of Purification for Arabella)', () => {
    expect(kitGain(relic('eq_dll_003'), 'arabella', 'Arabella', gd.characterById.arabella.attribute).neverTriggers).toMatch(/doesn't innately Exhaust/);
  });

  it('Bug Killer keeps both Agony applications; Abyssal Bug Tooth says its 50% chance; random picks name every option', () => {
    expect(relic('eq_inv_005').effects!.filter((e) => e.kind === 'status')).toHaveLength(2);
    const tooth = estimateColumn(relic('eq_p_inv_003'), input, kitInput('arabella')).statuses[0];
    expect(tooth.detail).toMatch(/^50% chance\./);
    const cape = relicData.items.find((i) => i.name === 'Contaminated Cocoon Cape')!;
    expect(cape.effects!.find((e) => e.random)!.randomFrom).toEqual(['Agony', 'Vulnerable', 'Scorched']);
  });

  it('Counterattack lists its amounts in the game text order; Thorns has no "up to N times"', () => {
    const k = kitInput('adelheid');
    const counter = relicData.items.find((i) => (i.effects ?? []).some((e) => e.kind === 'status' && e.status === 'cs00_0157' && e.valueType === 'VALUE_COMMON'))!;
    const st = estimateColumn(counter, input, k).statuses.find((x) => x.name === 'Counterattack')!;
    const [a, b] = st.detail.match(/[\d,]+ or [\d,]+/)![0].split(' or ').map((n) => Number(n.replace(/,/g, '')));
    expect(a).toBeLessThan(b);
    const thorns = relicData.items.find((i) => (i.effects ?? []).some((e) => e.status === 'cs00_0009' && e.value > 1));
    if (thorns) expect(estimateColumn(thorns, input, k).statuses.find((x) => x.name === 'Thorns')!.detail).not.toMatch(/up to/);
  });
});
