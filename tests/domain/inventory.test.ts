import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { applySlots, equippedMap, findDuplicateGroups, inventoryStats, unequipAll } from '@/domain/inventory/ops';
import { applyFilter, emptyFilter, sortFragments } from '@/domain/inventory/filter';
import { generateFragments } from '@/domain/inventory/sample';
import type { Fragment } from '@/domain/types';

const gd = bundledGameData();

function inv(): Fragment[] {
  const list = generateFragments(gd, { count: 60, seed: 77, levels: 'max' });
  return list.map((f, i) => ({ ...f, id: `f${i}` }));
}

describe('equipment operations', () => {
  it('equips a fragment and unequips whatever the character had in that slot', () => {
    let items = inv();
    const ideals = items.filter((f) => f.slot === 'ideal');
    items = applySlots(items, 'renoa', { ideal: ideals[0].id }).inventory;
    const res = applySlots(items, 'renoa', { ideal: ideals[1].id });
    expect(equippedMap(res.inventory, 'renoa').ideal?.id).toBe(ideals[1].id);
    expect(res.inventory.find((f) => f.id === ideals[0].id)?.equippedBy).toBeNull();
    expect(res.changes.map((c) => c.fragmentId).sort()).toEqual([ideals[0].id, ideals[1].id].sort());
  });

  it('takes a fragment from another character and never leaves two in one slot', () => {
    let items = inv();
    const shock = items.filter((f) => f.slot === 'shock');
    items = applySlots(items, 'kayron', { shock: shock[0].id }).inventory;
    items = applySlots(items, 'renoa', { shock: shock[1].id }).inventory;
    const res = applySlots(items, 'renoa', { shock: shock[0].id });
    expect(res.changes.find((c) => c.fragmentId === shock[0].id)).toEqual({ fragmentId: shock[0].id, from: 'kayron', to: 'renoa' });
    expect(equippedMap(res.inventory, 'kayron').shock).toBeUndefined();
    const renoaShock = res.inventory.filter((f) => f.equippedBy === 'renoa' && f.slot === 'shock');
    expect(renoaShock).toHaveLength(1);
  });

  it('rejects a fragment placed in the wrong slot and unknown ids', () => {
    const items = inv();
    const shock = items.find((f) => f.slot === 'shock')!;
    expect(() => applySlots(items, 'renoa', { ideal: shock.id })).toThrow(/not ideal/);
    expect(() => applySlots(items, 'renoa', { ideal: 'nope' })).toThrow(/not found/);
  });

  it('unequips everything from one character only', () => {
    let items = inv();
    for (const slot of ['shock', 'ideal'] as const) items = applySlots(items, 'renoa', { [slot]: items.find((f) => f.slot === slot && !f.equippedBy)!.id }).inventory;
    items = applySlots(items, 'nia', { desire: items.find((f) => f.slot === 'desire')!.id }).inventory;
    const res = unequipAll(items, 'renoa');
    expect(Object.keys(equippedMap(res.inventory, 'renoa'))).toHaveLength(0);
    expect(Object.keys(equippedMap(res.inventory, 'nia'))).toHaveLength(1);
  });
});

describe('duplicates and statistics', () => {
  it('reports identical pieces but keeps them as separate items', () => {
    const items = inv();
    const copy = { ...items[0], id: 'copy-of-0' };
    const groups = findDuplicateGroups([...items, copy]);
    expect(groups.some((g) => g.map((f) => f.id).sort().join() === ['copy-of-0', 'f0'].sort().join())).toBe(true);
    const stats = inventoryStats([...items, copy], (r) => gd.rarityById[r].maxLevel);
    expect(stats.total).toBe(items.length + 1);
  });
});

describe('filtering and sorting', () => {
  const items = inv();
  it('filters by slot, set, required sub-stats and text', () => {
    const f = { ...emptyFilter(), slots: ['ideal' as const], substats: ['critDmg' as const] };
    const out = applyFilter(gd, items, f);
    expect(out.every((x) => x.slot === 'ideal' && x.substats.some((s) => s.stat === 'critDmg'))).toBe(true);
    const setId = items[3].setId;
    expect(applyFilter(gd, items, { ...emptyFilter(), sets: [setId] }).every((x) => x.setId === setId)).toBe(true);
    const name = gd.setById[setId].name.split(' ')[0].toLowerCase();
    expect(applyFilter(gd, items, { ...emptyFilter(), text: name }).length).toBeGreaterThan(0);
  });

  it('sorts by a sub-stat value, missing values last when descending', () => {
    const sorted = sortFragments(gd, items, 'sub:critRate', 'desc');
    const vals = sorted.map((f) => f.substats.find((s) => s.stat === 'critRate')?.value ?? (f.mainStat.stat === 'critRate' ? f.mainStat.value : -1));
    for (let i = 1; i < vals.length; i++) expect(vals[i]).toBeLessThanOrEqual(vals[i - 1]);
  });
});
