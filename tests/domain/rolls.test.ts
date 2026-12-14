import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { analyzeRolls, expectedSubstatCount, mainStatValueAt, pieceRank, possibleRollCounts, validateFragment, type FragmentDraft } from '@/domain/calc/rolls';
import { generateFragments } from '@/domain/inventory/sample';

const gd = bundledGameData();

const good: FragmentDraft = {
  slot: 'ideal',
  setId: 'executioners-tool',
  rarity: 'legendary',
  level: 5,
  mainStat: { stat: 'critRate', value: 27 },
  // 8 rolls in total: 2 + 2 + 3 + 1
  substats: [
    { stat: 'critDmg', value: 6.4 },
    { stat: 'atkFlat', value: 13 },
    { stat: 'atkPct', value: 3.0 },
    { stat: 'extraDmg', value: 3.1 },
  ],
};

describe('enhancement rules', () => {
  it('knows how many sub-stats a fragment has at each level', () => {
    expect(expectedSubstatCount(gd, 'legendary', 0)).toBe(3);
    expect(expectedSubstatCount(gd, 'legendary', 1)).toBe(4);
    expect(expectedSubstatCount(gd, 'rare', 0)).toBe(2);
    expect(expectedSubstatCount(gd, 'rare', 2)).toBe(4);
    expect(expectedSubstatCount(gd, 'uncommon', 3)).toBe(4);
  });

  it('finds which roll counts can produce a value', () => {
    expect(possibleRollCounts(gd, 'critRate', 'legendary', 2.0)).toEqual([1]);
    expect(possibleRollCounts(gd, 'critRate', 'legendary', 3.6)).toEqual([2, 3]);
    expect(possibleRollCounts(gd, 'critRate', 'legendary', 1.0)).toEqual([]);
    expect(possibleRollCounts(gd, 'critRate', 'legendary', 1.55)).toEqual([]);
    expect(possibleRollCounts(gd, 'atkFlat', 'uncommon', 6)).toEqual([1]);
    expect(possibleRollCounts(gd, 'atkFlat', 'uncommon', 7)).toEqual([]);
  });

  it('infers roll counts when they are unambiguous', () => {
    const a = analyzeRolls(gd, good);
    expect(a.consistent).toBe(true);
    expect(a.expectedTotal).toBe(8);
    expect(a.solutions.every((s) => s.reduce((x, y) => x + y, 0) === 8)).toBe(true);
  });

  it('returns exact main stats at +0 and max level and flags interpolated values', () => {
    expect(mainStatValueAt(gd, 'critRate', 'legendary', 0)).toEqual({ value: 4.5, exact: true });
    expect(mainStatValueAt(gd, 'critRate', 'legendary', 5)).toEqual({ value: 27, exact: true });
    // In between: the game's own gain per upgrade (+4.5% Crit Chance per level), exact.
    expect(mainStatValueAt(gd, 'critRate', 'legendary', 2)).toEqual({ value: 13.5, exact: true });
    expect(mainStatValueAt(gd, 'atkFlat', 'rare', 2)).toEqual({ value: 13, exact: true }); // 10 + 2 x 1.67
    // Every level's value lies on the published endpoints for every main stat and rarity.
    for (const [stat, byRarity] of Object.entries(gd.mainStatRanges)) {
      for (const [rarity, [lo, hi]] of Object.entries(byRarity!)) {
        expect(mainStatValueAt(gd, stat as never, rarity as never, 0)!.value, `${stat} ${rarity} +0`).toBeCloseTo(lo, 1);
        expect(mainStatValueAt(gd, stat as never, rarity as never, (gd.rarityById as Record<string, { maxLevel: number }>)[rarity].maxLevel)!.value, `${stat} ${rarity} max`).toBeCloseTo(hi, 1);
      }
    }
  });
});

describe('fragment validation', () => {
  it('accepts a legal fragment without warnings', () => {
    const v = validateFragment(gd, good);
    expect(v.errors).toEqual([]);
    expect(v.warnings).toEqual([]);
  });

  it('rejects a main stat the slot cannot roll', () => {
    const v = validateFragment(gd, { ...good, slot: 'shock' });
    expect(v.errors.join(' ')).toMatch(/cannot have/);
  });

  it('rejects duplicate sub-stats and a sub-stat equal to the main stat', () => {
    expect(validateFragment(gd, { ...good, substats: [...good.substats.slice(0, 3), { stat: 'critDmg', value: 2.4 }] }).errors.join(' ')).toMatch(/twice/);
    expect(validateFragment(gd, { ...good, substats: [...good.substats.slice(0, 3), { stat: 'critRate', value: 1.2 }] }).errors.join(' ')).toMatch(/both the main stat/);
  });

  it('rejects impossible levels and more than 4 sub-stats', () => {
    expect(validateFragment(gd, { ...good, level: 6 }).errors.length).toBeGreaterThan(0);
    expect(validateFragment(gd, { ...good, substats: [...good.substats, { stat: 'hpFlat', value: 10 }] }).errors.join(' ')).toMatch(/at most 4/);
  });

  it('warns about main stat / total mismatches and blocks impossible sub-stat values', () => {
    const offRange = validateFragment(gd, { ...good, mainStat: { stat: 'critRate', value: 30 } });
    expect(offRange.errors).toEqual([]);
    expect(offRange.warnings.join(' ')).toMatch(/outside the game's/);
    const badRoll = validateFragment(gd, { ...good, substats: [...good.substats.slice(0, 3), { stat: 'extraDmg', value: 2.0 }] });
    expect(badRoll.errors.join(' ')).toMatch(/Min for 1 roll is 2.7|between/);
    const wrongTotal = validateFragment(gd, { ...good, level: 3 });
    expect(wrongTotal.warnings.join(' ')).toMatch(/do not add up|published as/);
  });

  it('generated sample fragments always pass validation', () => {
    const frags = generateFragments(gd, { count: 300, seed: 42 });
    for (const f of frags) {
      const v = validateFragment(gd, f);
      expect(v.errors, f.id).toEqual([]);
      expect(v.warnings.filter((w) => !w.includes('published as')), f.id).toEqual([]);
    }
  });
});

describe('piece rank', () => {
  const gd = bundledGameData();
  const legendary = (level: number, subs: FragmentDraft['substats']) => ({ rarity: 'legendary' as const, level, substats: subs });
  it('needs both lucky rolls and upgrades for the top ranks', () => {
    // Every roll at its maximum on a +5 Legendary: SSS.
    const perfect = legendary(5, [
      { stat: 'critRate', value: 8, rolls: 4 },
      { stat: 'critDmg', value: 8, rolls: 2 },
      { stat: 'atkPct', value: 1.3, rolls: 1 },
      { stat: 'atkFlat', value: 8, rolls: 1 },
    ]);
    expect(pieceRank(gd, perfect)?.rank).toBe('sss');
    // The same luck at +0 (3 of 8 rolls) cannot reach the top.
    const fresh = legendary(0, [
      { stat: 'critRate', value: 2, rolls: 1 },
      { stat: 'critDmg', value: 4, rolls: 1 },
      { stat: 'atkPct', value: 1.3, rolls: 1 },
    ]);
    expect(['b', 'c']).toContain(pieceRank(gd, fresh)?.rank);
    // Every roll at its minimum on a +5 Legendary: F.
    const unlucky = legendary(5, [
      { stat: 'critRate', value: 4.8, rolls: 4 },
      { stat: 'critDmg', value: 4.8, rolls: 2 },
      { stat: 'atkPct', value: 0.8, rolls: 1 },
      { stat: 'atkFlat', value: 5, rolls: 1 },
    ]);
    expect(pieceRank(gd, unlucky)?.rank).toBe('f');
  });
});
