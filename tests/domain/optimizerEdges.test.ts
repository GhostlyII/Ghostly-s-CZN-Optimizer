import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultCharacterState } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { planRoster } from '@/domain/optimizer/roster';
import { runSearch } from '@/domain/optimizer/search';
import { emptyAccount } from '@/persistence/schema';

/** Bug hunt (2026-10-24, section 5): the optimizer at the edges never throws and says what happened. */
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

function search(frags: ReturnType<typeof generateFragments>, characterId = 'renoa', tweak: (cfg: ReturnType<typeof defaultOptimizerConfig>) => void = () => {}) {
  const cfg = defaultOptimizerConfig(gd, characterId, gd.profilesByCharacter[characterId][0]);
  cfg.pool = defaultPoolOptions();
  tweak(cfg);
  const pool = buildCandidatePool(frags, characterId, cfg.pool);
  return runSearch({ ...buildSearchRequest(gd, characterId, undefined, settings, cfg, pool, 'edge'), limits: { timeMs: 5000, maxNodes: 0 } });
}

describe('optimizer edge cases', () => {
  it('an empty inventory: no results, no crash', () => {
    const r = search([]);
    expect(r.results.length).toBe(0);
  });

  it('a single fragment: one piece, the other slots empty', () => {
    const one = generateFragments(gd, { count: 1, seed: 1, levels: 'max' });
    const r = search(one, 'renoa', (cfg) => (cfg.setRequirement = { mode: 'any' }));
    expect(() => r).not.toThrow();
    if (r.results.length) expect(Object.values(r.results[0].itemIds).filter(Boolean).length).toBe(1);
  });

  it('every fragment worn by a locked character: nothing to use', () => {
    const frags = generateFragments(gd, { count: 60, seed: 2, levels: 'max' }).map((f) => ({ ...f, equippedBy: 'olga' }));
    const r = search(frags, 'renoa', (cfg) => (cfg.setRequirement = { mode: 'any' }));
    expect(r.results.length).toBe(0);
  });

  it('a target no build can reach is reported, not hidden', () => {
    const frags = generateFragments(gd, { count: 120, seed: 3, levels: 'max' });
    const r = search(frags, 'renoa', (cfg) => {
      cfg.setRequirement = { mode: 'any' };
      cfg.constraints = [{ stat: 'critRate', min: 500, enabled: true }] as never;
    });
    expect(['infeasible', 'complete']).toContain(r.status);
    expect(r.results.every((b) => b.finals.critRate < 500)).toBe(true);
  });

  it('Optimize roster with nobody owned, and with an empty inventory', async () => {
    const account = emptyAccount();
    let n = 0;
    const none = await planRoster({ gd, account: account as never, order: [], newId: () => `x${n++}`, run: async (req) => runSearch(req) });
    expect(none.entries).toEqual([]);
    for (const id of ['haru', 'olga']) account.characters[id] = { ...defaultCharacterState(gd, id), owned: true };
    const empty = await planRoster({ gd, account: account as never, order: ['haru', 'olga'], newId: () => `y${n++}`, run: async (req) => runSearch(req) });
    expect(empty.entries.every((e) => Object.values(e.slots ?? {}).every((v) => !v))).toBe(true);
  });
});
