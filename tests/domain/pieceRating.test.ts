import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { statValueModel } from '@/domain/calc/buildRank';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { ratePiece, ratingContext, ratingPercent } from '@/domain/calc/pieceRating';
import type { Fragment } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
/** `guideGoal`: the weighted goal on the build's own stat order (a support's old default; supports with a shield / heal kit now open on that goal, whose Ego Recovery value is 0). */
const ctxFor = (cid: string, profileId?: string, guideGoal = false) => {
  const prof = profileId ? gd.profileById[profileId] : gd.profilesByCharacter[cid][0];
  const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
  const objective = defaultObjectiveConfig(gd, prof, gd.characterById[cid].attribute);
  return ratingContext(gd, statValueModel(gd, p, guideGoal ? { ...objective, kind: 'weighted', basis: 'guide' } : objective, prof), prof);
};
const T = '2026-10-22T00:00:00.000Z';
const piece = (over: Partial<Fragment>): Fragment => ({
  id: 'x', slot: 'denial', setId: 'tetras-authority', rarity: 'legendary', level: 5, mainStat: { stat: 'hpFlat', value: 36.65 }, substats: [],
  locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'manual', at: T }, createdAt: T, updatedAt: T, ...over,
});

describe('piece rating per character (Fribbels-style, 2026-10-22)', () => {
  // the owner's Heidemarie Denial piece: Ego Recovery and small Crit / DoT rolls.
  const denial = piece({ substats: [{ stat: 'dotDmg', value: 3.2 }, { stat: 'critRate', value: 2.9 }, { stat: 'egoRecovery', value: 18 }, { stat: 'critDmg', value: 3.7 }] });

  it('grades the same piece low for Heidemarie and higher for Ego-hungry supports', () => {
    const heide = ratePiece(gd, ctxFor('heidemarie'), denial);
    const cassius = ratePiece(gd, ctxFor('cassius', undefined, true), denial);
    expect(heide.percent).toBeLessThan(70);
    // the math puts Ego Recovery in the last tier of Cassius's list (it is not modelled), so the gap is smaller than under the guide's order (was +15)
    expect(cassius.percent).toBeGreaterThan(heide.percent + 5);
    // Cassius's DEFAULT goal is Shield / Heal (his kit has it): a piece of Crit, DoT and Ego Recovery adds no shield value at all, so it grades 0
    expect(gd.profilesByCharacter.cassius[0].defaultObjective).toBe('shield');
    expect(ratePiece(gd, ctxFor('cassius'), denial).percent).toBe(0);
  });

  it('ignores the set: a rainbow piece with fitting sub-stats rates the same', () => {
    const good = { slot: 'shock' as const, mainStat: { stat: 'atkFlat' as const, value: 22 }, substats: [{ stat: 'critRate' as const, value: 6.2 }, { stat: 'critDmg' as const, value: 12.4 }, { stat: 'extraDmg' as const, value: 6 }, { stat: 'hpPct' as const, value: 1 }] };
    const ctx = ctxFor('heidemarie');
    expect(ratePiece(gd, ctx, piece({ ...good, setId: 'black-wing' })).score).toBeCloseTo(ratePiece(gd, ctx, piece({ ...good, setId: 'healers-journey' })).score, 9);
    // Big Crit / Crit DMG / Extra DMG rolls: an excellent piece for her.
    expect(ratePiece(gd, ctx, piece(good)).score).toBeGreaterThan(6);
  });

  it('rates the standard pieces SS and a wrong main stat lower', () => {
    const ctx = ctxFor('haru');
    const pcts = ctx.model.standard.map((f) => ratePiece(gd, ctx, f).percent);
    for (const v of pcts) expect(v).toBeGreaterThan(90);
    expect(pcts.reduce((a, b) => a + b, 0) / pcts.length).toBeCloseTo(100, 0);
    const ideal = ctx.model.standard.find((f) => f.slot === 'ideal')!;
    expect(ratePiece(gd, ctx, { ...ideal, mainStat: { stat: 'hpPct', value: 25 } }).main).toBeLessThan(0.3);
    // Only the build's recommended sub-stats count: Cassius's Crit Rate (a main-stat option only) weighs 0.
    const cas = ctxFor('cassius', undefined, true);
    expect(cas.weights.critRate ?? 0).toBe(0);
    expect(cas.weights.egoRecovery).toBeGreaterThan(0.5);
    // on his default Shield / Heal goal Crit Chance and Ego Recovery are worth nothing (Ego Recovery is not modelled)
    const casDefault = ctxFor('cassius');
    expect(casDefault.weights.critRate ?? 0).toBe(0);
    expect(casDefault.weights.egoRecovery ?? 0).toBe(0);
    expect([4, 5, 6, 7].map((s) => Math.round(ratingPercent(s)))).toEqual([80, 90, 100, 113]);
  });
});
