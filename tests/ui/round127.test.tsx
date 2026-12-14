// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { damageScaleTerm } from '@/domain/calc/damageScale';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { damageCards, epiphaniesOf, kitAbilities, kitOf, mainCard, withEpiphany, type KitCard } from '@/domain/relics/kit';
import { kitGain } from '@/domain/relics/kitGain';
import { adviseRelics, advisorCharacter, judgeRelic } from '@/domain/relics/advisor';
import { KIT_CONDITIONS, MET_CONDITIONS } from '@/domain/relics/relicConditions';
import { relicCompareMatrix } from '@/domain/relics/rosterPicks';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount, zCharacterState } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '',
};
const kitInput = (id: string, card?: KitCard | null, over: Partial<KitInput> = {}): KitInput => {
  const kit = kitOf(id);
  const c = card === undefined ? mainCard(kit) : card;
  return { name: gd.characterById[id]?.name ?? id, kit, card: c, abilities: kitAbilities(kit, c ? [c] : []), ap: 3, enemies: 1, ...over };
};

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.127 data from the game rip', () => {
  it("Adelheid's kit has the game's numbers: Defense-Based Damage cards, shield cards and the Ego card that heals", () => {
    const kit = kitOf('adelheid');
    const byId = (id: string) => kit.find((c) => c.id === id)!;
    expect(byId('c_1055_srt1').effects[0]).toMatchObject({ kind: 'damage', value: 100, def: true });
    expect(byId('c_1055_uni3').effects[0]).toMatchObject({ kind: 'damage', value: 200, def: true });
    expect(byId('c_1055_uni4').effects[0]).toMatchObject({ kind: 'shield', value: 200 });
    expect(byId('c_1055_eps').name).toBe('Happy Ending');
    expect(byId('c_1055_eps').effects.map((e) => e.kind)).toEqual(['shield', 'heal']);
    expect(mainCard(kit)?.id).toBe('c_1055_uni3');
    expect(epiphaniesOf(kit, 'c_1055_uni3')).toHaveLength(5);
  });

  it('Rune Lance gives +25% Damage Amount, Shield Gain and Healing (one shared number), with its 5 AP condition', () => {
    const e = relic('eq_dll_002').effects!;
    expect(e.map((x) => [x.kind, x.value])).toEqual([['damageAmount', 25], ['shieldGain', 25], ['healAmount', 25]]);
    expect(e.every((x) => x.condition === 'cd_use_ap_accumulate_ge05')).toBe(true);
  });

  it('Branch of Eternity: Fixed Damage of 50% of the heal, on Heal or Recover; Heart of the Jewel X+1, Harmonization X+2', () => {
    expect(relic('eq_sec_010').effects).toEqual([expect.objectContaining({ kind: 'procDamage', value: 50, valueType: 'VALUE_TRIGGERED_PCT', condition: 'cd_usr_char_heal_cure_01' })]);
    expect(relic('eq_pub_036').effects).toEqual([expect.objectContaining({ kind: 'xAdd', value: 1 })]);
    expect(relic('eq_pub_ca_036').effects).toEqual([expect.objectContaining({ kind: 'xAdd', value: 2 })]);
  });

  it('every condition id in the relic data is sorted (kit check or counted as met): a new one fails here', () => {
    const ids = new Set(relicData.items.flatMap((i) => (i.effects ?? []).map((e) => e.condition).filter((c): c is string => !!c)));
    const unsorted = [...ids].filter((id) => !KIT_CONDITIONS[id] && !MET_CONDITIONS.has(id));
    expect(unsorted).toEqual([]);
  });

  it('the epiphany field is optional: older saved characters load unchanged', () => {
    const old = zCharacterState.parse({ characterId: 'adelheid' });
    expect(old.epiphanies).toBeUndefined();
    expect(zCharacterState.parse({ characterId: 'adelheid', epiphanies: { c_1055_uni3: 2 } }).epiphanies).toEqual({ c_1055_uni3: 2 });
  });
});

describe('5.0.127 kit-aware estimate', () => {
  it("Adelheid's damage scales on 2.1 x DEF + 0.3 x ATK, the optimizer's own formula", () => {
    const k = kitInput('adelheid');
    const none = estimateColumn(null, input, k);
    expect(none.rows.normal).toBeCloseTo(2 * damageScaleTerm(true, 1000, 800, input.defBased) * 0.36, 6);
  });

  it('an Attack weapon moves her damage only through the small 0.3 x ATK part', () => {
    const k = kitInput('adelheid');
    const weapon = relicData.items.find((i) => i.slot === 'weapon' && !(i.effects ?? []).length && i.lines.length === 0) ?? relicData.items.find((i) => i.slot === 'weapon' && !(i.effects ?? []).length)!;
    const none = estimateColumn(null, input, k).rows.normal!;
    const withW = estimateColumn({ ...weapon, effects: [] }, input, k).rows.normal!;
    const atkGain = withW - none;
    const stat = weapon ? (withW - none) / (2 * 0.3 * 0.36) : 0;
    expect(atkGain).toBeGreaterThan(0);
    // The same weapon on an Attack scaler gains 1 / 0.3 times as much per card %.
    const atkChar = gd.characters.map((c) => c.id).find((id) => { const m = mainCard(kitOf(id)); return m && !m.effects.some((e) => e.def); })!;
    const k2 = kitInput(atkChar);
    const pct = k2.card!.effects.filter((e) => e.kind === 'damage' && !e.fixed && !e.extra && !e.dot).reduce((s, e) => s + e.value * (e.hits ?? 1), 0) / 100;
    const g2 = estimateColumn({ ...weapon, effects: [] }, input, k2).rows.normal! - estimateColumn(null, input, k2).rows.normal!;
    expect(g2 / pct).toBeCloseTo(stat * 0.36, 4);
  });

  it("Rune Lance's +25% Shield gain counts (conditions are met): Adelheid's shield row x 1.25", () => {
    const k = kitInput('adelheid');
    const none = estimateColumn(null, input, k).rows.shield!;
    const rl = estimateColumn(relic('eq_dll_002'), input, k);
    expect(rl.rows.shield! / none).toBeCloseTo(1.25, 6);
    expect(rl.marks.shield).toBe(true);
  });

  it('the Branch proc triggers on any ally heal: Adelheid heals herself (Happy Ending); a non-healer needs a healer in the team', () => {
    const ad = estimateColumn(relic('eq_sec_010'), input, kitInput('adelheid'));
    expect(ad.procs[0]).toMatchObject({ status: 'triggers' });
    expect(ad.procs[0].detail).toContain('Happy Ending');
    const noHeal = gd.characters.map((c) => c.id).find((id) => kitOf(id).length && !kitAbilities(kitOf(id)).heals)!;
    const other = estimateColumn(relic('eq_sec_010'), input, kitInput(noHeal));
    expect(other.procs[0].status).toBe('triggers');
    expect(other.procs[0].detail).toMatch(/needs a healer in the team/);
  });

  it("an own-card trigger the kit can never cause says why (the owner's answer 4)", () => {
    // A piece whose every effect needs the wearer's own Exhaust, and a kit that never Exhausts.
    const piece = relicData.items.find((i) => (i.effects ?? []).length > 0 && i.effects!.every((e) => e.condition && KIT_CONDITIONS[e.condition] && /exh/.test(e.condition)))!;
    const who = gd.characters.map((c) => c.id).find((id) => kitOf(id).length && !kitAbilities(kitOf(id), kitOf(id).filter((c) => c.role === 'epiphany')).exhaust)!;
    const col = estimateColumn(piece, input, kitInput(who));
    expect([...col.notCounted, ...col.procs.map((p) => p.detail)].join(' ')).toMatch(/doesn't innately Exhaust cards/);
    expect(kitGain(piece, who, who, gd.characterById[who].attribute).neverTriggers).toMatch(/doesn't innately Exhaust cards/);
  });

  it('Rossweisse, Flicker Blade (Unbound): X = AP spent, +1 with Heart of the Jewel, +120% Damage Amount per X', () => {
    const kit = kitOf('rossweisse');
    const unbound = kit.find((c) => c.id === 'c_30134_srt4_rsp5')!;
    expect(withEpiphany(kit, kit.find((c) => c.id === 'c_30134_srt4')!, 5).id).toBe(unbound.id);
    const k = kitInput('rossweisse', unbound, { ap: 10 });
    const none = estimateColumn(null, input, k);
    const jewel = estimateColumn(relic('eq_pub_036'), input, k);
    expect(none.x).toBe(10);
    expect(jewel.x).toBe(11);
    expect(jewel.rows.normal! / none.rows.normal!).toBeCloseTo((1 + 1.2 * 11) / (1 + 1.2 * 10), 6);
  });

  it('effects limited to certain cards count only when the card qualifies, and say why otherwise', () => {
    const k = kitInput('adelheid');
    const hammer = estimateColumn(relic('eq_ds05_001') ?? relicData.items.find((i) => i.name === 'Runic Hammer')!, input, k);
    expect(hammer.notCounted.join(' ')).toMatch(/only for Unique cards/);
    const feather = estimateColumn(relic('eq_g03_ca_008'), input, k);
    expect(feather.notCounted.join(' ')).toMatch(/only for Celestial cards/);
  });

  it('"per enemy" effects follow the enemies picker', () => {
    const spear = relicData.items.find((i) => (i.effects ?? []).some((e) => e.perEnemy && e.kind === 'damageAmount'))!;
    const k1 = kitInput(gd.characters[0].id, undefined, { enemies: 1 });
    const k3 = { ...k1, enemies: 3 };
    const n = estimateColumn(null, input, k1).rows.normal!;
    const a = estimateColumn(spear, input, k1).rows.normal! - n;
    const b = estimateColumn(spear, input, k3).rows.normal! - n;
    expect(b).toBeGreaterThan(a);
  });

  it('the advisor uses the same kit check: a never-triggering piece is not a fit, and gain orders pieces of the same fit', () => {
    const piece = relicData.items.find((i) => (i.effects ?? []).length > 0 && i.effects!.every((e) => e.condition && KIT_CONDITIONS[e.condition] && /exh/.test(e.condition)))!;
    const who = gd.characters.find((c) => kitOf(c.id).length && !kitAbilities(kitOf(c.id), kitOf(c.id).filter((x) => x.role === 'epiphany')).exhaust)!;
    const adv = advisorCharacter(who.id, null, 'dps')!;
    const v = judgeRelic(piece, adv);
    expect(v.fit === 'no' || v.fit === 'unknown' || v.fit === 'team').toBe(true);
    expect(kitGain(relic('eq_sec_010'), 'adelheid', 'Adelheid', 'order').neverTriggers).toBeNull();
    // Among fitting pieces of one slot, a higher kit gain never ranks below a lower one at the same fit and basis.
    for (const slot of adviseRelics(advisorCharacter('adelheid', null, 'dps')!)) {
      const list = [slot.pick, ...slot.alternatives].filter((x): x is NonNullable<typeof x> => !!x && (x.fit === 'fits' || x.fit === 'partial'));
      for (let i = 1; i < list.length; i++) {
        if (list[i - 1].fit === list[i].fit && list[i - 1].basis === list[i].basis) expect((list[i - 1].gain?.gain ?? 0) + 0.06).toBeGreaterThanOrEqual(list[i].gain?.gain ?? 0);
      }
    }
  });

  it('review 5.0.127 data fixes: one copy per effect, value types, per enemy, X hits', () => {
    expect(relic('eq_arena_007').effects!.map((e) => [e.kind, e.value])).toEqual([['damageAmount', 15]]); // Harp of Conflict
    expect(relic('eq_ds04_008').effects!.map((e) => [e.kind, e.value])).toEqual([['critDmg', 30]]); // Raider's Scanning Gear
    expect(relic('eq_g04_010').effects!.find((e) => e.kind === 'damageAmount')!.perEnemy).toBeFalsy(); // Invader Observation Logs
    expect(relic('eq_inv_002').effects![0]).toMatchObject({ value: 6, perEnemy: true }); // Formica's Broken Spear
    // Key of Sleep: +40%, and its "-10% per target" part is not counted as a flat number.
    const k = kitInput('adelheid');
    const key = estimateColumn(relic('eq_ds03_006'), input, k);
    expect(key.rows.normal! / estimateColumn({ ...relic('eq_ds03_006'), effects: [] }, input, k).rows.normal!).toBeCloseTo(1.4, 6);
    expect(key.notCounted.join(' ')).toMatch(/changes with the number of targets/);
    // Fei's Soulfire Dance: 100% x (X+1) hits, so AP and Heart of the Jewel move it.
    const fei = kitOf('fei');
    const dance = fei.find((c) => c.id === 'c_30048_uni3')!;
    const k3 = kitInput('fei', dance, { ap: 3 });
    const n3 = estimateColumn(null, input, k3).rows.normal!;
    expect(estimateColumn(null, input, { ...k3, ap: 5 }).rows.normal! / n3).toBeCloseTo(6 / 4, 6);
    expect(estimateColumn(relic('eq_pub_036'), input, k3).rows.normal! / n3).toBeCloseTo(5 / 4, 6);
    // Nia's Extra Attack comes from a status her card applies, and now shows as an ability and a row.
    expect(kitAbilities(kitOf('nia')).extra).toBe(true);
  });

  it('the card picker lists the main card first, then the other damage cards (no epiphanies)', () => {
    const list = damageCards(kitOf('adelheid'));
    expect(list[0].id).toBe('c_1055_uni3');
    expect(list.every((c) => c.role !== 'epiphany')).toBe(true);
  });
});

describe('5.0.127 second review', () => {
  it('triggered effects use the number the piece shows (Incomprehensible Holy Object 80%, Branch of the Sacred Tree 35%)', () => {
    expect(relic('eq_g03_004').effects![0]).toMatchObject({ kind: 'procShield', value: 80 });
    expect(relic('eq_sec_003').effects![0]).toMatchObject({ kind: 'procDamage', value: 35 });
    // A value that changes in the fight is named, not shown as a flat number.
    const doll = estimateColumn(relic('eq_chr_019'), input, kitInput('nia'));
    expect(doll.procs[0].detail).toMatch(/for each of the cards in hand/);
  });

  it('All-Target and Attack-Card bonuses from the text reach only those cards', () => {
    const spear = relic('eq_inv_003').effects!.find((e) => e.value === 10)!;
    expect(spear.cards?.allTarget).toBe(true);
    const k = kitInput('adelheid'); // Truth Behind A Story is single-target
    expect(estimateColumn(relic('eq_inv_003'), input, k).notCounted.join(' ')).toMatch(/only for All-Target attacks/);
  });

  it('a bonus is checked against each row card: a Defense % marks damage rows only for Defense-Based damage', () => {
    const plain = relicData.items.find((i) => i.slot === 'accessory' && !(i.effects ?? []).length)!;
    const piece = { ...plain, effects: [{ kind: 'defPct' as const, eff: 'STAT_DEF_VALUE_ADD', value: 10, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER' }] };
    const atkChar = gd.characters.map((c) => c.id).find((id) => { const m = mainCard(kitOf(id)); return m && !m.effects.some((e) => e.def); })!;
    expect(estimateColumn(piece, input, kitInput(atkChar)).marks.normal).toBeFalsy();
    expect(estimateColumn(piece, input, kitInput('adelheid')).marks.normal).toBe(true);
  });

  it('saved epiphanies count for what the kit can do; split cards of an unchosen epiphany do not', () => {
    const kit = kitOf('renoa');
    const drawEp = kit.find((c) => c.role === 'epiphany' && c.effects.some((e) => e.kind === 'draw') && !kitAbilities(kit).draw);
    if (drawEp) expect(kitAbilities(kit, [drawEp]).draw).toBe(true);
    const nine = kitOf('nine');
    const splitOfEp = nine.find((c) => c.role === 'split' && c.of?.includes('_rsp'));
    if (splitOfEp) {
      const ep = nine.find((c) => c.id === splitOfEp.of)!;
      expect(kitAbilities(nine, [ep]).by.shields ?? '').not.toBe('');
    }
  });

  it('card text has no raw markup and "cannot deal Critical Hits" makes the critical rows equal the normal hit', () => {
    const texts = Object.values(gd.characters).flatMap((c) => kitOf(c.id).map((x) => x.text));
    expect(texts.filter((t) => /\{cal\}|#|\^/.test(t))).toEqual([]);
    const blade = relicData.items.find((i) => i.lines.some((l) => /cannot deal critical hits/i.test(l.text)))!;
    const col = estimateColumn(blade, input, kitInput(gd.characters[0].id));
    expect(col.rows.crit).toBeCloseTo(col.rows.normal!, 6);
  });

  it('a support build is judged on Shield / Heal, not on its own damage', () => {
    const halo = relic('eq_p_dll_004');
    const g = kitGain(halo, 'adelheid', 'Adelheid', 'order', true);
    expect(g.row).toBe('shield');
    expect(g.gain).toBeGreaterThan(0);
  });
});

describe('5.0.127 compare panel', () => {
  it('#189 / 5.0.133: never a Season row', () => {
    const weapons = relicData.items.filter((i) => i.slot === 'weapon');
    expect(relicCompareMatrix(weapons.slice(0, 4)).some((r) => r.label === 'Season')).toBe(false);
  });

  it('shows the card, saves the epiphany in account data, lists triggered effects and has no "no relic" label', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    const branch = relic('eq_sec_010');
    await user.type(screen.getByTestId('relic-search'), branch.name);
    const btn = document.querySelector(`[data-testid="relic-compare-${branch.id}"]`) as HTMLElement | null;
    expect(btn).not.toBeNull();
    await user.click(btn!);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'adelheid');
    // 5.0.128: the card is shown as a card face with its name (the Card dropdown became a card picker).
    expect(screen.getByTestId('relic-damage-card').textContent).toBe('Truth Behind A Story');
    expect(screen.getByTestId('relic-damage-card-line').textContent).toMatch(/Defense-Based Damage/);
    expect(within(screen.getByTestId('relic-damage-procs')).getByTestId('relic-proc-triggers').textContent).toMatch(/Happy Ending/);
    expect(screen.queryByTestId('relic-baseline')).toBeNull();
    expect(document.body.textContent).not.toMatch(/no relic:/);
    await user.click(screen.getByTestId('relic-damage-epiphany-2'));
    expect(useApp.getState().account.characters.adelheid.epiphanies).toEqual({ c_1055_uni3: 2 });
    await user.click(screen.getByTestId('relic-compare-clear'));
  });
});
