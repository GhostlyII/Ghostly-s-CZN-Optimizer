import { describe, expect, it } from 'vitest';
import { statValueModel } from '@/domain/calc/buildRank';
import { conditionalFromSets, defaultObjectiveConfig, emptyConditional, makeEvaluator, ROLL_UNITS, type ObjectiveConfig } from '@/domain/calc/objectives';
import { ratePiece, ratingContext, ratingScoreFor, ratingPercent } from '@/domain/calc/pieceRating';
import { meanRoll } from '@/domain/calc/rolls';
import { explainPiece, rollWorth, scoreBasis } from '@/domain/calc/scoreExplain';
import { computeBuildStats, defaultCharacterState, finalStatsFromVec, prepareCharacter } from '@/domain/calc/stats';
import { emptyVec, I } from '@/domain/calc/vectors';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS, type Fragment } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
/** `profileId` 'guide': the character's build on the weighted goal with its stat order (a support's old default; supports with a shield / heal kit now open on that goal). */
const setup = (cid: string, profileId?: string) => {
  const profile = profileId && profileId !== 'guide' ? gd.profileById[profileId] : gd.profilesByCharacter[cid][0];
  const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
  const base = defaultObjectiveConfig(gd, profile, gd.characterById[cid].attribute);
  const cfg = profileId === 'guide' ? { ...base, kind: 'weighted' as const, basis: 'guide' as const } : base;
  const model = statValueModel(gd, p, cfg, profile);
  return { p, cfg, profile, ctx: ratingContext(gd, model, profile) };
};
const sample = generateFragments(gd, { count: 120, seed: 137, levels: 'max' });
const bestPerSlot = (frags: Fragment[]) => SLOT_IDS.map((s) => frags.find((f) => f.slot === s && f.rarity === 'legendary')).filter((f): f is Fragment => !!f);

describe('explainPiece (5.0.137)', () => {
  // one kit-basis damage dealer, one guide-basis support
  for (const [label, cid, prof] of [['kit', 'haru', undefined], ['guide', 'cassius', 'guide']] as const) {
    it(`total equals ratePiece for every sample piece (${label} basis)`, () => {
      const { ctx } = setup(cid, prof);
      for (const f of sample) {
        const ex = explainPiece(gd, ctx, f);
        const r = ratePiece(gd, ctx, f);
        expect(Math.abs(ex.total - r.score)).toBeLessThan(1e-9);
        expect(ex.label).toBe(r.label);
        expect(ex.percent).toBeCloseTo(r.percent, 9);
        expect(ex.subs).toHaveLength(f.substats.length);
        const sum = ex.subs.reduce((s, x) => s + x.points, 0);
        expect(Math.abs(sum * ex.main.fit - ex.total)).toBeLessThan(1e-9);
      }
    });
  }

  it('the ladder inverse matches the percent ladder', () => {
    for (const s of [1, 2.5, 4, 5, 6, 7.5]) expect(ratingScoreFor(ratingPercent(s))).toBeCloseTo(s, 9);
  });
});

describe('rollWorth (5.0.137)', () => {
  const stats = (cid: string, prof?: string) => {
    const s = setup(cid, prof);
    const frags = bestPerSlot(sample);
    const st = computeBuildStats(gd, s.p, frags);
    return { ...s, st, cond: conditionalFromSets(st.sets.active, s.cfg) };
  };

  it('every delta matches a direct evaluator call, sorted best first', () => {
    for (const [cid, prof] of [['haru', undefined], ['cassius', 'guide']] as const) {
      const { p, cfg, st, cond } = stats(cid, prof);
      const rows = rollWorth(gd, p, cfg, st.gearVec, cond);
      expect(rows.map((r) => r.stat).sort()).toEqual([...gd.substatPool].sort());
      const ev = makeEvaluator(gd.formulas, p, cfg);
      const base = ev.score(finalStatsFromVec(p, st.gearVec), cond);
      for (const r of rows) {
        const v = Float64Array.from(st.gearVec);
        v[I[r.stat]] += meanRoll(r.stat);
        expect(r.roll).toBe(meanRoll(r.stat));
        expect(r.delta).toBeCloseTo(ev.score(finalStatsFromVec(p, v), cond) - base, 9);
        expect(r.delta).toBeGreaterThanOrEqual(-1e-9);
      }
      for (let i = 1; i < rows.length; i++) expect(rows[i - 1].deltaPct).toBeGreaterThanOrEqual(rows[i].deltaPct);
    }
  });

  it('Crit Chance is worth nothing once it is at the cap', () => {
    const { p, cfg, st, cond } = stats('haru');
    const capped = Float64Array.from(st.gearVec);
    capped[I.critRate] += 200;
    const rows = rollWorth(gd, p, cfg, capped, cond);
    expect(rows.find((r) => r.stat === 'critRate')!.delta).toBe(0);
    // and it is worth something when far below the cap
    const low = Float64Array.from(st.gearVec);
    low[I.critRate] = 0;
    const lowRows = rollWorth(gd, p, cfg as ObjectiveConfig, low, { ...cond, critRate: 0, critFx: [] });
    expect(lowRows.find((r) => r.stat === 'critRate')!.delta).toBeGreaterThan(0);
  });
});

describe('review fixes (5.0.137)', () => {
  const gear = (cid: string, prof?: string) => {
    const s = setup(cid, prof);
    const st = computeBuildStats(gd, s.p, bestPerSlot(sample));
    return { ...s, st, cond: conditionalFromSets(st.sets.active, s.cfg) };
  };

  it('the two test profiles are a kit basis and a guide basis', () => {
    expect(scoreBasis(setup('haru').cfg)).toBe('kit');
    expect(scoreBasis(setup('cassius', 'guide').cfg)).toBe('guide');
    const { cfg } = setup('haru');
    expect(scoreBasis({ ...cfg, kind: 'shield' })).toBe('value');
    expect(scoreBasis({ ...cfg, kind: 'hp' })).toBe('value');
  });

  it('a zero Crit Chance row says why: cap, every hit crits (Damage goal), or not counted', () => {
    const { p, cfg, st, cond } = gear('haru');
    const capped = Float64Array.from(st.gearVec);
    capped[I.critRate] += 200;
    expect(rollWorth(gd, p, cfg, capped, cond).find((r) => r.stat === 'critRate')!.zeroReason).toBe('cap');
    expect(rollWorth(gd, p, cfg, st.gearVec, cond).find((r) => r.stat === 'critRate')!.zeroReason).toBeUndefined();
    const dmg = rollWorth(gd, p, { ...cfg, kind: 'damage' }, st.gearVec, cond).find((r) => r.stat === 'critRate')!;
    expect(dmg.delta).toBe(0);
    expect(dmg.zeroReason).toBe('alwaysCrit');
    const shield = rollWorth(gd, p, { ...cfg, kind: 'shield' }, st.gearVec, cond);
    expect(shield.find((r) => r.stat === 'critRate')!.zeroReason).toBe('notWeighted');
  });

  it('partner combat crit counts toward the cap', () => {
    const { p, cfg, st, cond } = gear('haru');
    const base = Float64Array.from(st.gearVec);
    const need = 100 - st.finals.critRate - cond.critRate;
    base[I.critRate] += need - 0.5; // gear and sets alone are 0.5 below the cap, so one roll still adds something
    expect(rollWorth(gd, p, cfg, base, cond).find((r) => r.stat === 'critRate')!.delta).toBeGreaterThan(0);
    // a partner that always adds 20% Crit Chance in combat pushes the same gear over the cap
    const withPartner = { ...p, combatBonuses: [{ key: 'x', partnerName: 'T', stat: 'critRate', value: 20, defaultUptime: 1 } as never] };
    const row = rollWorth(gd, withPartner, { ...cfg, uptimes: { ...cfg.uptimes, x: 1 } }, base, cond).find((r) => r.stat === 'critRate')!;
    expect(row.delta).toBe(0);
    expect(row.zeroReason).toBe('cap');
  });

  it('no score to compare against: every row has base 0', () => {
    const { p, cfg, cond } = gear('cassius', 'guide');
    const rows = rollWorth(gd, p, cfg, emptyVec(), emptyConditional());
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(Math.abs(r.base)).toBeLessThan(1e-9);
  });

  it('main stat text: full fit, partial fit, no fit', () => {
    const { ctx } = setup('haru');
    const ideal = ctx.model.standard.find((f) => f.slot === 'ideal')!;
    expect(explainPiece(gd, ctx, ideal, 'Haru').main.text).toMatch(/fits this slot for Haru/);
    const off = explainPiece(gd, ctx, { ...ideal, mainStat: { stat: 'hpPct', value: 25 } }, 'Haru');
    expect(off.main.fit).toBeLessThan(1);
    expect(off.main.text).toMatch(off.main.fit > 0 ? /counts \d+% of the best main stat for Haru/ : /does not suit Haru/);
  });

  it('ROLL_UNITS stay pinned to the numbers the search score was tuned on', () => {
    expect(ROLL_UNITS).toMatchObject({ atk: 6.5, def: 4, hp: 11, critRate: 1.6, critDmg: 3.2, egoRecovery: 3.5, extraDmg: 3.05, dotDmg: 3.05 });
  });
});
