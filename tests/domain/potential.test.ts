import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { accountStatModels } from '@/domain/calc/accountRanks';
import type { StatValueModel } from '@/domain/calc/buildRank';
import { perfectRolls, piecePotential, potentialAcross, potentialScorer } from '@/domain/calc/potential';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment, SlotId, StatId } from '@/domain/types';

const gd = bundledGameData();
const max = (s: StatId) => gd.substatRolls[s]!.legendary!.max;
const model = (perUnit: Partial<Record<StatId, number>>): StatValueModel => ({ perUnit, mains: {} as StatValueModel['mains'], ranked: [], standard: [] });
/** A crit attacker: per maximum roll, Crit Rate is worth the most, then Crit DMG, then ATK%. */
const crit = model({ critRate: 1, critDmg: 0.45, atkPct: 0.5 });
const tank = model({ defPct: 1, hpPct: 0.8, defFlat: 0.02 });

type Piece = Pick<Fragment, 'slot' | 'rarity' | 'level' | 'mainStat' | 'substats'>;
function piece(slot: SlotId, main: StatId, subs: [StatId, number][], level = 5, rarity: Fragment['rarity'] = 'legendary'): Piece {
  return { slot, rarity, level, mainStat: { stat: main, value: 1 }, substats: subs.map(([stat, value]) => ({ stat, value })) };
}

describe('piece potential', () => {
  it('puts every upgrade of a perfect piece on its best sub-stat', () => {
    expect(perfectRolls(gd)).toEqual([5, 1, 1, 1]);
  });

  it('scores a perfect piece 100 and a maxed piece the same now, on average and at best', () => {
    const perfect = piece('shock', 'atkFlat', [['critRate', 5 * max('critRate')], ['critDmg', max('critDmg')], ['atkPct', max('atkPct')], ['hpFlat', 30]]);
    expect(piecePotential(gd, crit, perfect)).toMatchObject({ now: 100, average: 100, best: 100, main: 1, upgradesLeft: 0 });
    const ok = piece('shock', 'atkFlat', [['critRate', 3 * 1.6], ['critDmg', 2.4], ['defPct', 1], ['hpFlat', 30]]);
    const p = piecePotential(gd, crit, ok);
    expect(p.now).toBeGreaterThan(0);
    expect(p.now).toBeLessThan(100);
    expect(p.average).toBe(p.now);
    expect(p.best).toBe(p.now);
  });

  it('gives an unupgraded piece now <= average <= best, with best reaching 100 when every roll can go right', () => {
    const fresh = piece('shock', 'atkFlat', [['critRate', 1.6], ['critDmg', 3.2], ['defPct', 1]], 0);
    const p = piecePotential(gd, crit, fresh);
    expect(p.upgradesLeft).toBe(5);
    expect(p.now).toBeLessThan(p.average);
    expect(p.average).toBeLessThan(p.best);
    expect(p.best).toBeLessThanOrEqual(100);
    const lucky = piece('shock', 'atkFlat', [['critRate', max('critRate')], ['critDmg', max('critDmg')], ['atkPct', max('atkPct')]], 0);
    expect(piecePotential(gd, crit, lucky).best).toBe(100);
  });

  it('weighs main stats of slots IV-VI against the best main stat for the character', () => {
    const subs: [StatId, number][] = [['critDmg', 8], ['atkPct', 3], ['atkFlat', 20], ['hpFlat', 30]];
    expect(piecePotential(gd, crit, piece('ideal', 'critRate', subs)).main).toBe(1);
    const cd = piecePotential(gd, crit, piece('ideal', 'critDmg', [['critRate', 6], ['atkPct', 3], ['atkFlat', 20], ['hpFlat', 30]]));
    expect(cd.main).toBeCloseTo((0.45 * 40.8) / (1 * 27), 5);
    // A main stat the character gets nothing from makes the piece useless to them.
    expect(piecePotential(gd, crit, piece('ideal', 'hpPct', subs))).toMatchObject({ now: 0, average: 0, best: 0, main: 0 });
    // Fixed main stats (I-III) never count against a piece.
    expect(piecePotential(gd, tank, piece('shock', 'atkFlat', [['defPct', 3]])).main).toBe(1);
  });

  it('scores sub-stats a character does not use as 0', () => {
    expect(piecePotential(gd, crit, piece('shock', 'atkFlat', [['defPct', 3], ['hpPct', 3], ['egoRecovery', 10], ['defFlat', 20]])).now).toBe(0);
  });

  it('reports the character a piece suits best, and the highest numbers among them', () => {
    const scorers = new Map([
      ['attacker', potentialScorer(gd, crit)],
      ['tank', potentialScorer(gd, tank)],
    ]);
    const defensive = piece('suppression', 'defFlat', [['defPct', 3], ['hpPct', 3], ['critRate', 1.4]], 2);
    const s = potentialAcross(scorers, defensive);
    expect(s.characterId).toBe('tank');
    expect(s.average).toBe(scorers.get('tank')!(defensive).average);
    expect(s.best).toBeGreaterThanOrEqual(scorers.get('attacker')!(defensive).best);
    expect(potentialAcross(new Map(), defensive)).toEqual({ now: 0, average: 0, best: 0, characterId: null });
  });

  it('stays within 0-100 and in order for real character settings and generated pieces', () => {
    const models = accountStatModels(gd, emptyAccount());
    expect(models.size).toBe(gd.characters.length);
    const scorers = [...models.values()].slice(0, 8).map((m) => potentialScorer(gd, m));
    for (const f of generateFragments(gd, { count: 300, seed: 7 })) {
      for (const score of scorers) {
        const p = score(f);
        expect(p.now).toBeGreaterThanOrEqual(0);
        expect(p.best).toBeLessThanOrEqual(100);
        expect(p.now).toBeLessThanOrEqual(p.average);
        expect(p.average).toBeLessThanOrEqual(p.best);
        if (p.upgradesLeft === 0) expect(p.best).toBe(p.now);
      }
    }
  });
});
