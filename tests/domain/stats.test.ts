import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { conditionalFromSets, makeEvaluator, priorityWeights, weightsFromProfile, type ObjectiveConfig } from '@/domain/calc/objectives';
import { summarizeSets } from '@/domain/calc/sets';
import type { CharacterState, Fragment, SlotId, StatId } from '@/domain/types';

const gd = bundledGameData();
const T = '2026-10-12T00:00:00.000Z';

function frag(id: string, slot: SlotId, setId: string, main: [StatId, number], subs: [StatId, number][], level = 5): Fragment {
  return {
    id,
    slot,
    setId,
    rarity: 'legendary',
    level,
    mainStat: { stat: main[0], value: main[1] },
    substats: subs.map(([stat, value]) => ({ stat, value })),
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'manual', at: T },
    createdAt: T,
    updatedAt: T,
  };
}

const renoaState: CharacterState = {
  ...defaultCharacterState(gd, 'renoa'),
  partner: { name: 'Test partner', atk: 100, def: 20, hp: 40, atkPct: 10, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 },
  affection: { atk: 5, def: 0, hp: 0 },
};

const build = [
  frag('a', 'shock', 'black-wing', ['atkFlat', 22], [['critRate', 2.0], ['atkPct', 1.3], ['critDmg', 4.0], ['hpFlat', 12]]),
  frag('b', 'ideal', 'black-wing', ['critRate', 27], [['atkFlat', 8]]),
  frag('c', 'desire', 'executioners-tool', ['voidDmg', 16], [['extraDmg', 3.4]]),
  frag('d', 'imagination', 'executioners-tool', ['atkPct', 25], [['defFlat', 5]]),
];

describe('stat calculator (Prydwen formula)', () => {
  const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

  it('uses level-60 base stats and maxed stat potentials by default', () => {
    const p = prepareCharacter(gd, 'renoa', undefined, settings);
    expect(p.base).toEqual({ atk: 491, def: 155, hp: 329 });
    expect(p.baseSource).toBe('game-data');
    expect(p.potential.critRate).toBeCloseTo(10, 10);
    expect(p.potential.critDmg).toBeCloseTo(12, 10);
  });

  it('computes final ATK/DEF/HP with memory %, flat, partner, affection and outer multipliers', () => {
    const p = prepareCharacter(gd, 'renoa', renoaState, settings);
    const s = computeBuildStats(gd, p, build);
    // Final ATK = ((Base + Partner) x (1 + Memory% + Potential%) + Memory flat + Affection) x (1 + Partner%) + Other flat
    const memPct = 25 + 1.3 + 12; // Imagination main + sub + Black Wing 2pc
    const expectedAtk = ((491 + 100) * (1 + memPct / 100) + (22 + 8) + 5) * (1 + 10 / 100);
    expect(s.finals.atk).toBeCloseTo(expectedAtk, 9);
    expect(s.finals.def).toBeCloseTo((155 + 20) + 5, 9);
    expect(s.finals.hp).toBeCloseTo((329 + 40) + 12, 9);
    expect(s.finals.critRate).toBeCloseTo(3 + 10 + 27 + 2.0, 9);
    expect(s.finals.critDmg).toBeCloseTo(125 + 12 + 4.0 + 25, 9);
    expect(s.finals.voidDmg).toBeCloseTo(16, 9);
    expect(s.finals.extraDmg).toBeCloseTo(3.4, 9);
    expect(s.finals.passionDmg).toBe(0);
    const atkTotal = s.breakdown.atk.find((l) => l.kind === 'total');
    expect(atkTotal?.value).toBeCloseTo(expectedAtk, 9);
  });

  it('supports the alternative formula where partner flat stats are not scaled by Memory %', () => {
    const p = { ...prepareCharacter(gd, 'renoa', renoaState, settings), partnerFlatScaled: false };
    const s = computeBuildStats(gd, p, build);
    expect(s.finals.atk).toBeCloseTo((491 * (1 + 38.3 / 100) + 100 + 30 + 5) * 1.1, 9);
  });

  it('uses player-entered base stats when present, and warns when none exist', () => {
    const custom = prepareCharacter(gd, 'renoa', { ...renoaState, baseStats: { atk: 300, def: 100, hp: 200 } }, settings);
    expect(custom.baseSource).toBe('user');
    expect(custom.base.atk).toBe(300);
    const noData = { ...gd, characterById: { ...gd.characterById, anika: { ...gd.characterById.anika, baseStats: null } } };
    const missing = prepareCharacter(noData, 'anika', undefined, settings);
    expect(missing.baseSource).toBe('missing');
    expect(missing.warnings.length).toBeGreaterThan(0);
  });

  it('counts Potential nodes missing from an older saved state as maxed', () => {
    // A character saved before its nodes were in the game data has no entry for them.
    const p = prepareCharacter(gd, 'olga', { ...defaultCharacterState(gd, 'olga'), potentialLevels: {} }, settings);
    expect(p.potential.critRate).toBe(10);
    expect(p.potential.critDmg).toBe(12);
  });

  it('respects the chosen potential level', () => {
    const p = prepareCharacter(gd, 'renoa', { ...renoaState, potentialLevels: { '5': 2, '6': 0 } }, settings);
    expect(p.potential.critRate).toBeCloseTo(4, 10);
    expect(p.potential.critDmg).toBe(0);
  });
});

describe('set bonuses', () => {
  const four = ['shock', 'suppression', 'denial', 'ideal'].map((slot, i) => frag(`bw${i}`, slot as SlotId, 'black-wing', [slot === 'ideal' ? 'atkPct' : slot === 'shock' ? 'atkFlat' : slot === 'suppression' ? 'defFlat' : 'hpFlat', 10], []));

  it('activates a 2-piece bonus once by default even with 4 pieces', () => {
    const s = summarizeSets(gd, four, 'once');
    expect(s.active).toHaveLength(1);
    expect(s.active[0].multiplicity).toBe(1);
  });

  it('can stack 2-piece bonuses per threshold when configured', () => {
    const s = summarizeSets(gd, four, 'perThreshold');
    expect(s.active[0].multiplicity).toBe(2);
  });

  it('needs all 4 pieces for a 4-piece set and keeps conditional effects off the character screen', () => {
    const three = four.slice(0, 3).map((f) => ({ ...f, setId: 'conquerors-aspect' }));
    expect(summarizeSets(gd, three, 'once').active).toHaveLength(0);
    const fourConq = four.map((f) => ({ ...f, setId: 'conquerors-aspect' }));
    const s = summarizeSets(gd, fourConq, 'once');
    expect(s.active.map((a) => a.setId)).toEqual(['conquerors-aspect']);
    const p = prepareCharacter(gd, 'renoa', undefined, { critModel: 'default', setBonusStacking: 'default' });
    const stats = computeBuildStats(gd, p, fourConq);
    expect(stats.finals.critDmg).toBeCloseTo(125 + 12, 9); // +35% only applies in combat to 1-cost cards
    const cfg = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0, dot: 0 }, uptimes: { 'conquerors-aspect#0': 0.5 }, weights: {} } as ObjectiveConfig;
    expect(conditionalFromSets(s.active, cfg).critDmg).toBeCloseTo(17.5, 9);
    // The Damage goal (one hit) counts an effect that can be on in full.
    expect(conditionalFromSets(s.active, { ...cfg, kind: 'damage' }).critDmg).toBeCloseTo(35, 9);
  });
});

describe('objectives', () => {
  // Potential 7 off: Renoa's lifts her Dirge Bullets (her Extra Attacks), which these formula checks leave out.
  const p = { ...prepareCharacter(gd, 'renoa', renoaState, { critModel: 'default', setBonusStacking: 'default' }), potential7: [] };
  const s = computeBuildStats(gd, p, build);
  // Weighted stats on the kit basis: expected damage over the damage parts. With no combat-only bonuses
  // and no Potential 7, it equals the pre-5.0.10
  // Damage estimate exactly: one ATK x 0.36 x element x (1 + share x Extra DMG%) x averaged crit.
  const base: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0.9, dot: 0 }, uptimes: {}, weights: {} };

  it("estimates expected kit damage with the ATK-based formula and the game's constant 0.36", () => {
    const ev = makeEvaluator(gd.formulas, p, base);
    const f = s.finals;
    const expected = f.atk * 0.36 * (1 + 16 / 100) * (1 + (0.9 * 3.4) / 100) * (1 + 0.42 * (1.66 - 1));
    expect(ev.score(f, conditionalFromSets(s.sets.active, base))).toBeCloseTo(expected, 9);
    expect(ev.exact).toBe(false);
  });

  it('supports the alternative crit model (displayed Crit DMG is a bonus on top of 100%)', () => {
    const ev = makeEvaluator(gd.formulas, { ...p, critModel: 'bonusAddedToOne' }, base);
    const f = s.finals;
    const expected = f.atk * 0.36 * 1.16 * (1 + 0.9 * 0.034) * (1 + 0.42 * 1.66);
    expect(ev.score(f, conditionalFromSets(s.sets.active, base))).toBeCloseTo(expected, 9);
  });

  it('uses the DEF-based damage formula for DEF scalers', () => {
    const ev = makeEvaluator(gd.formulas, p, { ...base, scaling: 'def', damageMix: { extraAttack: 0, dot: 0 } });
    const f = s.finals;
    const expected = (0.3 * f.atk + 2.1 * f.def) * 0.36 * 1.16 * (1 + 0.42 * 0.66);
    expect(ev.score(f, conditionalFromSets(s.sets.active, base))).toBeCloseTo(expected, 9);
  });

  it('Damage is one critical hit of a basic 100% damage card (a direct hit), whatever the damage mix', () => {
    const dmg = { ...base, kind: 'damage' as const };
    const ev = makeEvaluator(gd.formulas, p, dmg);
    const f = s.finals;
    // Crit Rate does not matter for one critical hit; the displayed 166% Crit DMG is the multiplier.
    // Extra DMG% does not apply: the reference is a direct hit even though this mix is 90% Extra Attacks.
    const expected = f.atk * 0.36 * 1.16 * 1.66;
    expect(ev.score(f, conditionalFromSets(s.sets.active, dmg))).toBeCloseTo(expected, 9);
    expect(ev.score({ ...f, critRate: f.critRate + 30 }, conditionalFromSets(s.sets.active, dmg))).toBeCloseTo(expected, 9);
    expect(ev.score({ ...f, extraDmg: f.extraDmg + 20 }, conditionalFromSets(s.sets.active, dmg))).toBeCloseTo(expected, 9);
  });

  it('Guide-basis Weighted stats keeps the guide weights (supports)', () => {
    const ev = makeEvaluator(gd.formulas, p, { ...base, basis: 'guide', weights: { atk: 1 } });
    expect(ev.unitLabel).toBe('preset score');
    expect(ev.score(s.finals, conditionalFromSets([], base))).toBeCloseTo((s.finals.atk - ev.baseline.atk) / 6.5, 9);
  });

  it('computes shield/heal power: 0.3 x (Base DEF + 0.5 x Additional DEF)', () => {
    const ev = makeEvaluator(gd.formulas, p, { ...base, kind: 'shield' });
    expect(ev.score(s.finals, conditionalFromSets([], base))).toBeCloseTo(0.3 * (155 + 0.5 * (180 - 155)), 9);
    expect(ev.exact).toBe(true);
  });

  it('turns priority strings into documented weights', () => {
    expect(priorityWeights([
      { stats: ['critRate'], rel: null },
      { stats: ['critDmg', 'atkFlat'], rel: '>' },
      { stats: ['atkPct'], rel: '>=' },
    ])).toEqual({ critRate: 1, critDmg: 0.75, atkFlat: 0.75, atkPct: 0.675 });
    // A build whose sub-stat order is Extra DMG >= Crit Chance and whose Desire list leads with Void DMG (the game's own list, ordered by the math, gives other numbers).
    const base = gd.profileById['renoa--game'];
    const w = weightsFromProfile({ ...base, substats: { raw: '', tiers: [{ stats: ['extraDmg'], rel: null }, { stats: ['critRate'], rel: '>=' }] }, mainStats: { ...base.mainStats, desire: { raw: '', tiers: [{ stats: ['voidDmg'], rel: null }] } } }, 'void');
    expect(w.extraDmg).toBe(1);
    expect(w.voidDmg).toBe(1);
    expect(w.critRate).toBeCloseTo(0.9, 9);
  });
});
