import { describe, expect, it } from 'vitest';
import { buildCritValue, critValue, critValueTitle } from '@/domain/calc/critValue';
import { conditionalFromSets, defaultObjectiveConfig } from '@/domain/calc/objectives';
import { meanRoll } from '@/domain/calc/rolls';
import { critChanceCounts, rollChangeLabel, rollWorth, type RollWorth } from '@/domain/calc/scoreExplain';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { I } from '@/domain/calc/vectors';
import { bundledGameData } from '@/domain/gameData';
import { sortFragments } from '@/domain/inventory/filter';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS, type Fragment } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const piece = (main: { stat: string; value: number }, subs: { stat: string; value: number }[]) => ({ mainStat: main, substats: subs }) as never as Pick<Fragment, 'mainStat' | 'substats'>;

describe('Crit Value of a piece (5.0.138)', () => {
  it('is 2 x Crit Chance + Crit DMG of the substats, with the number of average Crit DMG rolls it is worth', () => {
    expect(meanRoll('critDmg')).toBe(3.2);
    expect(meanRoll('critRate')).toBe(1.6);
    const v = critValue(piece({ stat: 'atkPct', value: 30 }, [{ stat: 'critRate', value: 4.8 }, { stat: 'critDmg', value: 6.4 }, { stat: 'hp', value: 100 }]));
    expect(v.cv).toBe(16);
    expect(v.rolls).toBeCloseTo(5, 9);
    expect(v.mainCrit).toBe(false);
  });

  it('leaves the main stat out and says so', () => {
    const v = critValue(piece({ stat: 'critDmg', value: 40 }, [{ stat: 'atkPct', value: 3 }]));
    expect(v.cv).toBe(0);
    expect(v.mainCrit).toBe(true);
    const both = critValue(piece({ stat: 'critRate', value: 20 }, [{ stat: 'critDmg', value: 3.2 }]));
    expect(both.cv).toBe(3.2);
    expect(critValueTitle(both)).toContain('Main stat Crit not included.');
    expect(critValueTitle(critValue(piece({ stat: 'atkPct', value: 30 }, [{ stat: 'critDmg', value: 3.2 }])))).not.toContain('Main stat Crit');
  });

  it('a piece with no crit substat is 0', () => {
    const v = critValue(piece({ stat: 'atkPct', value: 30 }, [{ stat: 'hp', value: 100 }, { stat: 'def', value: 12 }]));
    expect(v).toEqual({ cv: 0, rolls: 0, mainCrit: false });
  });

  it('is rounded to the 0.1 steps the game shows (no floating-point tail)', () => {
    expect(critValue(piece({ stat: 'atk', value: 1 }, [{ stat: 'critRate', value: 1.7 }, { stat: 'critDmg', value: 3.4 }])).cv).toBe(6.8);
    expect(buildCritValue([piece({ stat: 'atk', value: 1 }, [{ stat: 'critRate', value: 1.1 }]), piece({ stat: 'atk', value: 1 }, [{ stat: 'critDmg', value: 2.2 }])])).toBe(4.4);
  });

  it('sorts the inventory by Crit Value, highest first when descending, and never mixes in the main stat', () => {
    const list = generateFragments(gd, { count: 60, seed: 138, levels: 'max' });
    const sorted = sortFragments(gd, list, 'cv', 'desc');
    const cvs = sorted.map((f) => critValue(f).cv);
    expect(cvs).toEqual([...cvs].sort((a, b) => b - a));
    expect(new Set(cvs).size).toBeGreaterThan(3);
    expect(cvs[0]).toBeGreaterThan(cvs[cvs.length - 1]);
    const asc = sortFragments(gd, list, 'cv', 'asc').map((f) => critValue(f).cv);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
  });
});

describe('roll table labels and crit balance (5.0.138)', () => {
  const setup = (cid: string, profileId?: string) => {
    const profile = profileId ? gd.profileById[profileId] : gd.profilesByCharacter[cid][0];
    const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
    const cfg = defaultObjectiveConfig(gd, profile, gd.characterById[cid].attribute);
    const sample = generateFragments(gd, { count: 120, seed: 138, levels: 'max' });
    const frags = SLOT_IDS.map((s) => sample.find((f) => f.slot === s && f.rarity === 'legendary')).filter((f): f is Fragment => !!f);
    const st = computeBuildStats(gd, p, frags);
    return { p, cfg, st, cond: conditionalFromSets(st.sets.active, cfg) };
  };
  const row = (stat: 'critRate' | 'critDmg', delta: number, zeroReason?: RollWorth['zeroReason']): RollWorth => ({ stat, roll: meanRoll(stat), delta, deltaPct: delta * 10, base: 10, zeroReason, why: '' });

  it('the change column names what the change is of', () => {
    const { cfg } = setup('haru');
    expect(rollChangeLabel(cfg)).toBe('Damage change');
    expect(rollChangeLabel({ ...cfg, kind: 'damage' })).toBe('Damage change');
    expect(rollChangeLabel({ ...cfg, kind: 'shield' })).toBe('Shield / Heal change');
    expect(rollChangeLabel({ ...cfg, kind: 'hp' })).toBe('Max HP change');
    expect(rollChangeLabel({ ...cfg, kind: 'weighted', basis: 'guide' })).toBe('Score change');
    expect(rollChangeLabel(setup('cassius').cfg)).toBe('Shield / Heal change'); // a support with a shield / heal kit opens on that goal
  });

  it('crit chance counts by an average only for a kit goal other than Damage', () => {
    const { cfg } = setup('haru');
    expect(critChanceCounts(cfg)).toBe(true);
    expect(critChanceCounts({ ...cfg, kind: 'damage' })).toBe(false);
    expect(critChanceCounts({ ...cfg, kind: 'shield' })).toBe(false);
    expect(critChanceCounts({ ...cfg, kind: 'weighted', basis: 'guide' })).toBe(false);
    expect(critChanceCounts(setup('cassius').cfg)).toBe(false);
  });
});
