import { describe, expect, it } from 'vitest';
import { computeBuildStats, defaultCharacterState } from '@/domain/calc/stats';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

/** Real search for Owen on a sample inventory with many sets (not private data): "Any sets" with and without "No broken sets" (item 53, run 2). */
describe('Owen with Any sets (checklist item 53, 2026-11-22 report: 4/1/1)', () => {
  const sets = ['black-wing', 'executioners-tool', 'conquerors-aspect', 'line-of-justice', 'cursed-corpse', 'tetras-authority', 'snowflake-of-our-first-meeting', 'sanguine-thorn'];
  const inv = generateFragments(gd, { count: 140, seed: 5300, levels: 'max', sets });
  const run = (noBroken: boolean | undefined) => {
    const cfg = defaultOptimizerConfig(gd, 'owen', gd.profilesByCharacter.owen[0]);
    cfg.pool = defaultPoolOptions();
    cfg.constraints = [];
    cfg.setRequirement = noBroken === undefined ? { mode: 'any' } : { mode: 'any', noBroken };
    cfg.topN = 12;
    const req = buildSearchRequest(gd, 'owen', defaultCharacterState(gd, 'owen'), settings, cfg, buildCandidatePool(inv, 'owen', cfg.pool), `owen-any-${String(noBroken)}`);
    return runSearch(req);
  };
  /** How many pieces of each set a result wears, as sorted counts (e.g. [4,1,1]). */
  const shape = (ids: Record<string, string | undefined>) => {
    const counts: Record<string, number> = {};
    for (const id of Object.values(ids)) {
      const f = inv.find((x) => x.id === id)!;
      counts[f.setId] = (counts[f.setId] ?? 0) + 1;
    }
    return Object.values(counts).sort((a, b) => b - a);
  };
  const allowed = (s: number[]) => {
    const key = s.join('+');
    return key === '4+2' || key === '2+2+2' || key === '6';
  };

  it('with "No broken sets" every result is 4+2 or 2+2+2 (a 4-piece set counts only 4 or more; the rest in pairs)', () => {
    const report = run(true);
    expect(report.results.length).toBeGreaterThan(0);
    for (const r of report.results) {
      const s = shape(r.itemIds);
      // A 2-piece set needs its two pieces; a 4-piece set needs four: 4+1+1 and 3+3 must not appear.
      expect(allowed(s) || s.every((n) => n % 2 === 0), s.join('+')).toBe(true);
      expect(s.join('+')).not.toBe('4+1+1');
    }
  });

  it('the flag is what changes the answer: without it nothing forces set effects, older saved settings stay as they were', () => {
    const off = run(false);
    const legacy = run(undefined);
    expect(off.results.length).toBeGreaterThan(0);
    // The two unconstrained runs agree with each other (an older saved {mode:any} has no "noBroken" and must not change).
    expect(legacy.results.map((r) => r.score)).toEqual(off.results.map((r) => r.score));
    // Without the rule the best build is at least as good as with it (a constraint can only cost score).
    const on = run(true);
    expect(off.results[0].score).toBeGreaterThanOrEqual(on.results[0].score);
    // The unconstrained list really contains broken-set builds (so the flag has something to remove).
    expect(off.results.some((r) => !allowed(shape(r.itemIds))), off.results.map((r) => shape(r.itemIds).join('+')).join(' ')).toBe(true);
    // And the finals really come from the pieces named (guards the helper above).
    const frags = Object.values(on.results[0].itemIds).map((id) => inv.find((f) => f.id === id)!);
    expect(computeBuildStats(gd, buildSearchRequest(gd, 'owen', defaultCharacterState(gd, 'owen'), settings, (() => { const c = defaultOptimizerConfig(gd, 'owen', gd.profilesByCharacter.owen[0]); c.pool = defaultPoolOptions(); return c; })(), buildCandidatePool(inv, 'owen', defaultPoolOptions()), 'x').prepared, frags).finals).toBeTruthy();
  });
});
