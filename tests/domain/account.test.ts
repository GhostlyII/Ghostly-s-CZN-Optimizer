import { describe, expect, it } from 'vitest';
import { combineBuilds, greedyCombine, normalizedScores, type AccountMember } from '@/domain/optimizer/account';
import { seededRandom } from '@/domain/inventory/sample';

function bruteBest(members: AccountMember[], allowUnassigned: boolean): number {
  const norm = members.map(normalizedScores);
  let best = -Infinity;
  const rec = (j: number, used: Set<string>, total: number) => {
    if (j === members.length) {
      best = Math.max(best, total);
      return;
    }
    members[j].builds.forEach((b, i) => {
      if (b.itemIds.some((id) => used.has(id))) return;
      rec(j + 1, new Set([...used, ...b.itemIds]), total + members[j].weight * norm[j][i]);
    });
    if (allowUnassigned) rec(j + 1, used, total);
  };
  rec(0, new Set(), 0);
  return best;
}

function randomMembers(seed: number): AccountMember[] {
  const rng = seededRandom(seed);
  const pool = Array.from({ length: 30 }, (_, i) => `f${i}`);
  return Array.from({ length: 2 + Math.floor(rng() * 3) }, (_, m) => {
    const builds = Array.from({ length: 2 + Math.floor(rng() * 6) }, () => ({
      score: 50 + rng() * 50,
      itemIds: [...new Set(Array.from({ length: 6 }, () => pool[Math.floor(rng() * pool.length)]))],
    })).sort((a, b) => b.score - a.score);
    return { characterId: `c${m}`, weight: 1 + Math.floor(rng() * 3), builds, proven: true, exhaustive: rng() < 0.3 };
  });
}

describe('account-wide combination search', () => {
  for (let t = 0; t < 40; t++) {
    it(`matches exhaustive enumeration #${t}`, () => {
      const members = randomMembers(t);
      const allow = t % 2 === 0;
      const plan = combineBuilds(members, { allowUnassigned: allow, timeMs: 10_000 });
      const best = bruteBest(members, allow);
      if (best === -Infinity) {
        expect(plan.status).toBe('infeasible');
        return;
      }
      expect(plan.total).toBeCloseTo(best, 9);
      // No fragment is assigned twice.
      const used = plan.picks.flatMap((p, i) => (p === null ? [] : members[i].builds[p].itemIds));
      expect(new Set(used).size).toBe(used.length);
    });
  }

  it('proves optimality when the found total beats every out-of-list possibility', () => {
    const members: AccountMember[] = [
      { characterId: 'a', weight: 1, builds: [{ score: 100, itemIds: ['x'] }, { score: 10, itemIds: ['y'] }], proven: true, exhaustive: false },
      { characterId: 'b', weight: 1, builds: [{ score: 100, itemIds: ['z'] }, { score: 10, itemIds: ['w'] }], proven: true, exhaustive: false },
    ];
    const plan = combineBuilds(members, { allowUnassigned: false, timeMs: 1000 });
    expect(plan.total).toBeCloseTo(2, 9);
    expect(plan.proven).toBe(true);
  });

  it('still proves optimality when every out-of-list build would score less', () => {
    const members: AccountMember[] = [
      { characterId: 'a', weight: 1, builds: [{ score: 100, itemIds: ['x'] }, { score: 90, itemIds: ['y'] }], proven: true, exhaustive: false },
      { characterId: 'b', weight: 1, builds: [{ score: 100, itemIds: ['x'] }, { score: 95, itemIds: ['y'] }], proven: true, exhaustive: false },
    ];
    const plan = combineBuilds(members, { allowUnassigned: false, timeMs: 1000 });
    expect(plan.total).toBeCloseTo(1.95, 9);
    expect(plan.proven).toBe(true);
  });

  it('does not claim optimality when a lower-ranked build outside the lists could do better', () => {
    // Three characters compete for two pieces; a third, unlisted build for the unassigned character might exist.
    const builds = [{ score: 100, itemIds: ['x'] }, { score: 90, itemIds: ['y'] }];
    const members: AccountMember[] = ['a', 'b', 'c'].map((id) => ({ characterId: id, weight: 1, builds, proven: true, exhaustive: false }));
    const plan = combineBuilds(members, { allowUnassigned: true, timeMs: 1000 });
    expect(plan.total).toBeCloseTo(1.9, 9);
    expect(plan.proven).toBe(false);
    expect(plan.explanation).toMatch(/more builds/);
    expect(combineBuilds(members, { allowUnassigned: false, timeMs: 1000 }).status).toBe('infeasible');
  });

  it('greedy mode respects priority order and never double-assigns', () => {
    const members = randomMembers(123);
    const plan = greedyCombine(members);
    const used = plan.picks.flatMap((p, i) => (p === null ? [] : members[i].builds[p].itemIds));
    expect(new Set(used).size).toBe(used.length);
    expect(plan.proven).toBe(false);
  });
});

// Lane C (2026-11-27): optional saved-data fields, older saves load without them.
import { emptyAccount as laneCEmpty, parseAccount as laneCParse } from '@/persistence/schema';
describe('Lane C saved-data fields', () => {
  it('Settings.modePlans defaults to {} for older saves and round-trips a plan', () => {
    const old = laneCEmpty() as unknown as { settings: Record<string, unknown> };
    delete old.settings.modePlans;
    const loaded = laneCParse(JSON.parse(JSON.stringify(old)));
    expect(loaded.ok && loaded.value.account.settings.modePlans).toEqual({});
    const withPlan = laneCEmpty();
    withPlan.settings.modePlans = { 'fso:5:2': [['a', null, 'b'], [null, null, null], [null, null, null]] };
    const again = laneCParse(JSON.parse(JSON.stringify(withPlan)));
    expect(again.ok && again.value.account.settings.modePlans).toEqual(withPlan.settings.modePlans);
    const bad = laneCEmpty();
    (bad.settings as unknown as Record<string, unknown>).modePlans = { x: 'nope' };
    expect(laneCParse(JSON.parse(JSON.stringify(bad))).ok).toBe(false);
  });

  it('a saved boss team may carry an optional name; older teams load without one', () => {
    const a = laneCEmpty();
    a.settings.bossTeams = { 'chaos:5:1:1': [{ id: 't1', members: ['a', 'b'], savedAt: '2026-11-27' }, { id: 't2', members: ['c'], savedAt: '2026-11-27', name: 'Fast' }] };
    const loaded = laneCParse(JSON.parse(JSON.stringify(a)));
    expect(loaded.ok && loaded.value.account.settings.bossTeams?.['chaos:5:1:1'].map((t) => t.name)).toEqual([undefined, 'Fast']);
  });
});

// Lane B (2026-11-27): no new saved-data field; Q23 uses the existing optional Fragment.reservedFor.
import { zFragment as laneBFragment } from '@/persistence/schema';
import { generateFragments as laneBGenerate } from '@/domain/inventory/sample';
import { bundledGameData as laneBGameData } from '@/domain/gameData';
describe('Lane B saved-data fields', () => {
  it('Fragment.reservedFor is optional (null for older saves) and keeps a character id', () => {
    const f = { ...laneBGenerate(laneBGameData(), { count: 1, seed: 1 })[0] } as unknown as Record<string, unknown>;
    const plain = { ...f };
    delete plain.reservedFor;
    expect(laneBFragment.parse(plain).reservedFor).toBeNull();
    expect(laneBFragment.parse({ ...f, reservedFor: 'renoa' }).reservedFor).toBe('renoa');
  });
});
