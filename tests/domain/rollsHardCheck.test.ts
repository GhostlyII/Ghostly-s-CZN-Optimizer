import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { INITIAL_LINES, maxRollsPerSubstat, smallestRollCountFor, substatLineProblem, usualValueForRolls, validateFragment, type FragmentDraft } from '@/domain/calc/rolls';
import { generateFragments } from '@/domain/inventory/sample';

const gd = bundledGameData();

const base: FragmentDraft = {
  slot: 'ideal',
  setId: 'executioners-tool',
  rarity: 'legendary',
  level: 5,
  mainStat: { stat: 'critRate', value: 27 },
  substats: [
    { stat: 'critDmg', value: 6.4 },
    { stat: 'atkFlat', value: 13 },
    { stat: 'atkPct', value: 3.0 },
    { stat: 'extraDmg', value: 3.1 },
  ],
};

describe('sub-stat hard check', () => {
  it('accepts a legal fragment', () => {
    expect(validateFragment(gd, base).errors).toEqual([]);
  });
  it('rejects a value above the roll maximum with a plain reason', () => {
    const v = validateFragment(gd, { ...base, substats: [{ stat: 'critDmg', value: 99 }] });
    const n = maxRollsPerSubstat(gd, 'legendary');
    expect(v.errors).toContain(`Max for ${n} rolls is ${n * 4}%.`);
  });
  it('names the chosen roll count in the reason', () => {
    expect(substatLineProblem(gd, 'atkPct', 'legendary', 4, 3)).toBe('Max for 3 rolls is 3.9%.');
    expect(substatLineProblem(gd, 'atkPct', 'legendary', 3.9, 3)).toBeNull();
    expect(substatLineProblem(gd, 'atkPct', 'legendary', 2.3, 3)).toBe('Min for 3 rolls is 2.4%.');
  });
  it('rejects a value that falls in a gap between roll counts', () => {
    expect(substatLineProblem(gd, 'atkFlat', 'legendary', 9)).toMatch(/between 1 roll/);
    expect(validateFragment(gd, { ...base, substats: [{ stat: 'atkFlat', value: 9 }] }).errors.length).toBe(1);
  });
  it('rejects more rolls than the level allows', () => {
    const v = validateFragment(gd, {
      ...base,
      level: 0,
      substats: [
        { stat: 'critDmg', value: 12 },
        { stat: 'atkFlat', value: 24 },
      ],
    });
    expect(v.errors.some((e) => /at least \d+ rolls/.test(e))).toBe(true);
  });
  it('fills the usual value for N rolls and finds the smallest N for a value', () => {
    expect(usualValueForRolls(gd, 'atkPct', 'legendary', 3)).toBe(3.2);
    expect(usualValueForRolls(gd, 'atkFlat', 'legendary', 2)).toBe(13);
    expect(smallestRollCountFor(gd, 'atkPct', 'legendary', 3.2)).toBe(3);
    expect(smallestRollCountFor(gd, 'atkPct', 'legendary', 99)).toBeNull();
  });
});

describe('initial lines, roll budget and level limits', () => {
  const sub = (stat: 'critDmg' | 'atkFlat' | 'atkPct' | 'extraDmg' | 'hpFlat', value: number) => ({ stat, value });
  const four = [sub('critDmg', 2.4), sub('atkFlat', 5), sub('atkPct', 0.8), sub('extraDmg', 2.7)];
  it('a +0 Legendary with 4 lines is refused (every fragment starts with 3; Stove page, the owner 2026-12-03)', () => {
    expect(INITIAL_LINES.legendary).toEqual([3, 3]); // the one pin: change with the rule
    const v = validateFragment(gd, { ...base, level: 0, mainStat: { stat: 'critRate', value: 4.5 }, substats: four });
    expect(v.errors.length).toBeGreaterThan(0);
  });
  it('a +0 Rare with 4 lines is refused', () => {
    expect(INITIAL_LINES.rare[1]).toBeLessThan(4);
    const v = validateFragment(gd, { ...base, rarity: 'rare', level: 0, mainStat: { stat: 'critRate', value: 3 }, substats: [sub('critDmg', 1.3), sub('atkFlat', 4), sub('atkPct', 0.5), sub('extraDmg', 1.5)] });
    expect(v.errors).toContain('A +0 Rare fragment has at most 2 sub-stats.');
  });
  it('a 4-line Legendary at +3 can have 3 + 3 or 4 + 3 rolls in total', () => {
    const three = (extra: number) => [sub('critDmg', 2.4 * (1 + extra)), sub('atkFlat', 5), sub('atkPct', 0.8), sub('extraDmg', 2.7)];
    // 4 lines, 6 rolls (started with 3 lines)
    expect(validateFragment(gd, { ...base, level: 3, substats: three(2) }).errors).toEqual([]);
    expect(validateFragment(gd, { ...base, level: 3, substats: three(2) }).warnings.join(' ')).not.toMatch(/add up/);
    const top = INITIAL_LINES.legendary[1] + 3;
    // started with the most lines the rule allows
    expect(validateFragment(gd, { ...base, level: 3, substats: three(top - 4) }).warnings.join(' ')).not.toMatch(/add up/);
    // one roll more than the budget is refused
    expect(validateFragment(gd, { ...base, level: 3, substats: [sub('critDmg', 17), sub('atkFlat', 10), sub('atkPct', 0.8), sub('extraDmg', 2.7)] }).errors.join(' ')).toMatch(new RegExp(`at most ${top}`));
  });
  it('level limits: Rare +5 and Uncommon +4 refused, Rare +4 and Uncommon +3 valid', () => {
    const rare = (level: number): FragmentDraft => ({ ...base, rarity: 'rare', level, mainStat: { stat: 'critRate', value: 15 }, substats: [sub('critDmg', 1.3), sub('atkFlat', 4), sub('atkPct', 0.5), sub('extraDmg', 1.5)] });
    const unc = (level: number): FragmentDraft => ({ ...base, rarity: 'uncommon', level, mainStat: { stat: 'critRate', value: 6 }, substats: [sub('critDmg', 0.7), sub('atkFlat', 3), sub('atkPct', 0.2), sub('extraDmg', 0.5)] });
    expect(validateFragment(gd, rare(5)).errors.join(' ')).toMatch(/Level must be a whole number from 0 to 4/);
    expect(validateFragment(gd, unc(4)).errors.join(' ')).toMatch(/Level must be a whole number from 0 to 3/);
    expect(validateFragment(gd, rare(4)).errors).toEqual([]);
    expect(validateFragment(gd, unc(3)).errors).toEqual([]);
  });
  it('the rolls dropdown never offers more rolls than a rarity can reach', () => {
    expect(maxRollsPerSubstat(gd, 'uncommon')).toBe(1);
    expect(maxRollsPerSubstat(gd, 'rare')).toBe(3);
    expect(maxRollsPerSubstat(gd, 'legendary')).toBe(1 + 5 - (4 - INITIAL_LINES.legendary[1]));
  });
});

describe('every legal fragment still passes', () => {
  it('sample inventory (several seeds, all rarities)', () => {
    let bad = 0;
    for (const seed of [1, 2, 3, 20261012]) {
      for (const f of generateFragments(gd, { count: 600, seed })) if (validateFragment(gd, f).errors.length) bad++;
    }
    expect(bad).toBe(0);
  });

  // Optional: account files to check, read only. CZNO_REAL_DATA_FILES = paths separated by ';'. Nothing is printed.
  const accounts = (process.env.CZNO_REAL_DATA_FILES ?? '').split(';').map((x) => x.trim()).filter((p) => p && existsSync(p));
  it.skipIf(accounts.length === 0)('local account files (read only)', () => {
    for (const file of accounts) {
      const inv = (JSON.parse(readFileSync(file, 'utf8')).inventory ?? []) as FragmentDraft[];
      const rejected = inv.filter((f) => validateFragment(gd, f).errors.length > 0).length;
      expect(rejected).toBe(0);
    }
  });
});
