// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, mainCard, type KitCard } from '@/domain/relics/kit';
import { statusInfo } from '@/domain/relics/relicKeywords';
import { relicData } from '@/domain/relics/relics';

/** 5.0.131 (the owner, 2026-11-28): "I found another card that does not have its effects or damage calculated. I want every card to be calculated if possible." */
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '', hp: 5000,
};
const kitInput = (id: string, card?: KitCard): KitInput => {
  const kit = kitOf(id);
  const c = card ?? mainCard(kit)!;
  return { name: gd.characterById[id]?.name ?? id, kit, card: c, abilities: kitAbilities(kit, [c]), ap: 3, enemies: 1 };
};
const bare = (id: string) => ({ ...relic(id), effects: [] });

describe('5.0.131 every relic effect with a number is read', () => {
  it('no piece whose text has a damage, Shield, Heal or hit number is left without an effect (two explained exceptions)', () => {
    const pat = /\d+% [^.,|]*?(damage|shield|heal|recover|recovery)|\d+ hit|\d+ (punishment|agony|vulnerable|mark|morale|counterattack|scorched)/i;
    // Holy Object (Mutation): the 250% Fixed Shield belongs to the discarded Quietus card, not to the piece.
    const allowed = new Set(['eq_g03_ca_004']);
    const missing = relicData.items.filter((i) => !(i.effects ?? []).length && !allowed.has(i.id) && pat.test(i.lines.map((l) => l.text).join(' | '))).map((i) => i.name);
    expect(missing).toEqual([]);
  });

  it('Bloodstone of the Void: 6% DMG-Based Recovery of the Hit', () => {
    const k = kitInput('veronica');
    const col = estimateColumn(relic('eq_chr_006'), input, k);
    const p = col.procs.find((x) => x.label === 'DMG-Based Recovery')!;
    expect(p.value).toBeCloseTo(col.rows.normal! * 0.06, 6);
    expect(col.applies.status).not.toBe('none');
  });

  it('extra hits: Bloom: Resolute Gauntlets only for Basic Attack Cards; Mountain of Corpses once, on the first Attack Card', () => {
    const rapid = kitOf('veronica').find((c) => c.id === 'c_1033_srt1')!;
    const k = kitInput('veronica', rapid);
    const one = estimateColumn(bare('eq_chr_ca_015'), input, k).rows.normal!;
    expect(estimateColumn(relic('eq_chr_ca_015'), input, k).rows.normal! / one).toBeCloseTo(2, 6);
    const unique = kitOf('adelheid').find((c) => c.id === 'c_1055_uni3')!;
    const ku = kitInput('adelheid', unique);
    expect(estimateColumn(relic('eq_chr_ca_015'), input, ku).applies.status).toBe('never');
    // Luke's Chain Fire is a starting card but not a Basic one (the game's sort).
    const chain = kitOf('luke').find((c) => c.id === 'c_1004_srt4')!;
    expect(chain.basic).toBeUndefined();
    expect(estimateColumn(relic('eq_chr_ca_015'), input, kitInput('luke', chain)).applies.status).toBe('never');
    const mountain = estimateColumn(relic('eq_pub_ca_004'), input, ku);
    expect(mountain.rows.normal).toBeCloseTo(estimateColumn(bare('eq_pub_ca_004'), input, ku).rows.normal!, 6);
    expect(mountain.procs.find((p) => p.label === 'Extra hit')!.detail).toMatch(/^Once, on the first Attack Card/);
  });

  it('a chance of an extra hit is a separate line, not in the Hit row (The Destruction of Erysichthon 5%)', () => {
    const k = kitInput('veronica', kitOf('veronica').find((c) => c.id === 'c_1033_srt1')!);
    const col = estimateColumn(relic('eq_p_inv_004'), input, k);
    expect(col.rows.normal).toBeCloseTo(estimateColumn(bare('eq_p_inv_004'), input, k).rows.normal!, 6);
    const p = col.procs.find((x) => x.label === 'Extra hit')!;
    expect(p.detail).toMatch(/^5% chance/);
    expect(p.value).toBeCloseTo(col.rows.normal! * 2, 6);
  });

  it("Victor's Laurel raises Counterattack by 40%; Wings of Light by 3 Counter Surge x 30%; never without Counterattack", () => {
    expect(estimateColumn(relic('eq_arena_010'), input, kitInput('adelheid')).statuses[0].status).toBe('no');
    const who = Object.keys(gd.characterById).find((id) => kitOf(id).some((c) => c.role !== 'epiphany' && /counterattack/i.test(c.text)));
    if (!who) return;
    const k = kitInput(who);
    const counter = statusInfo('cs00_0157')!;
    const first = [...counter.parts].sort((a, b) => counter.text.indexOf(`${a.value}%`) - counter.text.indexOf(`${b.value}%`))[0];
    const laurel = estimateColumn(relic('eq_arena_010'), input, k).statuses[0];
    expect(laurel.title).toBe('Counterattack +40%');
    const plain = estimateColumn(relic('eq_p_dll_ca_005'), input, k).statuses[0];
    expect(plain.title).toBe('Counterattack +90%');
    expect(plain.value! / laurel.value!).toBeCloseTo(1.9 / 1.4, 6);
    expect(first.def).toBe(true);
  });

  it('Trumpet of Revelation +20% Damage Amount; Key to the Twisted Dream: 3 Morale = the Hit with +60%', () => {
    expect(relic('eq_dll_004').effects).toEqual([expect.objectContaining({ kind: 'damageAmount', value: 20 })]);
    const k = kitInput('adelheid');
    const key = estimateColumn(relic('eq_event_1055_01'), input, k);
    const morale = key.statuses.find((s) => s.name === 'Morale')!;
    expect(morale.value! / estimateColumn(bare('eq_event_1055_01'), input, k).rows.normal!).toBeCloseTo(1.6, 6);
  });

  it('Applies wording: a piece without any number says so; a description-only piece keeps "Only its 5-star stat"; Max HP only for Recover', () => {
    const k = kitInput('adelheid');
    const draw = relicData.items.find((i) => !(i.effects ?? []).length && i.lines.some((l) => (l.keywords ?? []).includes('draw')))!;
    expect(estimateColumn(draw, input, k).applies.text).toBe('No damage, Shield or Heal number');
    // the owner's old/new wording rule: the tooltip lists the game's wording (gameText, else text); `acts` still reads text.
    const reworded = { ...draw, lines: draw.lines.map((l, i) => (i === 0 ? { ...l, gameText: 'NEW WORDING LINE' } : l)) };
    const tip = estimateColumn(reworded, input, k).applies.detail;
    expect(tip.split('\n')[0]).toBe('NEW WORDING LINE');
    expect(tip).not.toContain(draw.lines[0].text);
    expect(estimateColumn(draw, input, k).applies.detail.split('\n')[0]).toBe(draw.lines[0].gameText ?? draw.lines[0].text);
    expect(estimateColumn(relic('eq_chr_ca_024'), input, k).applies.text).toBe('Only its 5-star stat');
    const sphere = relicData.items.find((i) => i.name === 'Sphere of Randomness')!;
    expect(estimateColumn(sphere, input, k).applies.text).toMatch(/only Recover amounts use it/);
  });
});
