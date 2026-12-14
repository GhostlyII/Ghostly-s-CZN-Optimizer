import { describe, expect, it } from 'vitest';
import { combineRoster, rosterValue, ROSTER_TIER_TARGETS, type RosterBuild, type RosterMember } from '@/domain/optimizer/roster';
import type { BuildRank } from '@/domain/calc/buildRank';

// Round 1.0 follow-up (B4): Optimize roster puts required goals first; optional goals never change the roster.
const rank = (damagePercent: number, o: { required?: boolean; optional?: boolean; pieces?: number } = {}): BuildRank => {
  const reqOk = o.required ?? true;
  const optOk = o.optional ?? true;
  return {
    percent: damagePercent, rawPercent: damagePercent, damagePercent, piecesPercent: damagePercent, pieces: o.pieces ?? 6,
    targetsMet: reqOk && optOk,
    unmet: [...(reqOk ? [] : ['DEF ≥ 300']), ...(optOk ? [] : ['SPD ≥ 100'])],
    unmetRequired: reqOk ? [] : ['DEF ≥ 300'],
    unmetOptional: optOk ? [] : ['SPD ≥ 100'],
  } as unknown as BuildRank;
};
const build = (ids: string[], r: BuildRank): RosterBuild => ({ slots: Object.fromEntries(ids.map((id, i) => [['shock', 'suppression', 'denial', 'ideal', 'desire', 'imagination'][i], id])), rank: r, kept: 0 });
const member = (characterId: string, builds: RosterBuild[]): RosterMember => ({ characterId, builds });

describe('Optimize roster: required goals first, optional goals ignored (B4)', () => {
  it('the required tier ignores optional goals and needs a worn piece', () => {
    expect(rosterValue(build(['a'], rank(50, { optional: false })), 0)).toBeCloseTo(rosterValue(build(['a'], rank(50, { optional: true })), 0), 12);
    expect(rosterValue(build(['a'], rank(50, { required: false })), 0)).toBeLessThan(ROSTER_TIER_TARGETS);
    expect(rosterValue(build(['a'], rank(50, { pieces: 0 })), 0)).toBeLessThan(ROSTER_TIER_TARGETS);
    expect(rosterValue(build(['a'], rank(50)), 0)).toBeGreaterThanOrEqual(ROSTER_TIER_TARGETS);
  });

  it('two characters share one piece: priority x damage decides, not a missed optional goal', () => {
    // Both of the top character's builds miss the optional goal; the lower one needs the shared piece "p" too.
    const top = member('top', [build(['p'], rank(90, { optional: false })), build(['x'], rank(60, { optional: false }))]);
    const low = member('low', [build(['p'], rank(80, { optional: true })), build(['y'], rank(70, { optional: true }))]);
    const r = combineRoster([top, low], 1000);
    // top takes p (0.9 beats the 0.3 gain of the lower character's 80 vs 70 at weight 0.6), the lower falls back to y.
    expect(r.picks).toEqual([0, 1]);
    // Same result when the optional flags are swapped: optional goals do not matter.
    const top2 = member('top', [build(['p'], rank(90, { optional: true })), build(['x'], rank(60, { optional: true }))]);
    const low2 = member('low', [build(['p'], rank(80, { optional: false })), build(['y'], rank(70, { optional: false }))]);
    expect(combineRoster([top2, low2], 1000).picks).toEqual([0, 1]);
  });

  it('meeting a lower character\'s required goal wins the piece over a small damage gain for the top character', () => {
    // The top character gains a little damage with "p"; the lower character only meets its required goal with "p".
    const top = member('top', [build(['p'], rank(81)), build(['x'], rank(80))]);
    const low = member('low', [build(['p'], rank(60, { required: true })), build(['y'], rank(90, { required: false }))]);
    const r = combineRoster([top, low], 1000);
    expect(r.picks).toEqual([1, 0]);
  });
});
