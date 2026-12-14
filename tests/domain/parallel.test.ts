import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultCharacterState } from '@/domain/calc/stats';
import { generateFragments, seededRandom } from '@/domain/inventory/sample';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { autoThreads, mergeReports, partitionRequest } from '@/domain/optimizer/parallel';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { BranchAndBoundSearch, runSearch } from '@/domain/optimizer/search';
import type { SearchReport, SearchRequest } from '@/domain/optimizer/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

/** Runs the parts one after another, passing on the best cut-off seen so far (as the workers share it). */
function runParts(parts: SearchRequest[], shareCutoffs: boolean): SearchReport[] {
  let shared = -Infinity;
  return parts.map((p) => {
    const s = new BranchAndBoundSearch(p);
    if (shareCutoffs && shared > -Infinity) s.setExternalCutoff(shared);
    while (!s.step(10_000)) {
      /* run to completion */
    }
    const c = s.ownCutoff();
    if (c !== null && c > shared) shared = c;
    return s.report();
  });
}

describe('multi-thread search', () => {
  const chars = ['renoa', 'nine', 'mika', 'kayron'];
  for (let t = 0; t < 16; t++) {
    it(`split search equals single-thread and brute force #${t}`, () => {
      const rng = seededRandom(400 + t);
      const characterId = chars[t % chars.length];
      const inventory = generateFragments(gd, { count: 34 + Math.floor(rng() * 10), seed: 900 + t, levels: 'max' });
      const cfg = defaultOptimizerConfig(gd, characterId, null);
      cfg.pool = defaultPoolOptions();
      cfg.topN = 1 + Math.floor(rng() * 6);
      if (t % 3 === 1) cfg.objective = { ...cfg.objective, kind: 'weighted', weights: { atk: 1, critRate: 1, critDmg: 0.7 } };
      if (t % 4 === 2) cfg.constraints = [{ stat: 'critRate', min: 20 + rng() * 20, enabled: true }];
      const pool = buildCandidatePool(inventory, characterId, cfg.pool);
      const req = buildSearchRequest(gd, characterId, defaultCharacterState(gd, characterId), settings, cfg, pool, `p${t}`);
      const parts = partitionRequest(req, 2 + (t % 4), 1);
      expect(parts).not.toBeNull();
      // Every first-slot candidate is in exactly one part; other slots are shared.
      const firstIds = parts!.flatMap((p) => p.candidates.filter((c) => c.slot === 'ideal').map((c) => c.id));
      expect(firstIds.sort()).toEqual(req.candidates.filter((c) => c.slot === 'ideal').map((c) => c.id).sort());
      const single = runSearch(req);
      const brute = bruteForceTopN(gd, req, inventory);
      for (const share of [false, true]) {
        const merged = mergeReports(req, runParts(parts!, share), parts!.length);
        expect(merged.proven).toBe(true);
        expect(merged.results.map((r) => r.score)).toHaveLength(single.results.length);
        merged.results.forEach((r, i) => {
          expect(r.score).toBeCloseTo(single.results[i].score, 6);
          expect(r.score).toBeCloseTo(brute[i].score, 6);
        });
      }
    });
  }

  it('does not split when splitting would not be exact or useful', () => {
    const inventory = generateFragments(gd, { count: 60, seed: 3, levels: 'max' });
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    cfg.pool = defaultPoolOptions();
    const pool = buildCandidatePool(inventory, 'renoa', cfg.pool);
    const req = buildSearchRequest(gd, 'renoa', undefined, settings, cfg, pool, 'x');
    expect(partitionRequest(req, 1)).toBeNull();
    expect(partitionRequest({ ...req, diversityMinDiff: 2 }, 4)).toBeNull();
    expect(partitionRequest({ ...req, maxCandidatesPerSlot: 5 }, 4)).toBeNull();
    expect(partitionRequest(req, 50)).toBeNull();
  });

  it('reports "not proven" when any part stopped early', () => {
    const inventory = generateFragments(gd, { count: 60, seed: 4, levels: 'max' });
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    cfg.pool = defaultPoolOptions();
    const req = buildSearchRequest(gd, 'renoa', undefined, settings, cfg, buildCandidatePool(inventory, 'renoa', cfg.pool), 'y');
    const reports = runParts(partitionRequest(req, 3, 1)!, true);
    reports[1] = { ...reports[1], status: 'time-limit', proven: false };
    const merged = mergeReports(req, reports, 3);
    expect(merged.status).toBe('time-limit');
    expect(merged.proven).toBe(false);
  });

  it('picks a sensible default thread count', () => {
    expect(autoThreads(undefined)).toBe(1);
    expect(autoThreads(4)).toBe(3);
    expect(autoThreads(32)).toBe(8);
  });
});
