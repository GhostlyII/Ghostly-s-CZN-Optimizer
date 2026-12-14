import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { effectValue } from '@/domain/calc/kit';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { uptimeKey } from '@/domain/calc/sets';

const gd = bundledGameData();

describe("Rossweisse's patch (2026-10-21)", () => {
  it('reads her Potential 7 from the game: +5% Justice DMG at 600 ATK, +2% per 20 ATK more, full +15% at 700', () => {
    const effects = gd.gameTables!.potential7.rossweisse.effects;
    const total = (atk: number) => effects.reduce((s, e) => s + effectValue(e, atk), 0);
    expect(effects.every((e) => e.target.kind === 'stat' && e.target.stat === 'justiceDmg')).toBe(true);
    expect(total(599)).toBe(0);
    expect(total(600)).toBe(5);
    expect(total(619)).toBe(5);
    expect(total(620)).toBe(7);
    expect(total(700)).toBe(15);
    expect(total(900)).toBe(15);
  });

  it('adds Sig, her signature partner, with the passive values from the game', () => {
    const sig = gd.partners.find((p) => p.id === 'sig')!;
    expect(sig).toMatchObject({ gameId: 30135, rarity: 5, class: 'striker' });
    expect(sig.statBonuses).toEqual([{ stat: 'atkPct', byLimitBreak: [16, 18, 20, 22, 24] }]);
  });

  it('adds Veiled Radiance and Snowflake of Our First Meeting as 4-piece sets with their art', () => {
    for (const id of ['veiled-radiance', 'snowflake-of-our-first-meeting']) {
      expect(gd.setById[id].pieces).toBe(4);
      expect(gd.assets.sets[id]?.icon).toBeTruthy();
    }
  });

  it('gives Justice-only set effects to Justice characters only', () => {
    const snow = gd.setById['snowflake-of-our-first-meeting'];
    const justiceOnly = snow.effects.map((e, i) => ({ e, i })).filter(({ e }) => e.kind !== 'stat' && e.attribute === 'justice');
    expect(justiceOnly).toHaveLength(2);
    const ross = defaultObjectiveConfig(gd, null, 'justice');
    const olga = defaultObjectiveConfig(gd, null, 'instinct');
    for (const { i } of justiceOnly) {
      expect(ross.uptimes[uptimeKey(snow.id, i)]).toBeGreaterThan(0);
      expect(olga.uptimes[uptimeKey(snow.id, i)]).toBe(0);
    }
    // The part for every ally's Attack cards still counts for both.
    expect(olga.uptimes[uptimeKey(snow.id, 0)]).toBeGreaterThan(0);
  });
});
