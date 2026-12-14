import { describe, expect, it } from 'vitest';
import { averageRoll } from '@/domain/calc/buildRank';
import { ROLL_UNITS } from '@/domain/calc/objectives';
import { meanRoll } from '@/domain/calc/rolls';
import { bundledGameData } from '@/domain/gameData';

const gd = bundledGameData();

// 5.0.137: one average-roll table (exact mean of the legendary range) behind piece grades and guide scores.
describe('one exact mean roll table (5.0.137)', () => {
  it('averageRoll is the exact mean for every sub-stat in the pool', () => {
    for (const stat of gd.substatPool) {
      const r = gd.substatRolls[stat]!.legendary!;
      expect(averageRoll(gd, stat), stat).toBeCloseTo((r.min + r.max) / 2, 9);
      expect(averageRoll(gd, stat), stat).toBe(meanRoll(stat));
    }
  });

  it('ROLL_UNITS comes from the same table', () => {
    const unitOf: Record<string, string> = { atk: 'atkFlat', def: 'defFlat', hp: 'hpFlat', critRate: 'critRate', critDmg: 'critDmg', egoRecovery: 'egoRecovery', extraDmg: 'extraDmg', dotDmg: 'dotDmg' };
    for (const [fin, stat] of Object.entries(unitOf)) expect(ROLL_UNITS[fin as keyof typeof ROLL_UNITS], fin).toBe(averageRoll(gd, stat as never));
  });

  it('flat ATK is 6.5 and nothing is rounded to its step', () => {
    expect(averageRoll(gd, 'atkFlat')).toBe(6.5);
    expect(averageRoll(gd, 'egoRecovery')).toBe(3.5);
    expect(averageRoll(gd, 'atkPct')).toBeCloseTo(1.05, 12);
    expect(averageRoll(gd, 'extraDmg')).toBeCloseTo(3.05, 12);
    for (const stat of gd.substatPool) {
      const r = gd.substatRolls[stat]!.legendary!;
      // a rounded table would put every mean on the step grid; at least the half-step ones must not be
      if (Math.round(((r.min + r.max) / 2 / r.step) * 1e6) % 1e6 !== 0) expect(Math.abs(averageRoll(gd, stat) / r.step - Math.round(averageRoll(gd, stat) / r.step))).toBeGreaterThan(0.4);
    }
  });

  it('stats that are not sub-stats have no mean roll', () => {
    expect(averageRoll(gd, 'passionDmg')).toBe(0);
    expect(meanRoll('passionDmg')).toBe(0);
  });
});
