import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { equippedMap, applySlots } from '@/domain/inventory/ops';
import { compareBuilds, swapPlan } from '@/domain/loadouts/compare';
import type { Fragment, SlotId } from '@/domain/types';

const gd = bundledGameData();

describe('build comparison and swap plan', () => {
  const base = generateFragments(gd, { count: 80, seed: 12, levels: 'max' }).map((f, i) => ({ ...f, id: `c${i}` }));
  const pick = (slot: SlotId, n: number) => base.filter((f) => f.slot === slot)[n];
  let inv = applySlots(base, 'renoa', { shock: pick('shock', 0).id, ideal: pick('ideal', 0).id }).inventory;
  inv = applySlots(inv, 'kayron', { desire: pick('desire', 0).id }).inventory;
  const current = equippedMap(inv, 'renoa');
  const byId = new Map(inv.map((f) => [f.id, f]));
  const proposed: Partial<Record<SlotId, Fragment | null>> = { shock: current.shock!, ideal: byId.get(pick('ideal', 1).id)!, desire: byId.get(pick('desire', 0).id)! };
  const p = prepareCharacter(gd, 'renoa', undefined);
  const cmp = compareBuilds(gd, p, defaultObjectiveConfig(gd, gd.profileById['renoa--game'], 'void'), 'renoa', current, proposed, [{ stat: 'critRate', min: 60 }]);

  it('reports per-slot changes and who loses a piece', () => {
    expect(cmp.slots.find((s) => s.slot === 'shock')?.changed).toBe(false);
    expect(cmp.slots.find((s) => s.slot === 'ideal')?.changed).toBe(true);
    expect(cmp.slots.find((s) => s.slot === 'desire')?.takenFrom).toBe('kayron');
    expect(cmp.affectedCharacters).toEqual([{ characterId: 'kayron', slots: ['desire'] }]);
  });

  it('computes stat differences consistently', () => {
    for (const s of cmp.stats) expect(s.diff).toBeCloseTo(s.proposed - s.current, 9);
    const atk = cmp.stats.find((s) => s.stat === 'atk')!;
    expect(atk.pct).not.toBeNull();
    expect(cmp.stats.find((s) => s.stat === 'critRate')!.pct).toBeNull();
    expect(cmp.stats.find((s) => s.stat === 'critRate')!.targetProposed).toBeDefined();
  });

  it('builds a minimal ordered swap plan', () => {
    const steps = swapPlan(gd, 'renoa', cmp);
    expect(steps.filter((s) => s.kind === 'equip').map((s) => s.slot).sort()).toEqual(['desire', 'ideal']);
    expect(steps.some((s) => s.kind === 'take' && s.fromCharacter === 'kayron')).toBe(true);
    expect(steps.some((s) => s.slot === 'shock')).toBe(false);
  });

  it('requires every goal for the same stat, including mixed screen and combat goals', () => {
    const objective = defaultObjectiveConfig(gd, gd.profileById['renoa--game'], 'void');
    const value = cmp.current.finals.atk;
    const goals = [{ stat: 'atk' as const, min: 0, basis: 'screen' as const }, { stat: 'atk' as const, min: value + 1, basis: 'combat' as const }];
    const both = compareBuilds(gd, p, objective, 'renoa', current, current, goals);
    expect(both.stats.find(s => s.stat === 'atk')).toMatchObject({ targetCurrent: false, targetProposed: false });
  });
});
