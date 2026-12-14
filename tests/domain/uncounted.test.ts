import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { characterSetup } from '@/domain/calc/accountRanks';
import { uncountedSets } from '@/domain/calc/uncounted';
import { uptimeKey } from '@/domain/calc/sets';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();

describe('recommended sets that add nothing to a score (review F5, 2026-11-20)', () => {
  it('lists, for the default preset, only sets whose conditional effects are all at 0%', () => {
    const account = emptyAccount();
    let withUncounted = 0;
    for (const c of gd.characters) {
      const { cfg } = characterSetup(gd, account, c.id);
      const list = uncountedSets(gd, cfg, c.id);
      if (list.length) withUncounted++;
      for (const u of list) {
        const def = gd.setById[u.setId];
        def.effects.forEach((e, i) => {
          if (e.kind === 'stat') return;
          if (e.attribute && e.attribute !== c.attribute) return;
          expect(cfg.objective.uptimes[uptimeKey(def.id, i)] ?? e.defaultUptime, `${c.id} ${u.setId}`).toBe(0);
        });
        expect(u.conditions.length).toBeGreaterThan(0);
      }
    }
    // The 2026-11-04 review found 28 profiles with such a set; the default presets still include several.
    expect(withUncounted).toBeGreaterThan(3);
  });

  it('stops listing a set once its effect is counted, and ignores other attributes', () => {
    const account = emptyAccount();
    for (const c of gd.characters) {
      const { cfg } = characterSetup(gd, account, c.id);
      const first = uncountedSets(gd, cfg, c.id)[0];
      if (!first) continue;
      const def = gd.setById[first.setId];
      const uptimes = { ...cfg.objective.uptimes };
      def.effects.forEach((e, i) => { if (e.kind !== 'stat') uptimes[uptimeKey(def.id, i)] = 0.5; });
      expect(uncountedSets(gd, { ...cfg, objective: { ...cfg.objective, uptimes } }, c.id).some((u) => u.setId === first.setId)).toBe(false);
      return;
    }
    throw new Error('expected at least one character with an uncounted set');
  });
});
