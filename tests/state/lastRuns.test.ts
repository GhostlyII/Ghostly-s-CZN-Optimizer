import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetLastRuns, initLastRuns, LAST_RUN_RESULTS, LAST_RUNS_PREFIX, resetLastRunsForTests, storableRuns, useResults, type StoredRun } from '@/state/results';
import type { BuildResult } from '@/domain/optimizer/types';

const mem = new Map<string, string>();

function run(ranAt: string, results = 3): StoredRun {
  const build = { itemIds: { s1: 'f1' }, score: 1, finals: {}, sets: [], constraints: { ok: true }, conditional: {} } as unknown as BuildResult;
  return {
    report: { requestId: 'r', status: 'complete', proven: true, results: Array.from({ length: results }, () => build), nodes: 1, leaves: 1, prunedByBound: 0, prunedByFeasibility: 0, elapsedMs: 5, candidates: {} as never, combinations: 1, notes: [] },
    closest: false,
    pool: { excluded: [], perSlot: {} as never, emptySlots: [] },
    ranAt,
    cfgKey: 'k',
  };
}

beforeEach(() => {
  mem.clear();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  resetLastRunsForTests();
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  resetLastRunsForTests();
});

describe('last optimizer run per character (item 9, browser storage per profile)', () => {
  it('keeps the last run for the open profile and shows it as kept in the next session', () => {
    initLastRuns('p1');
    useResults.getState().setRun('c1', run('2026-11-20T10:00:00Z', 15));
    expect(useResults.getState().byCharacter.c1.restored).toBeUndefined();
    expect(useResults.getState().byCharacter.c1.report.results).toHaveLength(15); // the session keeps all
    resetLastRunsForTests();
    initLastRuns('p1');
    const kept = useResults.getState().byCharacter.c1;
    expect(kept.restored).toBe(true);
    expect(kept.report.results).toHaveLength(LAST_RUN_RESULTS);
    expect(kept.cfgKey).toBe('k');
  });

  it('keeps profiles apart and forgets a deleted profile', () => {
    initLastRuns('p1');
    useResults.getState().setRun('c1', run('2026-11-20T10:00:00Z'));
    resetLastRunsForTests();
    initLastRuns('p2');
    expect(useResults.getState().byCharacter.c1).toBeUndefined();
    forgetLastRuns('p1');
    expect(mem.has(LAST_RUNS_PREFIX + 'p1')).toBe(false);
  });

  it('a run made before the kept runs load wins over the kept one', () => {
    initLastRuns('p1');
    useResults.getState().setRun('c1', run('2026-11-19T10:00:00Z'));
    resetLastRunsForTests();
    useResults.getState().setRun('c1', run('2026-11-20T12:00:00Z')); // not stored yet: no profile known
    initLastRuns('p1');
    expect(useResults.getState().byCharacter.c1.ranAt).toBe('2026-11-20T12:00:00Z');
    expect(useResults.getState().byCharacter.c1.restored).toBeUndefined();
    expect(JSON.parse(mem.get(LAST_RUNS_PREFIX + 'p1')!).runs.c1.ranAt).toBe('2026-11-20T12:00:00Z');
  });

  it('ignores broken or foreign storage and never throws on a full store', () => {
    mem.set(LAST_RUNS_PREFIX + 'p1', '{not json');
    expect(() => initLastRuns('p1')).not.toThrow();
    expect(useResults.getState().byCharacter).toEqual({});
    mem.set(LAST_RUNS_PREFIX + 'p1', JSON.stringify({ runs: { c1: { report: 'x' }, c2: run('2026-11-20T10:00:00Z') } }));
    resetLastRunsForTests();
    initLastRuns('p1');
    expect(Object.keys(useResults.getState().byCharacter)).toEqual(['c2']);
    (globalThis as unknown as { localStorage: { setItem(): void } }).localStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(() => useResults.getState().setRun('c3', run('2026-11-20T11:00:00Z'))).not.toThrow();
    expect(useResults.getState().byCharacter.c3).toBeDefined();
  });

  it('drops the oldest runs beyond the size cap and never stores the kept flag', () => {
    const one = JSON.stringify(storableRuns({ a: run('2026-11-20T10:00:00Z') }).a).length;
    const out = storableRuns({ old: run('2026-11-18T10:00:00Z'), mid: { ...run('2026-11-19T10:00:00Z'), restored: true }, now: run('2026-11-20T10:00:00Z') }, one * 2 + 10);
    expect(Object.keys(out).sort()).toEqual(['mid', 'now']);
    expect(out.mid.restored).toBeUndefined();
  });
});
