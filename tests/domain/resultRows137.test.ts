import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { checkConstraints, conditionalFromSets, makeEvaluator, maxHit } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, enabledConstraints } from '@/domain/optimizer/prepare';
import { columnHeat, hasHitNumbers, resultRows } from '@/domain/optimizer/resultRows';
import { runSearch } from '@/domain/optimizer/search';
import { SLOT_IDS } from '@/domain/types';

// 5.0.137: result rows are computed once per run and hold what the old result cards showed.
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

function setup(characterId: string, topN: number, seed: number) {
  const inventory = generateFragments(gd, { count: 160, seed, levels: 'max' });
  // Some pieces are worn by someone else, so "takes" has something to count.
  inventory.slice(0, 12).forEach((f) => { f.equippedBy = 'rin'; });
  const cfg = defaultOptimizerConfig(gd, characterId, gd.profilesByCharacter[characterId][0]);
  cfg.pool = { ...cfg.pool };
  cfg.topN = topN;
  cfg.constraints = [];
  cfg.setRequirement = { mode: 'any' };
  const pool = buildCandidatePool(inventory, characterId, cfg.pool);
  const req = buildSearchRequest(gd, characterId, defaultCharacterState(gd, characterId), settings, cfg, pool, 'rows');
  const report = runSearch(req);
  const prepared = prepareCharacter(gd, characterId, defaultCharacterState(gd, characterId), settings, []);
  return { inventory, cfg, report, prepared };
}

describe('resultRows', () => {
  for (const [characterId, seed] of [['renoa', 31], ['mika', 32]] as const) {
    it(`${characterId}: rows equal the card numbers (re-scored through the calculator)`, () => {
      const { inventory, cfg, report, prepared } = setup(characterId, 12, seed);
      expect(report.results.length).toBeGreaterThan(3);
      const ctx = { gd, characterId, prepared, objective: cfg.objective, cfg, inventory, equipped: {}, currentScore: 100 };
      const rows = resultRows(report, ctx);
      expect(rows).toHaveLength(report.results.length);
      const ev = makeEvaluator(gd.formulas, prepared, cfg.objective);
      const attr = gd.characterById[characterId].attribute;
      rows.forEach((row, i) => {
        const b = report.results[i];
        const frags = SLOT_IDS.map((s) => inventory.find((f) => f.id === b.itemIds[s])).filter((f): f is NonNullable<typeof f> => !!f);
        const st = computeBuildStats(gd, prepared, frags);
        const cond = conditionalFromSets(st.sets.active, cfg.objective);
        expect(row.rank).toBe(i + 1);
        expect(row.score).toBeCloseTo(ev.score(st.finals, cond), 9);
        // The search's own score is the same number (no "closest" penalty here).
        expect(row.score).toBeCloseTo(b.score, 6);
        expect(row.delta).toBeCloseTo(row.score - 100, 9);
        expect(row.stats.atk).toBe(st.finals.atk);
        expect(row.stats.critRate).toBe(st.finals.critRate);
        expect(row.stats.critDmg).toBe(st.finals.critDmg);
        expect(row.stats[`${attr}Dmg` as 'atk']).toBe(st.finals[`${attr}Dmg` as 'atk']);
        expect(row.stats.def).toBe(st.finals.def);
        expect(row.stats.hp).toBe(st.finals.hp);
        expect(row.sets).toEqual(st.sets.active.filter((s) => s.multiplicity > 0).map((s) => ({ setId: s.setId, count: s.equipped })));
        const cons = checkConstraints(st.finals, enabledConstraints(cfg), st.screenFinals);
        expect(row.goalsTotal).toBe(cons.details.length);
        expect(row.goalsMet).toBe(cons.details.filter((d) => d.ok).length);
        expect(row.takes).toBe(frags.filter((f) => f.equippedBy && f.equippedBy !== characterId).length);
        if (hasHitNumbers(cfg.objective)) {
          const hit = maxHit(gd.formulas, prepared, cfg.objective, st.finals, st.sets.active);
          expect(row.avgHit).toBe(hit.average);
          expect(row.critHit).toBe(hit.crit);
          // One basis (5.0.137: max hit, combat-only bonuses on): crit is what the Damage goal scores for this build, and normal <= average <= crit.
          const dmg = makeEvaluator(gd.formulas, prepared, { ...cfg.objective, kind: 'damage' });
          expect(hit.crit).toBe(dmg.score(st.finals, conditionalFromSets(st.sets.active, { ...cfg.objective, kind: 'damage' })));
          expect(hit.normal).toBeLessThanOrEqual(hit.average + 1e-9);
          expect(hit.average).toBeLessThanOrEqual(hit.crit + 1e-9);
        } else {
          expect(row.avgHit).toBeNull();
          expect(row.critHit).toBeNull();
        }
      });
    });
  }

  it('hit numbers exist for a kit goal and not for guide priorities', () => {
    const kit = setup('renoa', 3, 33).cfg.objective;
    const guide = setup('mika', 3, 34).cfg.objective;
    expect(hasHitNumbers(kit)).toBe(true);
    expect(hasHitNumbers(guide)).toBe(false);
  });

  it('is memoised per report while the inputs are the same objects, and recomputed when one changes', () => {
    const { inventory, cfg, report, prepared } = setup('renoa', 5, 35);
    const ctx = { gd, characterId: 'renoa', prepared, objective: cfg.objective, cfg, inventory, equipped: {}, currentScore: 100 };
    const a = resultRows(report, ctx);
    expect(resultRows(report, { ...ctx })).toBe(a);
    expect(resultRows(report, { ...ctx, currentScore: 120 })).not.toBe(a);
  });
});

describe('columnHeat', () => {
  it('ranks distinct values 0..1 (better = stronger), equal values share a strength', () => {
    expect(columnHeat([10, 30, 20, 30])).toEqual([0, 1, 0.5, 1]);
    expect(columnHeat([10, 30, 20], 'low')).toEqual([1, 0, 0.5]);
  });
  it('gives no heat to a column with one distinct value, and skips empty values', () => {
    expect(columnHeat([5, 5, 5])).toEqual([null, null, null]);
    expect(columnHeat([null, 1, 2])).toEqual([null, 0, 1]);
  });
});
