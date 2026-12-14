import { describe, expect, it } from 'vitest';
import { planInventorySync } from '@/domain/calc/inventorySync';
import type { FragmentDraft } from '@/domain/calc/rolls';
import { bundledGameData } from '@/domain/gameData';
import type { Fragment } from '@/domain/types';

const gd = bundledGameData();

const draft = (level: number, subs: [string, number, number][], main = 25): FragmentDraft =>
  ({ slot: 'ideal', setId: 'tetras-authority', rarity: 'legendary', level, mainStat: { stat: 'hpPct', value: main }, substats: subs.map(([stat, value, rolls]) => ({ stat, value, rolls })) }) as FragmentDraft;
const saved = (id: string, d: FragmentDraft): Fragment =>
  ({ ...d, id, locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'ocr', at: '2026-11-22' }, createdAt: '', updatedAt: '' }) as Fragment;

const base = draft(3, [['atkFlat', 7, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 1]]);
const upgraded = draft(4, [['atkFlat', 7, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 3.0, 2]]);

describe('planInventorySync', () => {
  it('keeps an identical piece, updates an upgraded one, adds a new one and lists what was not seen', () => {
    const other = draft(0, [['atkFlat', 5, 1], ['critDmg', 2.5, 1], ['hpFlat', 8, 1]], 20);
    const inv = [saved('a', base), saved('gone', draft(5, [['atkFlat', 9, 2], ['critDmg', 6.1, 2], ['hpFlat', 14, 1], ['defPct', 3.4, 1]], 30))];
    const plan = planInventorySync(gd, inv, [upgraded, other]);
    expect(plan.updates.map((u) => u.id)).toEqual(['a']);
    expect(plan.updates[0].patch.level).toBe(4);
    expect(plan.added).toEqual([other]);
    expect(plan.unseen).toEqual(['gone']);
    expect(plan.unchanged).toEqual([]);
    expect(planInventorySync(gd, [saved('a', base)], [base]).unchanged).toEqual(['a']);
  });
  it('pairs identical twins one to one and never lets an upgrade steal an unchanged twin', () => {
    const plan = planInventorySync(gd, [saved('t1', base), saved('t2', base)], [base]);
    expect(plan.unchanged).toHaveLength(1);
    expect(plan.unseen).toHaveLength(1);
    const both = planInventorySync(gd, [saved('t1', base), saved('t2', base)], [base, upgraded]);
    expect(both.unchanged).toHaveLength(1);
    expect(both.updates).toHaveLength(1);
    expect(both.unseen).toEqual([]);
  });
  it('does not guess when two saved pieces could both have become the piece that was read', () => {
    const plan = planInventorySync(gd, [saved('t1', base), saved('t2', base)], [upgraded]);
    expect(plan.ambiguous).toEqual([upgraded]);
    expect(plan.updates).toEqual([]);
    expect(plan.unseen).toEqual(['t1', 't2']);
  });
  it('a piece whose stats went down is not an upgrade of the saved one', () => {
    const lower = draft(4, [['atkFlat', 6, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 3.0, 2]]);
    const plan = planInventorySync(gd, [saved('a', base)], [lower]);
    expect(plan.updates).toEqual([]);
    expect(plan.added).toEqual([lower]);
  });
});

describe('applying a sync plan (run 2, 2026-11-22)', () => {
  it('a new saved piece copies the read exactly, is not worn, not locked, and does not share objects with the read', async () => {
    const { fragmentFromDraft } = await import('@/domain/calc/inventorySync');
    const read = draft(5, [['atkFlat', 7, 1]]);
    const f = fragmentFromDraft(read, 'frag-x', '2026-11-22T10:00:00Z');
    expect(f).toMatchObject({ id: 'frag-x', slot: 'ideal', setId: 'tetras-authority', rarity: 'legendary', level: 5, equippedBy: null, locked: false, source: { kind: 'ocr', at: '2026-11-22T10:00:00Z' } });
    expect(f.mainStat).toEqual(read.mainStat);
    expect(f.mainStat).not.toBe(read.mainStat);
    expect(f.substats).toEqual(read.substats);
    expect(f.substats).not.toBe(read.substats);
  });

  it('describes the plan; adding needs a complete sweep and nothing is ever removed', async () => {
    const { describeSyncPlan } = await import('@/domain/calc/inventorySync');
    const plan = { unchanged: ['a', 'b'], updates: [{ id: 'c', patch: {} as never }], added: [draft(1, [])], ambiguous: [], unseen: ['d'] };
    const partial = describeSyncPlan(plan, false);
    expect(partial.canUpdate).toBe(1);
    expect(partial.canAdd).toBe(0);
    expect(partial.lines.join(' | ')).toMatch(/not added: the sweep was not complete/);
    expect(partial.lines.join(' | ')).toMatch(/no saved piece counts as missing/);
    const whole = describeSyncPlan(plan, true);
    expect(whole.canAdd).toBe(1);
    expect(whole.lines.join(' | ')).toMatch(/1 saved but not seen in the game \(reported only; nothing is removed\)/);
  });
});
