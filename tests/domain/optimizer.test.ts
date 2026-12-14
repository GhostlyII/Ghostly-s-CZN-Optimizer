import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState } from '@/domain/calc/stats';
import { conditionalFromSets, makeEvaluator, type ObjectiveConfig } from '@/domain/calc/objectives';
import { generateFragments, seededRandom } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions, type OptimizerConfig } from '@/domain/optimizer/prepare';
import { BranchAndBoundSearch, runSearch } from '@/domain/optimizer/search';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import type { CharacterState, FinalStatId, Fragment } from '@/domain/types';

const gd = bundledGameData();
const SETS = ['black-wing', 'executioners-tool', 'conquerors-aspect', 'line-of-justice', 'cursed-corpse', 'tetras-authority', 'healers-journey'];
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

function state(characterId: string): CharacterState {
  return {
    ...defaultCharacterState(gd, characterId),
    partner: { name: 'p', atk: 120, def: 30, hp: 50, atkPct: 8, defPct: 4, hpPct: 0, critRate: 2, critDmg: 5 },
  };
}

function randomConfig(rng: () => number, characterId: string): OptimizerConfig {
  const cfg = defaultOptimizerConfig(gd, characterId, null);
  cfg.pool = defaultPoolOptions();
  const kinds: ObjectiveConfig['kind'][] = ['damage', 'damage', 'weighted', 'weighted', 'shield', 'hp'];
  const kind = kinds[Math.floor(rng() * kinds.length)];
  cfg.objective = {
    ...cfg.objective,
    kind,
    basis: rng() < 0.5 ? 'kit' : 'guide',
    scaling: rng() < 0.3 ? 'def' : 'atk',
    damageMix: { extraAttack: Math.round(rng() * 10) / 10, dot: Math.round(rng() * 5) / 10 },
    weights: { atk: rng(), critRate: rng(), critDmg: rng(), def: rng() * 0.5, hp: rng() * 0.3, egoRecovery: rng() * 0.2, extraDmg: rng() * 0.5, [`${gd.characterById[characterId].attribute}Dmg`]: rng() * 0.8 },
  };
  for (const k of Object.keys(cfg.objective.uptimes)) cfg.objective.uptimes[k] = Math.round(rng() * 10) / 10;
  cfg.topN = 1 + Math.floor(rng() * 8);
  return cfg;
}

function resultScoreViaUiPath(req: ReturnType<typeof buildSearchRequest>, inventory: Fragment[], itemIds: Record<string, string | undefined>): number {
  const frags = Object.values(itemIds).map((id) => inventory.find((f) => f.id === id)!);
  const stats = computeBuildStats(gd, req.prepared, frags);
  return makeEvaluator(req.formulas, req.prepared, req.objective).score(stats.finals, conditionalFromSets(stats.sets.active, req.objective));
}

describe('branch-and-bound matches brute force', () => {
  // Hugo, Anika, Rin, Diana, Hilde, Nine and Heidemarie have Potential 7 thresholds that feed kit damage
  // (Extra DMG% from ATK, ATK%, Crit from ATK, Extra DMG% from Crit, element from Extra DMG%, element from DEF / ATK).
  const characters = ['renoa', 'nine', 'mika', 'heidemarie', 'tressa', 'hugo', 'anika', 'rin', 'diana', 'hilde', 'veronica', 'adelheid'];
  for (let trial = 0; trial < 60; trial++) {
    it(`random problem #${trial}`, () => {
      const rng = seededRandom(1000 + trial);
      const characterId = characters[trial % characters.length];
      const inventory = generateFragments(gd, { count: 22 + Math.floor(rng() * 10), seed: 5000 + trial, sets: SETS });
      const cfg = randomConfig(rng, characterId);
      const variant = trial % 6;
      if (variant === 1) {
        // a minimum target somewhere around what the pool can reach
        cfg.constraints = [{ stat: 'critRate' as FinalStatId, min: 15 + rng() * 25, enabled: true }];
      } else if (variant === 2) {
        cfg.constraints = [{ stat: 'atk' as FinalStatId, min: 500 + rng() * 200, enabled: true }, { stat: 'critDmg' as FinalStatId, max: 170 + rng() * 30, enabled: true }];
      } else if (variant === 3) {
        cfg.setRequirement = { mode: 'options', options: [{ label: 'a', sets: [{ setId: 'black-wing', pieces: 2 }, { setId: 'executioners-tool', pieces: 2 }] }, { label: 'b', sets: [{ setId: 'conquerors-aspect', pieces: 4 }] }] };
      } else if (variant === 4) {
        cfg.pool.mainStats = { ideal: ['critRate', 'critDmg'], imagination: ['atkPct', 'defPct'] };
      } else if (variant === 5) {
        cfg.diversityMinDiff = 2;
      }
      const soft = variant === 2 && rng() < 0.5;
      const pool = buildCandidatePool(inventory, characterId, cfg.pool);
      const req = buildSearchRequest(gd, characterId, state(characterId), settings, cfg, pool, `t${trial}`, { soft });
      const report = runSearch(req);
      const brute = bruteForceTopN(gd, req, inventory);

      expect(report.status === 'complete' || report.status === 'infeasible').toBe(true);
      expect(report.proven).toBe(true);
      if (cfg.diversityMinDiff > 0) {
        // Diverse results are a filtered subset of the exact list: the first must be the optimum.
        if (brute.length) expect(report.results[0].score).toBeCloseTo(brute[0].score, 6);
        for (let i = 0; i < report.results.length; i++)
          for (let j = 0; j < i; j++) {
            const diff = Object.keys({ ...report.results[i].itemIds, ...report.results[j].itemIds }).filter((s) => report.results[i].itemIds[s as 'shock'] !== report.results[j].itemIds[s as 'shock']).length;
            expect(diff).toBeGreaterThanOrEqual(cfg.diversityMinDiff);
          }
        return;
      }
      expect(report.results.map((r) => r.score).length).toBe(brute.length);
      report.results.forEach((r, i) => {
        expect(r.score).toBeCloseTo(brute[i].score, 6);
        // Re-scoring through the UI's calculation path gives the same value (soft penalty aside).
        if (!soft) expect(resultScoreViaUiPath(req, inventory, r.itemIds)).toBeCloseTo(r.score, 6);
        // Legal: one fragment per slot, each from its own slot.
        for (const [slot, id] of Object.entries(r.itemIds)) expect(inventory.find((f) => f.id === id)?.slot).toBe(slot);
        if (!soft) expect(r.constraints.ok).toBe(true);
      });
    });
  }

  it('handles a larger problem (~118k combinations) exactly', () => {
    const inventory = generateFragments(gd, { count: 45, seed: 777, sets: SETS, levels: 'max' });
    const cfg = defaultOptimizerConfig(gd, 'renoa', gd.profileById['renoa--game']);
    cfg.pool = defaultPoolOptions();
    cfg.topN = 10;
    const pool = buildCandidatePool(inventory, 'renoa', cfg.pool);
    const req = buildSearchRequest(gd, 'renoa', state('renoa'), settings, cfg, pool, 'big');
    const report = runSearch(req);
    const brute = bruteForceTopN(gd, req, inventory);
    expect(report.proven).toBe(true);
    report.results.forEach((r, i) => expect(r.score).toBeCloseTo(brute[i].score, 6));
    expect(report.nodes).toBeLessThan(report.combinations);
  });
});

describe('search controls', () => {
  const big = generateFragments(gd, { count: 900, seed: 99, levels: 'max' });

  it('stops at the time limit, keeps the best found and does not claim optimality', () => {
    // A deliberately hard problem: 3000 fragments, expected kit damage (Weighted stats), no main-stat filters.
    const huge = generateFragments(gd, { count: 3000, seed: 4242 });
    const cfg = defaultOptimizerConfig(gd, 'kayron', gd.profilesByCharacter.kayron[0]);
    cfg.objective = { ...cfg.objective, basis: 'kit' };
    cfg.constraints = [];
    cfg.setRequirement = { mode: 'any' };
    cfg.pool = defaultPoolOptions();
    cfg.useDominance = false;
    const pool = buildCandidatePool(huge, 'kayron', cfg.pool);
    const req = { ...buildSearchRequest(gd, 'kayron', undefined, settings, cfg, pool, 'tl'), limits: { timeMs: 200, maxNodes: 0 } };
    const report = runSearch(req);
    expect(report.status).toBe('time-limit');
    expect(report.proven).toBe(false);
    expect(report.results.length).toBeGreaterThan(0);
  });

  it('can be cancelled between time slices', () => {
    const cfg = defaultOptimizerConfig(gd, 'renoa', null, { defaultGoal: 'profile' });
    cfg.pool = defaultPoolOptions();
    cfg.useDominance = false;
    const pool = buildCandidatePool(big, 'renoa', cfg.pool);
    const search = new BranchAndBoundSearch(buildSearchRequest(gd, 'renoa', undefined, settings, cfg, pool, 'c'));
    expect(search.step(20)).toBe(false);
    search.cancel();
    search.step(20);
    const report = search.report();
    expect(report.status).toBe('cancelled');
    expect(report.proven).toBe(false);
  });

  it('defaults to the weighted goal with open main stats, and can follow the profile instead', () => {
    const profile = gd.profilesByCharacter.kayron[0];
    const weighted = defaultOptimizerConfig(gd, 'kayron', profile);
    expect(weighted.objective.kind).toBe('weighted');
    expect(weighted.pool.mainStats).toEqual(defaultPoolOptions().mainStats);
    const byProfile = defaultOptimizerConfig(gd, 'kayron', profile, { defaultGoal: 'profile' });
    expect(byProfile.objective.kind).toBe(profile.defaultObjective);
  });

  it('is deterministic for identical inputs', () => {
    const inv = generateFragments(gd, { count: 120, seed: 3, levels: 'max' });
    const cfg = defaultOptimizerConfig(gd, 'kayron', gd.profilesByCharacter.kayron[0]);
    cfg.objective = { ...cfg.objective, basis: 'kit' };
    cfg.constraints = [];
    cfg.setRequirement = { mode: 'any' };
    cfg.pool = defaultPoolOptions();
    const pool = buildCandidatePool(inv, 'kayron', cfg.pool);
    const a = runSearch(buildSearchRequest(gd, 'kayron', undefined, settings, cfg, pool, 'd1'));
    const b = runSearch(buildSearchRequest(gd, 'kayron', undefined, settings, cfg, pool, 'd2'));
    expect(a.results.map((r) => r.itemIds)).toEqual(b.results.map((r) => r.itemIds));
  });

  it('reports proven infeasibility when targets cannot be met, and closest builds in soft mode', () => {
    const inv = generateFragments(gd, { count: 40, seed: 11, sets: SETS });
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    cfg.pool = defaultPoolOptions();
    cfg.constraints = [{ stat: 'critRate', min: 500, enabled: true }];
    const pool = buildCandidatePool(inv, 'renoa', cfg.pool);
    const hard = runSearch(buildSearchRequest(gd, 'renoa', undefined, settings, cfg, pool, 'inf'));
    expect(hard.status).toBe('infeasible');
    expect(hard.proven).toBe(true);
    const softReq = buildSearchRequest(gd, 'renoa', undefined, settings, cfg, pool, 'soft', { soft: true });
    const soft = runSearch(softReq);
    expect(soft.results.length).toBeGreaterThan(0);
    expect(soft.results[0].constraints.ok).toBe(false);
    expect(soft.results[0].score).toBeCloseTo(bruteForceTopN(gd, softReq, inv)[0].score, 6);
    // The closest build reaches the highest Crit Rate any combination can reach (character-screen
    // Crit Rate: combat-only bonuses switched off).
    const allOff = Object.fromEntries(Object.keys(cfg.objective.uptimes).map((k) => [k, 0]));
    const critOnly = buildSearchRequest(gd, 'renoa', undefined, settings, { ...cfg, constraints: [], objective: { ...cfg.objective, kind: 'weighted', weights: { critRate: 1 }, uptimes: allOff } }, pool, 'crit');
    const maxCritBuild = bruteForceTopN(gd, critOnly, inv)[0];
    const frags = Object.values(maxCritBuild.itemIds).map((id) => inv.find((f) => f.id === id)!);
    const maxCrit = computeBuildStats(gd, critOnly.prepared, frags).finals.critRate;
    expect(soft.results[0].finals.critRate).toBeCloseTo(maxCrit, 6);
  });
});

describe('candidate pool rules', () => {
  const inv = generateFragments(gd, { count: 30, seed: 21, sets: SETS }).map((f, i) => ({
    ...f,
    equippedBy: i % 5 === 0 ? 'kayron' : i % 7 === 0 ? 'renoa' : null,
    reservedFor: i % 11 === 0 ? 'nine' : null,
    locked: i % 2 === 0,
  }));

  it('takes pieces only from lower-priority, unlocked characters by default (the owner, 2026-10-22)', () => {
    const of = (p: ReturnType<typeof buildCandidatePool>) => p.candidates.map((c) => inv.find((x) => x.id === c.id)!);
    // Priority: kayron above renoa above nine.
    const owners = { priority: ['kayron', 'renoa', 'nine'], locked: new Set<string>() };
    const pool = buildCandidatePool(inv, 'renoa', defaultPoolOptions(), new Set(), owners);
    expect(of(pool).some((f) => f.equippedBy === 'kayron')).toBe(false);
    expect(of(pool).some((f) => f.reservedFor === 'nine')).toBe(true);
    expect(pool.excluded.find((e) => e.reason === 'Belongs to a higher-priority character')).toBeTruthy();
    // A lock protects a character whatever their priority.
    const locked = buildCandidatePool(inv, 'renoa', defaultPoolOptions(), new Set(), { ...owners, locked: new Set(['nine']) });
    expect(of(locked).some((f) => f.reservedFor === 'nine')).toBe(false);
    expect(locked.excluded.find((e) => e.reason === 'Belongs to a locked character')).toBeTruthy();
  });

  it("'anyone' takes from every unlocked character, 'none' from nobody; older callers without a priority take nothing", () => {
    const of = (p: ReturnType<typeof buildCandidatePool>) => p.candidates.map((c) => inv.find((x) => x.id === c.id)!);
    const owners = { priority: ['kayron', 'renoa', 'nine'], locked: new Set(['nine']) };
    const anyone = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), takeFrom: 'anyone' }, new Set(), owners);
    expect(of(anyone).some((f) => f.equippedBy === 'kayron')).toBe(true);
    expect(of(anyone).some((f) => f.reservedFor === 'nine')).toBe(false);
    const none = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), takeFrom: 'none' }, new Set(), owners);
    for (const f of of(none)) expect((f.equippedBy === null || f.equippedBy === 'renoa') && (f.reservedFor === null || f.reservedFor === 'renoa')).toBe(true);
    const noContext = buildCandidatePool(inv, 'renoa', defaultPoolOptions());
    for (const f of of(noContext)) expect(f.equippedBy === null || f.equippedBy === 'renoa').toBe(true);
    // Settings saved before 5.0.25: the old switch on means 'anyone'.
    const legacy = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), takeFrom: undefined, includeEquippedByOthers: true }, new Set(), { priority: [], locked: new Set() });
    expect(of(legacy).some((f) => f.equippedBy === 'kayron')).toBe(true);
  });

  it('respects reservations, lock filters and pinned slots', () => {
    const pool = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), includeEquippedByOthers: true });
    expect(pool.candidates.some((c) => inv.find((x) => x.id === c.id)!.reservedFor === 'nine')).toBe(false);
    const lockedOnly = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), lock: 'lockedOnly', includeEquippedByOthers: true, includeReservedForOthers: true });
    expect(lockedOnly.candidates.every((c) => inv.find((x) => x.id === c.id)!.locked)).toBe(true);
    const pinned = inv.find((f) => f.slot === 'ideal')!;
    const pin = buildCandidatePool(inv, 'renoa', { ...defaultPoolOptions(), includeEquippedByOthers: true, includeReservedForOthers: true, slotLocks: { ideal: pinned.id } });
    expect(pin.candidates.filter((c) => c.slot === 'ideal').map((c) => c.id)).toEqual([pinned.id]);
  });
});

describe('optimizer defaults from the guides', () => {
  const gd = bundledGameData();
  it('turns the guide stat goals into targets, all on; the optional ones marked optional', () => {
    // 5.0.133: the Potential 7 threshold is required (A), the point where its bonus is full optional (S).
    const nine = defaultOptimizerConfig(gd, 'nine', gd.profilesByCharacter.nine?.[0] ?? null);
    expect(nine.constraints[0]).toMatchObject({ stat: 'def', min: 300, enabled: true, basis: 'screen' });
    expect(nine.constraints[0].optional).toBeUndefined();
    expect(nine.constraints[0].note).toMatch(/^Potential 7 stat goal \(for A\)\./);
    expect(nine.constraints[1]).toMatchObject({ stat: 'def', min: 350, enabled: true, optional: true });
    expect(nine.constraints[1].note).toMatch(/^Potential 7 stat goal \(optional, for S\)\./);
    const cassius = defaultOptimizerConfig(gd, 'cassius', null);
    expect(cassius.constraints[0]).toMatchObject({ stat: 'hp', min: 700, enabled: true });
    expect(cassius.constraints[0].optional).toBeUndefined();
    // Every goal names a real character; the guide's wording is not shipped (2026-10-23).
    for (const [cid, goals] of Object.entries(gd.statGoals)) {
      expect(gd.characterById[cid], cid).toBeTruthy();
      for (const g of goals) expect(g.quote).toBeUndefined();
    }
  });

  it('requires the profile\'s recommended set bonuses by default', () => {
    const profile = gd.profilesByCharacter.renoa[0];
    const cfg = defaultOptimizerConfig(gd, 'renoa', profile);
    expect(cfg.setRequirement.mode).toBe(profile.setOptions.length ? 'options' : 'any');
    if (cfg.setRequirement.mode === 'options') expect(cfg.setRequirement.options).toHaveLength(profile.setOptions.filter((o) => o.sets.length).length);
    expect(defaultOptimizerConfig(gd, 'renoa', null).setRequirement).toEqual({ mode: 'any' });
  });
});