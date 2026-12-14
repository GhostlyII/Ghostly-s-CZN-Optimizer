import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { equivalentBuilds } from '@/domain/calc/variants';
import { presetLabel } from '@/domain/buildPresets';

const gd = bundledGameData();

describe('builds that optimize alike (review F2, 2026-11-20)', () => {
  it('finds builds that optimize alike, symmetrically, and never pairs a build with itself', () => {
    // The guides' variant builds (Arabella Crit / DoT, Beryl, Lucas, Tressa) are gone (game round, 2026-12-05); every character now has one build, so the
    // rule is checked on hand-made twins: the same model under another name pairs up, a build that scores differently does not.
    let found = 0;
    for (const id of ['arabella', 'beryl', 'lucas', 'tressa']) {
      const [base] = gd.profilesByCharacter[id];
      expect(equivalentBuilds(gd, id, [base]).size, id).toBe(0);
      const twin = { ...base, id: `${id}--twin`, name: 'Twin' };
      const other = { ...base, id: `${id}--other`, name: 'Other', role: base.role === 'dps-def' ? ('dps-atk' as const) : ('dps-def' as const) };
      const same = equivalentBuilds(gd, id, [base, twin, other]);
      expect(same.get(base.id)?.map((p) => p.id), id).toEqual([twin.id]);
      expect(same.get(twin.id)?.map((p) => p.id), id).toEqual([base.id]);
      expect(same.has(other.id), id).toBe(false);
      found += same.size;
    }
    expect(found).toBe(8);
  });

  it('gives each build a readable label for the note', () => {
    const profiles = gd.profilesByCharacter.arabella;
    for (const p of profiles) expect(presetLabel(p, profiles).length).toBeGreaterThan(0);
  });
});
