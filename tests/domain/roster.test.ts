import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { betterRecommendationRank, combineRoster, planRoster, priorityWeight, rosterValue, type RosterBuild, type RosterMember } from '@/domain/optimizer/roster';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { standardBuild } from '@/domain/calc/buildRank';
import { characterSetup } from '@/domain/calc/accountRanks';
import { runSearch } from '@/domain/optimizer/search';
import { gradeName, nextStep, nextStepText } from '@/domain/calc/gradeGoals';
import type { BuildRank } from '@/domain/calc/buildRank';
import { seededRandom } from '@/domain/inventory/sample';

const gd = bundledGameData();
const rank = (percent: number, targetsMet = true): BuildRank =>
  ({ rank: 'a', modifier: '', label: 'A', percent, rawPercent: percent, perfectPercent: null, zero: { reachable: false, missing: [] }, gameBar: null, rollLuck: null, damagePercent: percent, piecesPercent: percent, pieceRatings: {}, nextAt: null, pieces: 6, targetsMet, unmet: targetsMet ? [] : ['DEF ≥ 300 (has 250)'], unmetRequired: targetsMet ? [] : ['DEF ≥ 300 (has 250)'], unmetOptional: [], cappedBy: !targetsMet && percent >= 80 ? 'required' : null, cappedByTargets: !targetsMet && percent >= 80, usefulRolls: 30, standardUsefulRolls: 36, totalRolls: 48 }) as BuildRank;
const build = (ids: string[], percent: number, targetsMet = true): RosterBuild => ({ slots: Object.fromEntries(ids.map((id, i) => [['shock', 'suppression', 'denial', 'ideal', 'desire', 'imagination'][i], id])), rank: rank(percent, targetsMet), kept: 0 });

describe('automatic roster recommendations', () => {
  function fixture() {
    const account = emptyAccount();
    const cid = 'adelheid';
    account.characters[cid] = { ...defaultCharacterState(gd, cid), owned: true };
    // The game build is her Support build; the second one is a hand-made damage build (the guides' Sproot / Offensive builds are gone, game round 2026-12-05).
    const sproot = { ...gd.profilesByCharacter[cid].find(p => p.id === 'adelheid--game')!, setOptions: [] };
    const offensive = { ...sproot, id: 'adelheid--alt', name: 'Offensive', role: 'dps-def' as const, defaultObjective: 'damage' as const };
    const data: typeof gd = { ...gd, profilesByCharacter: { ...gd.profilesByCharacter, [cid]: [sproot, offensive] } };
    const cfg = { ...defaultOptimizerConfig(data, cid, sproot, account.settings), timeLimitSec: 12 };
    const p = prepareCharacter(data, cid, account.characters[cid], account.settings, []);
    account.inventory = standardBuild(data, p, cfg.objective, sproot);
    account.optimizerConfigs[cid] = cfg;
    return { account, data, cid, cfg, sproot, offensive };
  }

  it('optimizes the recommended source preset once for an unpinned character and leaves the account alone', async () => {
    const { account, data, cid, cfg, sproot } = fixture();
    const before = structuredClone(account);
    const budgets: number[] = [];
    let n = 0;
    const plan = await planRoster({ gd: data, account, order: [cid], newId: () => String(n++), run: async req => { budgets.push(req.limits.timeMs); return runSearch(req); } });
    expect(plan.searches).toBe(1);
    expect(budgets.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(cfg.timeLimitSec * 1000);
    expect(plan.entries[0].recommendation).toMatchObject({ profileId: sproot.id, automatic: true });
    expect(plan.entries[0].before).toBeNull(); // no worn gear: selection came from optimized builds
    expect(plan.entries[0].recommendation?.config.objective.kind).toBe('shield'); // Adelheid's game build is a DEF vanguard on the Shield goal (game round C9)
    expect(account).toEqual(before);
  });

  it('keeps a user-selected recommendation even when another can grade higher', async () => {
    const { account, data, cid, sproot } = fixture();
    account.characters[cid].activeProfileId = sproot.id;
    account.optimizerConfigs[cid] = defaultOptimizerConfig(data, cid, sproot, account.settings);
    let n = 0;
    const plan = await planRoster({ gd: data, account, order: [cid], newId: () => String(n++), run: async req => runSearch(req) });
    expect(plan.searches).toBe(1);
    expect(plan.entries[0].recommendation).toMatchObject({ profileId: sproot.id, automatic: false });
    expect(account.characters[cid].activeProfileId).toBe(sproot.id);
  });

  it('reconsiders a previously automatic choice on later runs and preserves source order on ties', async () => {
    const { account, data, cid, sproot, offensive } = fixture();
    account.characters[cid].automaticProfileId = offensive.id;
    data.profilesByCharacter[cid] = [sproot, { ...sproot, id: offensive.id }];
    let n = 0;
    const plan = await planRoster({ gd: data, account, order: [cid], newId: () => String(n++), run: async req => runSearch(req) });
    expect(plan.searches).toBe(1);
    expect(plan.entries[0].recommendation).toMatchObject({ profileId: sproot.id, automatic: true });
    expect(account.characters[cid].automaticProfileId).toBe(offensive.id); // preview never applies
  });

  it('uses an explicit recommendation as the Optimizer default, keeping matching edits and unpinned defaults', () => {
    const { account, data, cid, sproot, offensive } = fixture();
    const saved = defaultOptimizerConfig(data, cid, sproot, account.settings);
    saved.objective.kind = 'hp';
    account.optimizerConfigs[cid] = saved;
    expect(characterSetup(data, account, cid).cfg.objective.kind).toBe('hp');
    account.characters[cid].activeProfileId = offensive.id;
    const selected = characterSetup(data, account, cid);
    expect(selected.cfg.profileId).toBe(offensive.id);
    expect(selected.cfg.objective).toEqual(defaultOptimizerConfig(data, cid, offensive, account.settings).objective);
    account.optimizerConfigs[cid] = { ...selected.cfg, objective: { ...selected.cfg.objective, kind: 'hp' } };
    expect(characterSetup(data, account, cid).cfg.objective.kind).toBe('hp');
  });

  it('compares displayed grades before percentages, including a goal-capped grade', () => {
    const capped = { ...rank(130), rank: 'a' as const, modifier: '+' as const, label: 'A+', cappedByTargets: true, cappedBy: 'optional' as const };
    const s = { ...rank(92), rank: 's' as const, label: 'S' };
    expect(betterRecommendationRank(s, capped)).toBe(true);
    expect(betterRecommendationRank(capped, s)).toBe(false);
  });

  it('reports cancellation during recommendation comparison and does not alter the account', async () => {
    const { account, data, cid } = fixture();
    const before = structuredClone(account);
    let cancelled = false, n = 0;
    const plan = await planRoster({ gd: data, account, order: [cid], isCancelled: () => cancelled, newId: () => String(n++), run: async req => { const r = runSearch(req); cancelled = true; return r; } });
    expect(plan.status).toBe('cancelled');
    expect(plan.searches).toBe(1);
    expect(account).toEqual(before);
  });

  it('does not invent an automatic choice when no pieces are available, and labels limited comparisons', async () => {
    const { account, data, cid } = fixture();
    let n = 0;
    const limited = await planRoster({ gd: data, account, order: [cid], newId: () => String(n++), run: async req => ({ ...runSearch(req), status: 'time-limit', proven: false }) });
    expect(limited.status).toBe('time-limit');
    expect(limited.notes.join(' ')).toContain('not a guaranteed optimal build for this preset');
    account.inventory = [];
    const empty = await planRoster({ gd: data, account, order: [cid], newId: () => String(n++), run: async req => runSearch(req) });
    expect(empty.entries[0].slots).toBeNull();
    expect(empty.entries[0].recommendation).toBeUndefined();
  });
});

describe('Optimize roster: combination', () => {
  it('never uses a piece twice and gives the contested piece to the higher priority', () => {
    const members: RosterMember[] = [
      { characterId: 'top', builds: [build(['x', 'a1'], 110), build(['b1', 'a2'], 100)] },
      { characterId: 'low', builds: [build(['x', 'c1'], 120), build(['d1', 'c2'], 115)] },
    ];
    const c = combineRoster(members, 1000);
    expect(c.picks).toEqual([0, 1]);
  });

  it('prefers a build that meets the stat goals over a stronger one that misses them', () => {
    const members: RosterMember[] = [{ characterId: 'a', builds: [build(['p1'], 120, false), build(['p2'], 95, true)] }];
    expect(combineRoster(members, 1000).picks).toEqual([1]);
  });

  it('does not strip a lower-priority character for a tiny gain of a higher one (priority weight 0.6 per step)', () => {
    // top gains 1% by taking x; low would lose 30%. 0.6 weight: 1 x 0.01 < 0.6 x 0.30, so low keeps x.
    const members: RosterMember[] = [
      { characterId: 'top', builds: [build(['x', 'a'], 101), build(['b', 'a2'], 100)] },
      { characterId: 'low', builds: [build(['x', 'c'], 100), build(['d', 'c2'], 70)] },
    ];
    expect(combineRoster(members, 1000).picks).toEqual([1, 0]);
  });

  it('matches exhaustive enumeration on random lists', () => {
    for (let t = 0; t < 25; t++) {
      const rng = seededRandom(t + 7);
      const pool = Array.from({ length: 14 }, (_, i) => `f${i}`);
      const members: RosterMember[] = Array.from({ length: 2 + Math.floor(rng() * 3) }, (_, m) => ({
        characterId: `c${m}`,
        builds: Array.from({ length: 1 + Math.floor(rng() * 5) }, () => build([...new Set(Array.from({ length: 3 }, () => pool[Math.floor(rng() * pool.length)]))], 60 + rng() * 60, rng() < 0.7)),
      }));
      let best = -Infinity;
      const rec = (j: number, used: Set<string>, total: number) => {
        if (j === members.length) return void (best = Math.max(best, total));
        members[j].builds.forEach((b) => {
          const ids = Object.values(b.slots) as string[];
          if (ids.some((id) => used.has(id))) return;
          rec(j + 1, new Set([...used, ...ids]), total + rosterValue(b, j));
        });
        rec(j + 1, used, total);
      };
      rec(0, new Set(), 0);
      expect(combineRoster(members, 10_000).value).toBeCloseTo(best, 9);
    }
    expect(priorityWeight(0)).toBe(1);
  });
});

describe('Optimize roster: plan on sample pieces', () => {
  it('gives owned, unlocked characters disjoint builds and leaves locked ones alone', async () => {
    const account = emptyAccount();
    account.inventory = generateFragments(gd, { count: 120, seed: 5, levels: 'max' });
    for (const id of ['haru', 'olga', 'tiphera']) account.characters[id] = { ...defaultCharacterState(gd, id), owned: true, locked: id === 'tiphera' };
    // Any sets, so random sample pieces can form builds quickly.
    for (const id of ['haru', 'olga']) {
      const { defaultOptimizerConfig } = await import('@/domain/optimizer/prepare');
      const prof = gd.profilesByCharacter[id][0];
      account.optimizerConfigs[id] = { ...defaultOptimizerConfig(gd, id, prof), setRequirement: { mode: 'any' }, timeLimitSec: 5 } as never;
    }
    let n = 0;
    const plan = await planRoster({ gd, account: account as never, order: ['haru', 'olga', 'tiphera'], newId: () => `t${n++}`, run: async (req) => runSearch(req) });
    expect(plan.locked).toEqual(['tiphera']);
    expect(plan.entries.map((e) => e.characterId)).toEqual(['haru', 'olga']);
    const ids = plan.entries.flatMap((e) => Object.values(e.slots ?? {}).filter(Boolean));
    expect(ids.length).toBeGreaterThan(6);
    expect(new Set(ids).size).toBe(ids.length);
    expect(plan.entries.every((e) => e.after)).toBe(true);
    // Only the picked characters take part; Olga is left out and her (currently worn) pieces stay hers.
    const olgaPiece = account.inventory.find((f) => f.slot === 'shock')!;
    olgaPiece.equippedBy = 'olga';
    const only = await planRoster({ gd, account: account as never, order: ['haru', 'olga', 'tiphera'], include: new Set(['haru']), newId: () => `u${n++}`, run: async (req) => runSearch(req) });
    expect(only.entries.map((e) => e.characterId)).toEqual(['haru']);
    expect(only.skipped).toEqual(['olga']);
    expect(Object.values(only.entries[0].slots ?? {})).not.toContain(olgaPiece.id);
  }, 60_000);
});

describe('grade meanings and next steps', () => {
  it('names the grades and the next step, stat goals first', () => {
    expect(gradeName(rank(115))).toBe('Fully built');
    expect(gradeName(rank(101))).toBe('Strong');
    expect(gradeName(rank(92))).toBe('Well built');
    expect(gradeName(rank(84))).toBe('Built');
    expect(gradeName(rank(70))).toBe('Needs work');
    expect(gradeName({ ...rank(0), pieces: 0 })).toBe('Not built yet');
    expect(gradeName(rank(95, false))).toBe('Stat goals missed');
    expect(nextStep(rank(87))).toMatchObject({ step: { label: 'S' }, rolls: 2 });
    expect(nextStep(rank(120))).toBeNull();
    expect(nextStepText(rank(95, false))).toMatch(/^Meet the stat goals first \(DEF ≥ 300/);
  });
});

describe('stat goals for every character (the owner, 2026-10-22)', () => {
  it('adds missing guide goals to saved settings, enabled when required, and keeps the player\'s own switches', async () => {
    const { defaultOptimizerConfig, withStatGoals } = await import('@/domain/optimizer/prepare');
    const prof = gd.profilesByCharacter.renoa[0];
    const saved = { ...defaultOptimizerConfig(gd, 'renoa', prof), constraints: [] };
    expect(withStatGoals(gd, 'renoa', saved).constraints).toMatchObject([{ stat: 'critRate', min: 60, enabled: true }]);
    const off = { ...saved, constraints: [{ stat: 'critRate' as const, min: 60, enabled: false }] };
    expect(withStatGoals(gd, 'renoa', off).constraints).toEqual(off.constraints);
    // Optional goals are on too, marked optional; an old saved copy stored off is switched on.
    const mikaCfg = defaultOptimizerConfig(gd, 'mika', gd.profilesByCharacter.mika[0]);
    expect(withStatGoals(gd, 'mika', { ...mikaCfg, constraints: [] }).constraints).toMatchObject([{ stat: 'egoRecovery', min: 40, enabled: true }, { stat: 'egoRecovery', min: 90, enabled: true, optional: true }]);
    // An old saved copy of the guide's optional Ego Recovery 40, stored off: 40 is now required (A) and is switched on, as the old
    // optional default was not the player's choice; the new optional 90 (S) is added.
    const oldSaved = { ...mikaCfg, constraints: [{ stat: 'egoRecovery' as const, min: 40, basis: 'screen' as const, enabled: false, note: 'Prydwen stat goal (optional). Game files (Potential 7): ...' }] };
    expect(withStatGoals(gd, 'mika', oldSaved).constraints).toMatchObject([{ min: 40, enabled: true }, { min: 90, enabled: true, optional: true }]);
    expect(withStatGoals(gd, 'mika', oldSaved).constraints[0].optional).toBeUndefined();
    // A current required goal the player switched off stays off.
    const switchedOff = { ...mikaCfg, constraints: mikaCfg.constraints.map((c) => (c.optional ? c : { ...c, enabled: false })) };
    expect(withStatGoals(gd, 'mika', switchedOff).constraints[0]).toMatchObject({ min: 40, enabled: false });
  });

  it('5.0.133: old saved guide goals migrate to the Potential 7 goals; retired ones go, edited ones stay', async () => {
    const { defaultOptimizerConfig, withStatGoals } = await import('@/domain/optimizer/prepare');
    const base = defaultOptimizerConfig(gd, 'nine', gd.profilesByCharacter.nine?.[0] ?? null);
    const old = (stat: 'def' | 'critRate', min: number) => ({ stat, min, basis: 'screen' as const, enabled: true, note: 'Prydwen stat goal.' });
    // Nine's old required 350 becomes the optional upper limit, and the required 300 is added.
    // 5.0.134: the A threshold is listed before the S upper limit.
    const nine = withStatGoals(gd, 'nine', { ...base, constraints: [old('def', 350)] }).constraints;
    expect(nine).toMatchObject([{ min: 300 }, { min: 350, optional: true }]);
    expect(nine[0].optional).toBeUndefined();
    // A saved 5.0.133 order (350 before 300) is put right; a custom target keeps its place.
    const custom = { stat: 'critRate' as const, min: 50, enabled: true, note: 'Mine' };
    const saved133 = withStatGoals(gd, 'nine', { ...base, constraints: [custom, ...[...nine].reverse()] });
    expect(saved133.constraints.map((c) => c.min)).toEqual([50, 300, 350]);
    expect(withStatGoals(gd, 'nine', saved133)).toBe(saved133);
    // Luke's retired Crit Chance 50 is replaced by 40 (A) and 70 (S).
    const luke = defaultOptimizerConfig(gd, 'luke', null);
    expect(withStatGoals(gd, 'luke', { ...luke, constraints: [old('critRate', 50)] }).constraints.map((c) => c.min)).toEqual([40, 70]);
    // A goal the player edited to another value stays, and no goal is added on that stat.
    expect(withStatGoals(gd, 'nine', { ...base, constraints: [old('def', 320)] }).constraints.map((c) => c.min)).toEqual([320]);
  });
});
