import { describe, expect, it } from 'vitest';
import { renameBossTeam, saveBossTeam } from '@/domain/teams/bosses';
import { copyTeamIntoPlan, effectivePlans, emptyPlan, LEGACY_PLAN_KEY, legacyToMigrate, readLegacyPlans, swapSlots, validPlan } from '@/domain/teams/modePlans';

const store = (value: unknown) => ({ getItem: (k: string) => (k === LEGACY_PLAN_KEY ? (typeof value === 'string' ? value : JSON.stringify(value)) : null) });

describe('Lane C Q33: mode plans in account data', () => {
  it('reads the old browser-storage plan, dropping bad keys and shapes', () => {
    const good = [['a', null, 'b'], [null, null, null], [null, null, null]];
    expect(readLegacyPlans(store({ 'fso:5:2': good, 'rift:live': [['x', null, null], [null, null, null]], evil: good, 'fso:1:1': 'nope' }))).toEqual({
      'fso:5:2': good,
      'rift:live': [['x', null, null], [null, null, null]],
    });
    expect(readLegacyPlans(store('not json'))).toEqual({});
    expect(readLegacyPlans(store([1, 2]))).toEqual({});
    expect(readLegacyPlans({ getItem: () => { throw new Error('blocked'); } })).toEqual({});
  });

  it('migrates a legacy plan once and never overwrites a plan the account already has', () => {
    const legacy = { 'fso:5:2': [['a', null, null]], 'rift:live': [['b', null, null], [null, null, null]] };
    const saved = { 'rift:live': [['z', null, null], [null, null, null]] };
    const merged = legacyToMigrate(saved, legacy)!;
    expect(merged['fso:5:2']).toEqual([['a', null, null]]);
    expect(merged['rift:live']).toEqual(saved['rift:live']);
    // Nothing left to migrate the second time.
    expect(legacyToMigrate(merged, legacy)).toBeNull();
    // An emptied saved plan stays (does not bring the old one back).
    const cleared = { 'fso:5:2': emptyPlan(3) };
    expect(effectivePlans(cleared, legacy)['fso:5:2']).toEqual(emptyPlan(3));
    expect(legacyToMigrate(cleared, { 'fso:5:2': legacy['fso:5:2'] })).toBeNull();
  });

  it('swaps two slots, and moves when the target is empty', () => {
    const plan = [['a', 'b', null], ['c', null, null]];
    expect(swapSlots(plan, { team: 0, slot: 0 }, { team: 1, slot: 0 })).toEqual([['c', 'b', null], ['a', null, null]]);
    expect(swapSlots(plan, { team: 0, slot: 1 }, { team: 0, slot: 2 })).toEqual([['a', null, 'b'], ['c', null, null]]);
    expect(swapSlots(plan, { team: 0, slot: 0 }, { team: 9, slot: 0 })).toBe(plan);
    expect(plan[0][0]).toBe('a');
  });

  it('copies a team into a plan: replaces the team, moves repeats, refuses more than 3', () => {
    const plan = [['a', 'b', 'c'], ['d', 'e', null]];
    const r = copyTeamIntoPlan(plan, 1, ['a', 'x']);
    expect(r.ok && r.plan).toEqual([[null, 'b', 'c'], ['a', 'x', null]]);
    expect(r.ok && r.moved).toEqual(['a']);
    const big = copyTeamIntoPlan(plan, 1, ['a', 'b', 'c', 'd']);
    expect(big.ok).toBe(false);
    expect(!big.ok && big.error).toMatch(/4 characters/);
    expect(copyTeamIntoPlan(plan, 5, ['a']).ok).toBe(false);
    // The input plan is untouched.
    expect(plan).toEqual([['a', 'b', 'c'], ['d', 'e', null]]);
  });

  it('validPlan keeps only known, unique characters', () => {
    expect(validPlan([['a', 'a', 'q']], 2, (id) => id !== 'q')).toEqual([['a', null, null], [null, null, null]]);
  });

  it('names saved teams (optional name), renames and clears it', () => {
    const now = '2026-11-27T10:00:00.000Z';
    const one = saveBossTeam(undefined, 'chaos:5:1:1', ['a', 'b', 'c'], now, '  Burn team  ');
    expect(one['chaos:5:1:1'][0].name).toBe('Burn team');
    const unnamed = saveBossTeam(undefined, 'chaos:5:1:1', ['a', 'b', 'c'], now);
    expect('name' in unnamed['chaos:5:1:1'][0]).toBe(false);
    const id = unnamed['chaos:5:1:1'][0].id;
    const renamed = renameBossTeam(unnamed, 'chaos:5:1:1', id, 'Mono');
    expect(renamed['chaos:5:1:1'][0]).toMatchObject({ name: 'Mono', members: ['a', 'b', 'c'] });
    expect('name' in renameBossTeam(renamed, 'chaos:5:1:1', id, '  ')['chaos:5:1:1'][0]).toBe(false);
    expect(renameBossTeam(renamed, 'chaos:5:1:1', 'nope', 'x')).toBe(renamed);
  });
});
