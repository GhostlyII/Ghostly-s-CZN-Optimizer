import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, withEpiphany } from '@/domain/relics/kit';
import { averageHit, ifStacksText, kitGain, REFERENCE_INPUT, stackBreakEven, stacksProvider } from '@/domain/relics/kitGain';
import { relicLineKey } from '@/domain/relics/relicCombat';
import { relicData } from '@/domain/relics/relics';

// 5.0.141 P2: the stack counter in the Relics compare estimate and in the advisor's gain.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const OPE = relic('eq_ds05_007');
const JEWEL = relic('eq_pub_036'); // Heart of the Jewel: X is applied as X+1
const input: EstimateInput = { ...REFERENCE_INPUT, egoType: 'BLUE', critRate: 70, critDmg: 200 };

// Rossweisse, Flicker Blade at Epiphany 5, 9 AP spent (the example the compare is read with).
const kit = kitOf('rossweisse');
const flicker = withEpiphany(kit, kit.find((c) => c.id === 'c_30134_srt4')!, 5);
const kitIn = (stacks?: KitInput['stacks']): KitInput => ({ name: 'Rossweisse', kit, card: flicker, abilities: kitAbilities(kit, [flicker, ...kit.filter((c) => c.role === 'epiphany')]), ap: 9, enemies: 1, stacks });
const at = (n: number): KitInput['stacks'] => (e) => (e.maxStacks ? { count: n, max: e.maxStacks } : null);

describe('stacking effects in the compare estimate', () => {
  it('the Applies row says how many stacks count, never plain "Always"', () => {
    const max = estimateColumn(OPE, input, kitIn(at(10)));
    expect(max.applies.status).toBe('always');
    expect(max.applies.text).toBe('Always · 10 Bind stacks counted (max)');
    const four = estimateColumn(OPE, input, kitIn(at(4)));
    expect(four.applies.text).toBe('Always · 4 of 10 Bind stacks');
    const zero = estimateColumn(OPE, input, kitIn(at(0)));
    expect(zero.applies.text).toBe('Always · 0 of 10 Bind stacks');
    // A piece without stacks keeps its plain wording.
    expect(estimateColumn(JEWEL, input, kitIn(at(3))).applies.text).not.toMatch(/stack/);
  });

  it('each stack adds +3% Crit DMG to the Critical hit and nothing to the plain Hit', () => {
    const cols = [0, 1, 2, 5, 10].map((n) => estimateColumn(OPE, input, kitIn(at(n))));
    const hit = cols[0].rows.normal!;
    for (const c of cols) expect(c.rows.normal).toBeCloseTo(hit, 6);
    // The game's Critical Damage is the displayed total multiplier here: 200% -> 203% per stack above zero.
    const per = (cols[1].rows.crit! - cols[0].rows.crit!) / hit;
    expect(per).toBeCloseTo(0.03, 9);
    expect((cols[2].rows.crit! - cols[0].rows.crit!) / hit).toBeCloseTo(0.06, 9);
    expect((cols[4].rows.crit! - cols[0].rows.crit!) / hit).toBeCloseTo(0.3, 9);
  });

  it('without a counter provider a stacking effect still counts once (older callers)', () => {
    const plain = estimateColumn(OPE, input, kitIn());
    const one = estimateColumn(OPE, input, kitIn(at(1)));
    expect(plain.rows.crit).toBeCloseTo(one.rows.crit!, 9);
  });

  it('the shared counter: the saved relicLines setting is what the provider reads', () => {
    const stacks = stacksProvider(OPE, 'rossweisse', { relicLines: { [relicLineKey(OPE.id, 0)]: { stacks: 7 } } });
    expect(stacks(OPE.effects![0])).toEqual({ count: 7, max: 10 });
    expect(stacksProvider(OPE, 'rossweisse')(OPE.effects![0])).toEqual({ count: 10, max: 10 });
  });
});

describe('break-even against Heart of the Jewel', () => {
  // An independent recomputation: the average hit of each column from its own rows, the stack count swept by hand.
  const avg = (item: typeof OPE, n: number | null) => {
    const col = estimateColumn(item, input, kitIn(n === null ? undefined : at(n)));
    const p = Math.min(1, input.critRate / 100);
    return Math.round(col.rows.normal! * (1 - p) + col.rows.crit! * p);
  };

  it('is the first stack count whose average hit is higher, as a direct sweep finds it', () => {
    const target = avg(JEWEL, null);
    let direct: number | null = null;
    for (let n = 0; n <= 10; n++) if (avg(OPE, n) > target) { direct = n; break; }
    const be = stackBreakEven(OPE, JEWEL, input, kitIn(), 'rossweisse')!;
    expect(be.max).toBe(10);
    expect(be.from).toBe(direct);
    // Pinned: with 70% Crit Chance and 200% Crit DMG, 9 stacks (+27% Crit DMG) pass Heart of the Jewel's X+1 for Flicker Blade (Epiphany 5, 9 AP).
    expect(direct).toBe(9);
    // The picture must be a real crossing for this case (neither "always" nor "never"), else the sweep above proves little.
    expect(direct).not.toBeNull();
    expect(direct).toBeGreaterThan(0);
    expect(be.text).toBe(`Overloaded Power Engine beats Heart of the Jewel from ${direct} stack${direct === 1 ? '' : 's'}`);
    // One stack fewer does not beat it.
    expect(avg(OPE, direct! - 1)).toBeLessThanOrEqual(target);
  });

  it('says "at every stack count" when the stacking piece wins with none, and "never" when it cannot win', () => {
    // A piece that lowers damage: even 0 stacks of the engine (which adds nothing) beat it.
    const weak = { ...relic('eq_pub_031'), name: 'Weak', effects: [{ ...relic('eq_pub_031').effects![0], value: -50, condition: null }] };
    expect(stackBreakEven(OPE, weak, input, kitIn(), 'rossweisse')!.text).toBe('Overloaded Power Engine beats Weak at every stack count');
    const huge = { ...relic('eq_pub_031'), name: 'Huge', effects: [{ ...relic('eq_pub_031').effects![0], value: 9000 }] };
    const never = stackBreakEven(OPE, huge, input, kitIn(), 'rossweisse')!;
    expect(never.from).toBeNull();
    // Wording only (render check 5.0.141): "never beats" reads as plain English; the case tested is the same.
    expect(never.text).toBe("Overloaded Power Engine doesn't beat Huge at any stack count (max 10)");
  });

  it('has no line for a piece without a stack maximum', () => {
    expect(stackBreakEven(JEWEL, OPE, input, kitIn(), 'rossweisse')).toBeNull();
  });
});

describe('the advisor counts a stacking effect at its resolved stacks', () => {
  it("Rossweisse (Sword Tassel makes Bind): the piece is always on, with a gain and no 'not ranked' note", () => {
    const g = kitGain(OPE, 'rossweisse', 'Rossweisse', 'justice');
    expect(g.gain).toBeGreaterThan(1);
    expect(g.notes.join(' ')).not.toMatch(/not ranked/);
  });

  it('a kit that makes no Bind card keeps it situational: no ranked gain, an if-met gain at the maximum', () => {
    const who = gd.characters.map((c) => c.id).find((id) => kitOf(id).some((c) => c.category === 'CARD_ATK') && !kitOf(id).some((c) => (c.role === 'created' || c.role === 'split') && c.talents.includes('TALENT_BIND')))!;
    const g = kitGain(OPE, who, gd.characterById[who].name, gd.characterById[who].attribute);
    expect(g.gain).toBeCloseTo(0, 9);
    expect(g.ifMet?.gain ?? 0).toBeGreaterThan(0);
  });

  it('the average hit helper is the one the ranking uses (crit chance capped at 100%)', () => {
    const col = estimateColumn(OPE, input, kitIn(at(10)));
    expect(averageHit(col, 250)).toBeCloseTo(col.rows.crit!, 9);
    expect(averageHit(col, -5)).toBeCloseTo(col.rows.normal!, 9);
  });
});

describe('review fixes: stack list from the resolver, if-met at the maximum with its count', () => {
  it('no break-even line when the stacks change nothing in the average hit (a stacking Max HP line on a damage card)', () => {
    // Same piece as the engine, but its stacking line is Max HP: the resolver still lists it as a stacking line, yet the hit does not move.
    const hp = { ...OPE, id: 'test_hp_stacker', name: 'HP Stacker', effects: [{ ...OPE.effects![0], kind: 'hpPct' as const, value: 5 }] };
    expect(stackBreakEven(hp, JEWEL, input, kitIn(), 'rossweisse')).toBeNull();
    // The real engine, whose stacks do move the Critical hit, still gets its line.
    expect(stackBreakEven(OPE, JEWEL, input, kitIn(), 'rossweisse')).not.toBeNull();
  });

  it('a piece whose effect is not a stat line the resolver knows gets no break-even (no counter either)', () => {
    const odd = { ...OPE, id: 'test_odd_stacker', name: 'Odd Stacker', effects: [{ ...OPE.effects![0], kind: 'hitAdd' as const, value: 1 }] };
    expect(stackBreakEven(odd, JEWEL, input, kitIn(), 'rossweisse')).toBeNull();
  });

  it('"if met" counts a situational stacking part at its maximum and says the count; the ranked gain stays at the player\'s stacks', () => {
    const who = gd.characters.map((c) => c.id).find((id) => kitOf(id).some((c) => c.category === 'CARD_ATK') && !kitOf(id).some((c) => (c.role === 'created' || c.role === 'split') && c.talents.includes('TALENT_BIND')))!;
    const g = kitGain(OPE, who, gd.characterById[who].name, gd.characterById[who].attribute);
    expect(g.gain).toBeCloseTo(0, 9);
    expect(g.ifMet?.stacks).toBe(10);
    expect(ifStacksText(g.ifMet)).toBe(' at 10 stacks');
    // Rossweisse's kit makes Bind: the piece is on at its stacks, so there is no "if met" part and no count to say.
    expect(kitGain(OPE, 'rossweisse', 'Rossweisse', 'justice').ifMet).toBeUndefined();
    expect(ifStacksText(undefined)).toBe('');
  });
});
