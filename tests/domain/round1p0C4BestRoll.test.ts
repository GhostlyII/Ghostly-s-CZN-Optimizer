import { describe, expect, it } from 'vitest';
import { conditionalFromSets, defaultObjectiveConfig, type ObjectiveConfig } from '@/domain/calc/objectives';
import { bestNextRoll, rollWorth, subStatPriority, type RollWorth } from '@/domain/calc/scoreExplain';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { I } from '@/domain/calc/vectors';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS, type Fragment, type StatId } from '@/domain/types';

const row = (stat: StatId, pct: number, zeroReason?: RollWorth['zeroReason'], base = 10): RollWorth => ({ stat, roll: 1, delta: pct / 10, deltaPct: pct, base, zeroReason, why: '' });
const kit = { kind: 'weighted', basis: 'kit', weights: { critRate: 1, critDmg: 1 } } as unknown as ObjectiveConfig;
const shield = { kind: 'shield', weights: {} } as unknown as ObjectiveConfig;
const hp = { kind: 'hp', weights: {} } as unknown as ObjectiveConfig;
const guide = { kind: 'weighted', weights: { atk: 1 } } as unknown as ObjectiveConfig;

describe('bestNextRoll (Best next roll)', () => {
  it('the leader is the top row, even when a crit stat is also listed', () => {
    const b = bestNextRoll([row('dotDmg', 1.72), row('critRate', 1.24), row('critDmg', 0.98)], kit)!;
    expect(b.stats).toEqual([{ stat: 'dotDmg', deltaPct: 1.72 }]);
    expect(b.word).toBe('damage');
  });

  it('a near-tie shows both, with the same places as the sub-stat priority', () => {
    const rows = [row('dotDmg', 1.72), row('critRate', 1.7), row('critDmg', 0.9)];
    const b = bestNextRoll(rows, kit)!;
    expect(b.stats.map((r) => r.stat)).toEqual(['dotDmg', 'critRate']);
    expect(b.stats.map((r) => r.stat)).toEqual(subStatPriority(rows, kit).ranked.filter((r) => r.place === 1).map((r) => r.stat));
  });

  it('a capped Crit Chance (no gain) never leads', () => {
    const b = bestNextRoll([row('critRate', 0, 'cap'), row('critDmg', 3)], kit)!;
    expect(b.stats.map((r) => r.stat)).toEqual(['critDmg']);
    expect(bestNextRoll([row('critRate', 0, 'cap'), row('critDmg', 0, 'notWeighted')], kit)).toBeNull();
  });

  it('uses the goal own word', () => {
    expect(bestNextRoll([row('hpPct', 2)], shield)!.word).toBe('shield / heal');
    expect(bestNextRoll([row('hpPct', 2)], hp)!.word).toBe('max HP');
    expect(bestNextRoll([row('atkPct', 2)], guide)!.word).toBe('build score');
  });

  it('no baseline or no gain gives null', () => {
    expect(bestNextRoll([], kit)).toBeNull();
    expect(bestNextRoll([row('critDmg', 3, undefined, 0)], kit)).toBeNull();
  });
});

describe('bestNextRoll on real rows (Haru)', () => {
  const gd = bundledGameData();
  const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
  const p = prepareCharacter(gd, 'haru', defaultCharacterState(gd, 'haru'), settings, []);
  const cfg = defaultObjectiveConfig(gd, gd.profilesByCharacter.haru[0], gd.characterById.haru.attribute);
  const sample = generateFragments(gd, { count: 120, seed: 138, levels: 'max' });
  const frags = SLOT_IDS.map((sl) => sample.find((f) => f.slot === sl && f.rarity === 'legendary')).filter((f): f is Fragment => !!f);
  const st = computeBuildStats(gd, p, frags);
  const cond = { ...conditionalFromSets(st.sets.active, cfg), critRate: 0, critFx: [] };
  const rowsAt = (rate: number, dmg: number) => {
    const v = Float64Array.from(st.gearVec);
    v[I.critRate] = rate;
    v[I.critDmg] = dmg;
    return rollWorth(gd, p, cfg, v, cond);
  };
  const pos = (rows: RollWorth[], stat: StatId) => subStatPriority(rows, cfg).ranked.findIndex((r) => r.stat === stat);

  it('low Crit Chance: Crit Chance is ahead of Crit DMG, and leads the advice', () => {
    const rows = rowsAt(5, 300);
    expect(pos(rows, 'critRate')).toBeGreaterThanOrEqual(0);
    expect(pos(rows, 'critRate')).toBeLessThan(pos(rows, 'critDmg'));
    const best = bestNextRoll(rows, cfg)!.stats.map((r) => r.stat);
    expect(best).toContain('critRate');
  });

  it('high Crit Chance: Crit DMG is ahead of Crit Chance, and leads the advice', () => {
    const rows = rowsAt(60, 20);
    expect(pos(rows, 'critDmg')).toBeGreaterThanOrEqual(0);
    expect(pos(rows, 'critDmg')).toBeLessThan(pos(rows, 'critRate'));
    expect(bestNextRoll(rows, cfg)!.stats.map((r) => r.stat)).toContain('critDmg');
  });

  it('Crit Chance at the cap: zero gain, never ranked and never the best next roll', () => {
    const rows = rowsAt(100, 300);
    expect(rows.find((r) => r.stat === 'critRate')!.delta).toBe(0);
    expect(subStatPriority(rows, cfg).ranked.map((r) => r.stat)).not.toContain('critRate');
    expect(bestNextRoll(rows, cfg)!.stats.map((r) => r.stat)).not.toContain('critRate');
  });
});
