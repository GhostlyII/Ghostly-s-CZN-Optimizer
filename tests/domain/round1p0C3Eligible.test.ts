import { describe, expect, it } from 'vitest';
import { uptimeKey } from '../../src/domain/calc/sets';
import { scorableSetEffects } from '../../src/domain/optimizer/combatEligible';
import type { SetRequirement } from '../../src/domain/optimizer/types';
import type { SlotId } from '../../src/domain/types';

const SLOTS: SlotId[] = ['shock', 'suppression', 'denial', 'ideal', 'desire', 'imagination'];
const fx = (defaultUptime: number) => ({ kind: 'conditionalStat', stat: 'critRate', value: 10, condition: 'c', defaultUptime }) as never;
const mk = (id: string, pieces: number, defaultUptime = 0) => ({ id, name: id, pieces, effects: [fx(defaultUptime)] }) as never;
const sets = [mk('A4', 4), mk('B2', 2), mk('C4', 4), mk('D2', 2, 0.5)];
const pool = (...ids: string[]) => ids.flatMap((id) => SLOTS.map((slot) => ({ slot, setId: id })));
const any: SetRequirement = { mode: 'any' } as never;
const opts = (options: { sets: { setId: string; pieces: number }[]; flexPairs?: number }[]): SetRequirement => ({ mode: 'options', options: options.map((o) => ({ label: 'x', ...o })), allowBroken: false }) as never;
const run = (over: Partial<Parameters<typeof scorableSetEffects>[0]> = {}) => scorableSetEffects({ sets, requirement: any, candidates: pool('A4', 'B2', 'C4', 'D2'), uptimes: {}, defaultUptimes: {}, ...over });
const k = (id: string) => uptimeKey(id, 0);

describe('scorableSetEffects (round 1.0 C3)', () => {
  it('lists a default-zero effect only when a saved override is above 0', () => {
    expect(run().has(k('A4'))).toBe(false);
    expect(run({ uptimes: { [k('A4')]: 0.3 } }).has(k('A4'))).toBe(true);
  });
  it('does not list an effect with share 0 everywhere', () => {
    expect([...run()]).toEqual([k('D2')]);
  });
  it('lists an effect that only has its own generic default share', () => {
    expect(run().has(k('D2'))).toBe(true);
  });
  it('keeps a listed effect listed when it is switched to 0', () => {
    expect(run({ uptimes: { [k('D2')]: 0 } }).has(k('D2'))).toBe(true);
    expect(run({ defaultUptimes: { [k('A4')]: 0.4 }, uptimes: { [k('A4')]: 0 } }).has(k('A4'))).toBe(true);
  });
  const all = { uptimes: { [k('A4')]: 1, [k('B2')]: 1, [k('C4')]: 1, [k('D2')]: 1 } };
  it('a flexible pair lists unnamed 2-piece sets but not unnamed 4-piece sets', () => {
    const r = run({ ...all, requirement: opts([{ sets: [{ setId: 'A4', pieces: 4 }], flexPairs: 1 }]) });
    expect(r.has(k('B2'))).toBe(true);
    expect(r.has(k('A4'))).toBe(true);
    expect(r.has(k('C4'))).toBe(false);
  });
  it('spare slots list unnamed 2-piece sets', () => {
    const r = run({ ...all, requirement: opts([{ sets: [{ setId: 'A4', pieces: 4 }] }]) });
    expect([...r].sort()).toEqual([k('A4'), k('B2'), k('D2')].sort());
  });
  it('a fully specified option lists only the named sets', () => {
    const r = run({ ...all, requirement: opts([{ sets: [{ setId: 'A4', pieces: 4 }, { setId: 'B2', pieces: 2 }] }]) });
    expect([...r].sort()).toEqual([k('A4'), k('B2')].sort());
  });
  it('an options requirement without options allows every set', () => {
    expect(run({ ...all, requirement: opts([]) }).size).toBe(4);
  });
  it('does not list a set with pieces in fewer slots than it needs', () => {
    const few = [...pool('B2', 'D2'), ...SLOTS.slice(0, 3).map((slot) => ({ slot, setId: 'A4' }))];
    const r = run({ ...all, candidates: few });
    expect(r.has(k('A4'))).toBe(false);
    expect(r.has(k('B2'))).toBe(true);
  });
  it('alwaysList wins', () => {
    const r = run({ candidates: [], alwaysList: new Set(['A4']) });
    expect(r.has(k('A4'))).toBe(true);
  });
});
