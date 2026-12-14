import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultObjectiveConfig, makeEvaluator, NO_CONDITIONAL } from '@/domain/calc/objectives';
import { defaultCharacterState, finalStatsFromVec, prepareCharacter } from '@/domain/calc/stats';
import { DIMS, I } from '@/domain/calc/vectors';
import { seededRandom } from '@/domain/inventory/sample';
import { affineFinals, buildBoundModel, exactLogDamage, linearizeLogDamage, ZD, Z_CD, Z_CR } from '@/domain/optimizer/linearBound';
import type { SearchRequest } from '@/domain/optimizer/types';

const gd = bundledGameData();

function request(characterId: string, critModel: 'displayedIsTotalMultiplier' | 'bonusAddedToOne', scaling: 'atk' | 'def'): SearchRequest {
  const st = { ...defaultCharacterState(gd, characterId), partner: { name: '', atk: 90, def: 25, hp: 40, atkPct: 6, defPct: 3, hpPct: 0, critRate: 1, critDmg: 4 } };
  const prepared = { ...prepareCharacter(gd, characterId, st), critModel };
  const objective = { ...defaultObjectiveConfig(gd, gd.profilesByCharacter[characterId][0], prepared.attribute), kind: 'damage' as const, scaling, damageMix: { extraAttack: 0.4, dot: 0.3 } };
  return {
    requestId: 't',
    prepared,
    formulas: gd.formulas,
    objective,
    sets: [],
    candidates: [],
    emptySlotsAllowed: [],
    constraints: [],
    softConstraints: false,
    setRequirement: { mode: 'any' },
    topN: 1,
    diversityMinDiff: 0,
    limits: { timeMs: 0, maxNodes: 0 },
    useDominance: false,
    maxCandidatesPerSlot: 0,
  };
}

describe('separable bounds', () => {
  it('character-screen stats are exactly affine in the gear vector', () => {
    const p = prepareCharacter(gd, 'renoa', { ...defaultCharacterState(gd, 'renoa'), partner: { name: '', atk: 80, def: 10, hp: 5, atkPct: 7, defPct: 2, hpPct: 1, critRate: 0, critDmg: 0 } });
    const A = affineFinals(p);
    const rng = seededRandom(9);
    for (let t = 0; t < 50; t++) {
      const x = new Float64Array(DIMS).map(() => rng() * 40);
      const f = finalStatsFromVec(p, x);
      for (const k of Object.keys(A) as (keyof typeof A)[]) {
        let v = A[k].c0;
        for (let d = 0; d < DIMS; d++) v += A[k].c[d] * x[d];
        expect(v).toBeCloseTo(f[k], 6);
      }
    }
  });

  for (const critModel of ['displayedIsTotalMultiplier', 'bonusAddedToOne'] as const) {
    for (const scaling of ['atk', 'def'] as const) {
      it(`tangent bound never under-estimates log damage (${critModel}, ${scaling})`, () => {
        const req = request('renoa', critModel, scaling);
        const ev = makeEvaluator(gd.formulas, req.prepared, req.objective);
        const m = buildBoundModel(req, ev);
        expect(m?.kind).toBe('logDamage');
        if (m?.kind !== 'logDamage') return;
        const rng = seededRandom(critModel.length + scaling.length);
        for (let trial = 0; trial < 300; trial++) {
          const box = { crLo: m.cr0 + rng() * 20, crHi: 0, cdLo: m.cd0 + rng() * 30, cdHi: 0 };
          box.crHi = box.crLo + rng() * 120;
          box.cdHi = box.cdLo + rng() * 150;
          const sample = () => {
            const z = new Float64Array(ZD);
            for (let d = 0; d < DIMS; d++) z[d] = rng() * 30;
            // place crit inside the box
            const cr = box.crLo + rng() * (box.crHi - box.crLo);
            const cd = box.cdLo + rng() * (box.cdHi - box.cdLo);
            z[I.critRate] = cr - m.cr0;
            z[Z_CR] = 0;
            z[I.critDmg] = cd - m.cd0;
            z[Z_CD] = 0;
            return z;
          };
          const z0 = sample();
          const g = new Float64Array(ZD);
          const v0 = linearizeLogDamage(m, z0, box, g);
          for (const gi of g) expect(gi).toBeGreaterThanOrEqual(0);
          for (let q = 0; q < 5; q++) {
            const z = sample();
            let t = v0;
            for (let d = 0; d < ZD; d++) t += g[d] * (z[d] - z0[d]);
            expect(t).toBeGreaterThanOrEqual(exactLogDamage(m, z) - 1e-9);
          }
          // It is never below the evaluator's own damage (Potential 7 bonuses count at their largest) and
          // equals it when Potential 7 is off (no sets).
          const x = sample().slice(0, DIMS);
          const f = finalStatsFromVec(req.prepared, x);
          const zz = new Float64Array(ZD);
          zz.set(x);
          expect(exactLogDamage(m, zz)).toBeGreaterThanOrEqual(Math.log(ev.score(f, NO_CONDITIONAL)) - 1e-9);
          const plain = { ...req, prepared: { ...req.prepared, potential7: [] } };
          const mPlain = buildBoundModel(plain, makeEvaluator(gd.formulas, plain.prepared, plain.objective));
          if (mPlain?.kind !== 'logDamage') throw new Error('expected a log-damage model');
          expect(exactLogDamage(mPlain, zz)).toBeCloseTo(Math.log(makeEvaluator(gd.formulas, plain.prepared, plain.objective).score(f, NO_CONDITIONAL)), 9);
        }
      });
    }
  }

  it('linear objectives use an exact affine model', () => {
    const req = request('mika', 'displayedIsTotalMultiplier', 'atk');
    req.objective = { ...req.objective, kind: 'weighted', weights: { def: 1, hp: 0.5, egoRecovery: 0.8 } };
    const ev = makeEvaluator(gd.formulas, req.prepared, req.objective);
    const m = buildBoundModel(req, ev);
    expect(m?.kind).toBe('linear');
  });
});
