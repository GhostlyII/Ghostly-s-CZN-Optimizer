import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { checkConstraints, type StatConstraint } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter, screenFinalsFromVec, ZERO_PARTNER } from '@/domain/calc/stats';
import { withPotential7 } from '@/domain/calc/kit';
import { emptyVec, I } from '@/domain/calc/vectors';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, enabledConstraints, withStatGoals } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { generateFragments } from '@/domain/inventory/sample';
import { buildRank, statValueModel } from '@/domain/calc/buildRank';
import { compareBuilds } from '@/domain/loadouts/compare';
import type { CharacterState, FinalStatId } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const state = (): CharacterState => ({
  ...defaultCharacterState(gd, 'hugo'),
  baseStats: { atk: 690, def: 200, hp: 600 },
  potentialLevels: Object.fromEntries(gd.characterById.hugo.potentials.map(p => [p.rank, 0])),
  partner: { ...ZERO_PARTNER, atkPct: 20 },
});
const goal: StatConstraint = { stat: 'atk', min: 700, basis: 'screen' };

describe('game-screen stat goals', () => {
  it('does not let a partner combat buff satisfy a Potential-related screen goal', () => {
    const st = state(); st.potentialLevels['7'] = 1;
    const p = prepareCharacter(gd, 'hugo', st, settings);
    const stats = computeBuildStats(gd, p, []);
    expect(stats.screenFinals.atk).toBe(690);
    expect(stats.finals.atk).toBe(828);
    expect(checkConstraints(stats.finals, [goal], stats.screenFinals)).toMatchObject({ ok: false, details: [{ value: 690, basis: 'screen' }] });
    expect(checkConstraints(stats.finals, [{ ...goal, basis: 'combat' }], stats.screenFinals).ok).toBe(true);
    expect(checkConstraints(stats.finals, [{ stat: 'atk', min: 700 }]).ok).toBe(true);
    expect(withPotential7(p, stats.finals, p.potential7!).finals.extraDmg).toBe(stats.finals.extraDmg);
    expect(() => checkConstraints(stats.finals, [goal])).toThrow('require screen values');
  });

  it('uses displayed rounding and excludes manual/partner combat bonuses for every screen field', () => {
    const st = state(); st.partner.critRate = 10; st.partner.critDmg = 20;
    st.extra = { ...st.extra, atkFlat: 100, critRate: 30, egoRecovery: 20, extraDmg: 10, dotDmg: 10, elementDmg: 40 };
    const p = prepareCharacter(gd, 'hugo', st, settings);
    const v = emptyVec(); v[I.atkFlat] = 9.51; v[I.critRate] = 1.56; v[I.egoRecovery] = 39.6;
    const f = screenFinalsFromVec(p, v);
    expect(f).toMatchObject({ atk: 700, critRate: 4.6, critDmg: 125, egoRecovery: 40, extraDmg: 0, dotDmg: 0, orderDmg: 0 });
    const frags = generateFragments(gd, { count: 18, seed: 952, levels: 'max' });
    const stats = computeBuildStats(gd, p, frags);
    expect(stats.screenFinals.atk).toBe(stats.screen.atk.total);
    expect(stats.screenFinals.def).toBe(stats.screen.def.total);
    expect(stats.screenFinals.hp).toBe(stats.screen.hp.total);
    expect(stats.screenFinals.critRate).toBe(stats.screen.critRate);
  });

  it('migrates recognized saved guide goals while preserving user targets and explicit basis choices', () => {
    const cfg = defaultOptimizerConfig(gd, 'hugo', gd.profilesByCharacter.hugo[0]);
    expect(enabledConstraints(cfg)[0].basis).toBe('screen');
    const legacy = { ...cfg, constraints: cfg.constraints.map(({ basis: _basis, ...c }) => c) };
    expect(withStatGoals(gd, 'hugo', legacy).constraints[0].basis).toBe('screen');
    const custom = { ...cfg, constraints: [{ stat: 'atk' as const, min: 700, enabled: false, note: 'My combat target' }] };
    expect(withStatGoals(gd, 'hugo', custom).constraints).toEqual(custom.constraints);
    const explicit = { ...cfg, constraints: cfg.constraints.map(c => ({ ...c, basis: 'combat' as const })) };
    // 5.0.141 (changed pin): a guide goal is always checked Before combat, so a saved 'combat' basis on it is migrated back to 'screen'
    // (the player's own goals follow the Stats view instead; see statView141.test.ts).
    expect(withStatGoals(gd, 'hugo', explicit).constraints[0].basis).toBe('screen');
    const edited = { ...legacy, constraints: legacy.constraints.map(c => ({ ...c, min: 750 })) };
    expect(withStatGoals(gd, 'hugo', edited).constraints[0].basis).toBeUndefined();
  });

  for (const soft of [false, true])
    it(`matches exhaustive search for mixed screen/combat min/max targets, including rounded boundaries (soft=${soft})`, () => {
      const st = state(); st.extra.egoRecovery = 25;
      const inv = gd.slots.flatMap((slot, i) => generateFragments(gd, { count: 3, seed: 959 + i, slots: [slot.id], sets: ['black-wing', 'executioners-tool', 'healers-journey'], levels: 'max' }));
      const p = prepareCharacter(gd, 'hugo', st, settings);
      const reference = computeBuildStats(gd, p, gd.slots.map(s => inv.find(f => f.slot === s.id)!));
      for (const stat of ['atk', 'def', 'hp', 'critRate', 'critDmg', 'egoRecovery', 'extraDmg', 'dotDmg'] as FinalStatId[]) {
        const cfg = defaultOptimizerConfig(gd, 'hugo', gd.profilesByCharacter.hugo[0]);
        cfg.setRequirement = { mode: 'any' }; cfg.topN = 5;
        const target = reference.screenFinals[stat] + (soft ? 1000 : 0);
        cfg.constraints = [
          // 5.0.141 (changed setup, same coverage): the Before combat goal is a guide goal (always screen) and the In combat one the player's own goal
          // (the stat view decides; In combat here), so the mix of both layers is still searched and compared with brute force.
          { stat, basis: 'screen', min: target, max: soft ? target + 1 : target, enabled: true, note: 'Potential 7 stat goal (for A).' },
          { stat: 'atk', min: 700, enabled: true },
        ];
        const req = { ...buildSearchRequest(gd, 'hugo', st, settings, cfg, buildCandidatePool(inv, 'hugo', cfg.pool), 'screen'), softConstraints: soft };
        const report = runSearch(req); const brute = bruteForceTopN(gd, req, inv);
        expect(report.proven, stat).toBe(true);
        expect(brute.length, stat).toBeGreaterThan(0);
        expect(report.results.length, stat).toBe(brute.length);
        report.results.forEach((r, i) => {
          expect(r.score, stat).toBeCloseTo(brute[i].score, 6);
          expect(r.constraints.details[0].basis).toBe('screen');
          expect(r.constraints.ok, stat).toBe(!soft);
        });
      }
    });

  it('keeps a rounded screen threshold feasible when all raw completions are below it', () => {
    const st = state(); st.baseStats!.atk = 677.51;
    // One +0 Legendary Shock fragment adds exactly 12 ATK: raw 689.51, displayed 690.
    const inv = generateFragments(gd, { count: 1, seed: 99, slots: ['shock'], levels: 'max' });
    inv[0].mainStat = { stat: 'atkFlat', value: 12 }; inv[0].substats = []; inv[0].setId = 'black-wing'; inv[0].level = 0;
    const cfg = defaultOptimizerConfig(gd, 'hugo', null); cfg.setRequirement = { mode: 'any' };
    // 5.0.141 (changed setup, same check): the player's own goal now reads the stat view, so the Before combat view is passed.
    cfg.constraints = [{ stat: 'atk', min: 690, max: 690, enabled: true }];
    const req = buildSearchRequest(gd, 'hugo', st, settings, cfg, buildCandidatePool(inv, 'hugo', cfg.pool), 'round', { layer: 'screen' });
    const report = runSearch(req);
    expect(report.results.length).toBe(1);
    expect(report.results[0].constraints).toMatchObject({ ok: true, details: [{ value: 690 }] });
  });

  it('uses screen goals in build grades and comparison badges', () => {
    const p = prepareCharacter(gd, 'hugo', state(), settings);
    const profile = gd.profilesByCharacter.hugo[0];
    const cfg = defaultOptimizerConfig(gd, 'hugo', profile);
    const model = statValueModel(gd, p, cfg.objective, profile);
    const stats = computeBuildStats(gd, p, model.standard);
    const target = Math.floor((stats.screenFinals.atk + stats.finals.atk) / 2);
    const constraints: StatConstraint[] = [{ stat: 'atk', min: target, basis: 'screen' }];
    const rank = buildRank(gd, p, cfg.objective, profile, constraints, model.standard, model);
    expect(rank.targetsMet).toBe(false); expect(rank.cappedBy).toBe('required');
    expect(rank.label).toBe('B+');
    const slots = Object.fromEntries(model.standard.map(f => [f.slot, f]));
    const comparison = compareBuilds(gd, p, cfg.objective, 'hugo', slots, slots, constraints);
    expect(comparison.stats.find(s => s.stat === 'atk')).toMatchObject({ targetCurrent: false, targetProposed: false });
  });
});
