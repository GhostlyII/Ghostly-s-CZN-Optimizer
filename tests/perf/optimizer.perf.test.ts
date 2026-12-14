import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { applyFilter, emptyFilter, sortFragments } from '@/domain/inventory/filter';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { mergeReports, partitionRequest } from '@/domain/optimizer/parallel';
import { BranchAndBoundSearch, runSearch } from '@/domain/optimizer/search';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

// Performance characterisation, run with `npm run test:perf` (not part of `npm test`).
// Reference machine (2026-10-12): 1000 Renoa 0.4 s, 2000 Renoa 8.7 s, 2000 Nine 3.6 s, 3000 Kayron 40 s, 2000 Mika 0.02 s.
describe('optimizer performance', () => {
  for (const [count, characterId] of [
    [1000, 'renoa'],
    [2000, 'renoa'],
    [3000, 'kayron'],
    [2000, 'nine'],
    [2000, 'mika'],
  ] as const) {
    it(`${count} fragments, ${characterId}, profile defaults`, { timeout: 180000 }, () => {
      const inv = generateFragments(gd, { count, seed: count + characterId.length });
      const profile = gd.profilesByCharacter[characterId][0];
      const cfg = defaultOptimizerConfig(gd, characterId, profile);
      cfg.topN = 10;
      cfg.timeLimitSec = 150;
      // Random inventories cannot always reach a guide's stat target (Nine's 350 DEF); time the search itself.
      cfg.constraints = [];
      const pool = buildCandidatePool(inv, characterId, cfg.pool);
      const req = buildSearchRequest(gd, characterId, undefined, settings, cfg, pool, 'perf');
      const t0 = performance.now();
      const report = runSearch(req);
      const ms = performance.now() - t0;
      const per = Object.entries(report.candidates).map(([s, c]) => `${s}:${c.input}->${c.afterFilters}`).join(' ');
      console.log(`[perf] ${count} ${characterId} ${cfg.objective.kind}/${cfg.objective.basis}: status=${report.status} proven=${report.proven} ${Math.round(ms)}ms nodes=${report.nodes} leaves=${report.leaves} prunedBound=${report.prunedByBound} combos=${report.combinations.toExponential(2)} | ${per}`);
      expect(report.results.length).toBeGreaterThan(0);
      // Regression guard: every characterised case finishes with a proof well inside the limit.
      expect(report.status).toBe('complete');
      expect(report.proven).toBe(true);
    });
  }

  // Multi-thread estimate: the parts run one after another here (sharing cut-offs in order), so the
  // wall time a parallel run needs is about the slowest part. The real app measurement is in docs.
  for (const [count, characterId] of [
    [2000, 'renoa'],
    [3000, 'kayron'],
  ] as const) {
    it(`${count} fragments, ${characterId}: split into parts`, { timeout: 600000 }, () => {
      const inv = generateFragments(gd, { count, seed: count + characterId.length });
      const profile = gd.profilesByCharacter[characterId][0];
      const cfg = defaultOptimizerConfig(gd, characterId, profile);
      cfg.topN = 10;
      cfg.timeLimitSec = 300;
      const req = buildSearchRequest(gd, characterId, undefined, settings, cfg, buildCandidatePool(inv, characterId, cfg.pool), 'perf');
      const t0 = performance.now();
      const single = runSearch(req);
      const singleMs = performance.now() - t0;
      for (const k of [4, 8]) {
        const parts = partitionRequest(req, k)!;
        let shared = -Infinity;
        const times: number[] = [];
        const reports = parts.map((p) => {
          const s = new BranchAndBoundSearch(p);
          if (shared > -Infinity) s.setExternalCutoff(shared);
          const t = performance.now();
          while (!s.step(10_000)) {
            /* run */
          }
          times.push(performance.now() - t);
          const c = s.ownCutoff();
          if (c !== null && c > shared) shared = c;
          return s.report();
        });
        const merged = mergeReports(req, reports, k);
        console.log(`[perf] ${count} ${characterId} single ${Math.round(singleMs)}ms | ${k} parts: slowest ${Math.round(Math.max(...times))}ms, total ${Math.round(times.reduce((a, b) => a + b, 0))}ms, est. speed-up x${(singleMs / Math.max(...times)).toFixed(1)}`);
        expect(merged.proven).toBe(true);
        merged.results.forEach((r, i) => expect(r.score).toBeCloseTo(single.results[i].score, 6));
      }
    });
  }

  it('filters and sorts 5000 fragments quickly', () => {
    const inv = generateFragments(gd, { count: 5000, seed: 5 });
    const t0 = performance.now();
    const f = applyFilter(gd, inv, { ...emptyFilter(), text: 'crit', slots: ['ideal', 'desire'] });
    sortFragments(gd, f, 'sub:critRate', 'desc');
    const ms = performance.now() - t0;
    console.log(`[perf] filter+sort 5000: ${Math.round(ms)}ms -> ${f.length}`);
    expect(ms).toBeLessThan(1500);
  });
});
