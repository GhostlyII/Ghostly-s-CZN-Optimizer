import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { groupByReserved, savedBuildsUsing, sortByUpgradeGain, unusedPieceIds, upgradeGain } from '@/domain/inventory/laneBInsights';
import type { Fragment, Loadout } from '@/domain/types';

const gd = bundledGameData();
const pieces: Fragment[] = generateFragments(gd, { count: 8, seed: 5, levels: 'max' }).map((f, i) => ({ ...f, id: `p${i}`, equippedBy: null, reservedFor: null }));
const loadout = (id: string, characterId: string, slots: Loadout['slots']): Loadout => ({ id, characterId, name: id, slots, origin: 'manual', notes: '', createdAt: 'x', updatedAt: 'x' });

describe('lane B inventory helpers', () => {
  it('Q27: upgrade gain is average minus now, never negative, and sorts both ways', () => {
    expect(upgradeGain({ now: 40, average: 55 })).toBe(15);
    expect(upgradeGain({ now: 60, average: 55 })).toBe(0);
    const table: Record<string, { now: number; average: number }> = { p0: { now: 10, average: 12 }, p1: { now: 10, average: 40 }, p2: { now: 50, average: 50 } };
    const pot = (f: { id: string }) => table[f.id] ?? { now: 0, average: 0 };
    const sub = pieces.slice(0, 3);
    expect(sortByUpgradeGain(sub, pot, 'desc').map((f) => f.id)).toEqual(['p1', 'p0', 'p2']);
    expect(sortByUpgradeGain(sub, pot, 'asc').map((f) => f.id)).toEqual(['p2', 'p0', 'p1']);
    expect(sub.map((f) => f.id)).toEqual(['p0', 'p1', 'p2']); // input untouched
  });

  it('Q26: finds the saved builds that use a piece, for any character', () => {
    const l = [loadout('a', 'renoa', { shock: 'p0', denial: 'p1' }), loadout('b', 'olga', { shock: 'p0' }), loadout('c', 'olga', { shock: 'p2' })];
    expect(savedBuildsUsing(l, 'p0').map((x) => x.id)).toEqual(['a', 'b']);
    expect(savedBuildsUsing(l, 'p1').map((x) => x.id)).toEqual(['a']);
    expect(savedBuildsUsing(l, 'zzz')).toEqual([]);
  });

  it('Q25: unused = not worn, in no saved build, not reserved (optimizer results are not an input at all)', () => {
    const inv = pieces.map((f) => ({ ...f }));
    inv[0].equippedBy = 'renoa'; // worn
    inv[1].reservedFor = 'olga'; // reserved
    const l = [loadout('a', 'renoa', { shock: 'p2' })]; // saved build
    const unused = unusedPieceIds(inv, l);
    expect([...unused].sort()).toEqual(['p3', 'p4', 'p5', 'p6', 'p7']);
    expect(unusedPieceIds(inv, []).has('p2')).toBe(true); // without the saved build p2 is unused
  });

  it('Q23: groups by reserved character in name order with "Not reserved" last and every piece once', () => {
    const inv = pieces.map((f) => ({ ...f }));
    inv[0].reservedFor = 'olga';
    inv[1].reservedFor = 'renoa';
    inv[2].reservedFor = 'olga';
    const rows = groupByReserved(gd, inv);
    const heads = rows.filter((r) => r.kind === 'header');
    const names = heads.map((h) => (h.kind === 'header' ? h.label : ''));
    expect(names[names.length - 1]).toBe('Not reserved');
    expect(names.slice(0, -1)).toEqual([gd.characterById.olga.name, gd.characterById.renoa.name].sort((a, b) => a.localeCompare(b)));
    const count = (label: string) => heads.find((h) => h.kind === 'header' && h.label === label);
    expect(count('Not reserved')).toMatchObject({ count: 5 });
    expect(count(gd.characterById.olga.name)).toMatchObject({ count: 2, characterId: 'olga' });
    expect(rows.filter((r) => r.kind === 'item')).toHaveLength(inv.length);
  });
});
