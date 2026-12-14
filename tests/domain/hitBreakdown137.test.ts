import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { conditionalFromSets, damageParts, makeEvaluator, maxHit, type ObjectiveConfig } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { SOURCE_STATS, statSources } from '@/domain/calc/statSources';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { SLOT_IDS, type Fragment } from '@/domain/types';
import { statChange, goalChange } from '@/ui/components/BuildDetails';
import { recommendationConfig } from '@/domain/calc/accountRanks';
import { sameConfig, searchRunKey } from '@/ui/searchInputs';
import { defaultSettings } from '@/persistence/schema';

// 5.0.137 Phase C1: read-only math behind the Details. Nothing here may change a score.
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const inventory = generateFragments(gd, { count: 360, seed: 1371, levels: 'max' });

/** A tiny seeded generator, so the 50 builds are the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function randomBuild(rand: () => number): Fragment[] {
  return SLOT_IDS.map((slot) => {
    const pool = inventory.filter((f) => f.slot === slot);
    return pool[Math.floor(rand() * pool.length)];
  });
}

const CHARS: [string, (o: ObjectiveConfig) => ObjectiveConfig][] = [
  ['renoa', (o) => o],
  ['haru', (o) => ({ ...o, damageMix: { extraAttack: 0.3, dot: 0.3, agony: 0.1 } })],
  ['renoa', (o) => ({ ...o, kind: 'damage' as const })],
];

describe('damageParts and referenceHit (5.0.137)', () => {
  for (const [characterId, tweak] of CHARS) {
    it(`${characterId}: on 50 random builds the parts add up to the expected damage and the max hit is the Damage goal's score`, () => {
      const p = prepareCharacter(gd, characterId, defaultCharacterState(gd, characterId), settings, []);
      const base = defaultOptimizerConfig(gd, characterId, gd.profilesByCharacter[characterId][0]).objective;
      const cfg = tweak({ ...base, kind: base.kind === 'damage' ? 'damage' : 'weighted', basis: 'kit' });
      const rand = rng(137 + characterId.length);
      for (let i = 0; i < 50; i++) {
        const frags = randomBuild(rand);
        const st = computeBuildStats(gd, p, frags);
        const cond = conditionalFromSets(st.sets.active, cfg);
        const ev = makeEvaluator(gd.formulas, p, cfg);
        const expected = ev.components(st.finals, cond).damage;
        const parts = damageParts(gd.formulas, p, cfg, st.finals, cond);
        const sum = parts.reduce((s, x) => s + x.value, 0);
        expect(Math.abs(sum - expected)).toBeLessThanOrEqual(Math.abs(expected) * 1e-12 + 1e-12);
        expect(parts.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 12);
        expect(parts.reduce((s, x) => s + x.mix, 0)).toBeCloseTo(1, 12);
        for (const x of parts) expect(x.value).toBeGreaterThanOrEqual(0);
        // The max hit is scored as the Damage goal does (combat-only bonuses fully on), whatever goal the build is searched with:
        // its crit hit is that goal's score. normal <= average <= crit; the crit chance is a real chance.
        const hit = maxHit(gd.formulas, p, cfg, st.finals, st.sets.active);
        const dmgCfg: ObjectiveConfig = { ...cfg, kind: 'damage' };
        expect(hit.crit).toBe(makeEvaluator(gd.formulas, p, dmgCfg).score(st.finals, conditionalFromSets(st.sets.active, dmgCfg)));
        expect(hit.normal).toBeLessThanOrEqual(hit.average + 1e-9);
        expect(hit.average).toBeLessThanOrEqual(hit.crit + 1e-9);
        expect(hit.critChance).toBeGreaterThanOrEqual(0);
        expect(hit.critChance).toBeLessThanOrEqual(1);
      }
    });
  }

  it('a mix with Extra Attacks, DoT and Agony shows one part each', () => {
    const p = prepareCharacter(gd, 'haru', defaultCharacterState(gd, 'haru'), settings, []);
    const base = defaultOptimizerConfig(gd, 'haru', gd.profilesByCharacter.haru[0]).objective;
    const cfg: ObjectiveConfig = { ...base, kind: 'weighted', basis: 'kit', damageMix: { extraAttack: 0.3, dot: 0.3, agony: 0.1 } };
    const st = computeBuildStats(gd, p, randomBuild(rng(5)));
    const parts = damageParts(gd.formulas, p, cfg, st.finals, conditionalFromSets(st.sets.active, cfg));
    expect(parts.map((x) => x.id)).toEqual(['direct', 'extra', 'dot', 'agony']);
    expect(parts[0].mix).toBeCloseTo(0.4, 12);
  });
});

describe('statSources (5.0.137)', () => {
  it('every stat ends in the In combat value the Stats table shows, and combat-only bonuses are listed apart from it', () => {
    for (const cid of ['renoa', 'haru', 'mika']) {
      const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
      const attr = gd.characterById[cid].attribute;
      const rand = rng(99 + cid.length);
      for (let i = 0; i < 10; i++) {
        const st = computeBuildStats(gd, p, randomBuild(rand));
        for (const stat of SOURCE_STATS(attr)) {
          const s = statSources(gd, st, p, attr, stat);
          expect(s.total).toBe(st.finals[stat]);
          expect(s.total).toBe(st.breakdown[stat].find((l) => l.kind === 'total')!.value);
          expect(s.lines.length).toBeGreaterThan(0);
          for (const l of s.lines) expect(l.value === 0 && s.lines[0] !== l).toBe(false);
          const counted = s.combat.filter((c) => c.counted).reduce((t, c) => t + c.value, 0);
          const raw = s.total + counted;
          expect(s.withCombat).toBeCloseTo(stat === 'critRate' ? Math.min(100, raw) : raw, 9);
        }
      }
    }
  });

  it('a set or partner condition on Crit Chance shows up as a combat-only line', () => {
    const p = prepareCharacter(gd, 'renoa', defaultCharacterState(gd, 'renoa'), settings, []);
    const withPartner = { ...p, combatBonuses: [{ key: 'x', partnerName: 'Test partner', stat: 'critRate' as const, value: 12, defaultUptime: 1, known: true, condition: 'when testing' }] };
    const st = computeBuildStats(gd, withPartner, randomBuild(rng(3)));
    const s = statSources(gd, st, withPartner, gd.characterById.renoa.attribute, 'critRate');
    const line = s.combat.find((c) => c.label.includes('Test partner'));
    expect(line).toMatchObject({ value: 12, unit: 'pct', note: 'when testing', counted: true });
    expect(s.withCombat).toBeCloseTo(Math.min(100, s.total + s.combat.filter((c) => c.counted).reduce((t, c) => t + c.value, 0)), 9);
  });
});

describe('change text (5.0.137)', () => {
  it('numbers carry a sign and an arrow; a change that rounds to nothing is empty', () => {
    expect(statChange('atk', 1000, 1044)).toEqual({ text: '+44 ▲', dir: 'up' });
    expect(statChange('atk', 1000, 830)).toEqual({ text: '−170 ▼', dir: 'down' });
    expect(statChange('critRate', 40, 59.7)).toEqual({ text: '+19.7% ▲', dir: 'up' });
    expect(statChange('critDmg', 150, 149.5)).toEqual({ text: '−0.5% ▼', dir: 'down' });
    expect(statChange('atk', 1000, 1000.3)).toEqual({ text: '', dir: 'same' });
    expect(statChange('critRate', 40, 40.04)).toEqual({ text: '', dir: 'same' });
    expect(goalChange(100, 112.34, '')).toEqual({ text: '+12.3% ▲', dir: 'up' });
    expect(goalChange(100, 90, '')).toEqual({ text: '−10.0% ▼', dir: 'down' });
    expect(goalChange(50, 50, '')).toEqual({ text: '', dir: 'same' });
  });
});

describe('the search score is unchanged (5.0.137)', () => {
  // Values computed with kitDamage as it was at base commit 7af09e3 (kitDamage was not edited in 5.0.137), for fixed sample builds:
  // pool[(k * 7 + 3) % pool.length] per slot from generateFragments(seed 1371, 360, max).
  const PINNED: [string, number, 'weighted' | 'damage', number][] = [
    ['renoa', 0, 'weighted', 320.4337411386144],
    ['renoa', 0, 'damage', 398.1740457599999],
    ['renoa', 1, 'weighted', 288.7487230002744],
    ['renoa', 2, 'damage', 463.91201099999995],
    ['haru', 0, 'weighted', 292.38443947584],
    ['haru', 1, 'damage', 353.70778679999995],
    ['haru', 2, 'weighted', 352.759150359],
  ];
  it('pinned scores of fixed builds are the same numbers', () => {
    for (const [cid, k, kind, want] of PINNED) {
      const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
      const base = defaultOptimizerConfig(gd, cid, gd.profilesByCharacter[cid][0]).objective;
      const cfg: ObjectiveConfig = { ...base, kind, basis: 'kit' };
      const frags = SLOT_IDS.map((s) => {
        const pool = inventory.filter((f) => f.slot === s);
        return pool[(k * 7 + 3) % pool.length];
      });
      const st = computeBuildStats(gd, p, frags);
      expect(makeEvaluator(gd.formulas, p, cfg).score(st.finals, conditionalFromSets(st.sets.active, cfg))).toBeCloseTo(want, 9);
    }
  });

  it('the additive lines of Crit Chance and Crit DMG add up to the In combat value', () => {
    for (const cid of ['renoa', 'haru']) {
      const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
      const attr = gd.characterById[cid].attribute;
      const rand = rng(7);
      for (let i = 0; i < 10; i++) {
        const st = computeBuildStats(gd, p, randomBuild(rand));
        for (const stat of ['critRate', 'critDmg'] as const) {
          const s = statSources(gd, st, p, attr, stat);
          expect(s.lines[0].unit).toBe('pct'); // "Base 5.00%", not "5.00"
          expect(s.lines.reduce((t, l) => t + l.value, 0)).toBeCloseTo(s.total, 9);
        }
      }
    }
  });
});

describe('max hit with Sanguine Thorn and a partner bonus (5.0.137)', () => {
  it('counts every combat-only bonus fully on: crit hit equals the Damage goal score, and is above the same build at average uptimes', () => {
    const p0 = prepareCharacter(gd, 'renoa', defaultCharacterState(gd, 'renoa'), settings, []);
    const p = { ...p0, combatBonuses: [{ key: 'partner-x', partnerName: 'Test partner', stat: 'critDmg' as const, value: 30, defaultUptime: 0.4, known: true, condition: 'when testing' }] };
    const st = computeBuildStats(gd, p, randomBuild(rng(11)));
    const active = [{ setId: 'sanguine-thorn', multiplicity: 1, effects: gd.setById['sanguine-thorn'].effects }] as never;
    const base = defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa[0]).objective;
    const cfg: ObjectiveConfig = { ...base, kind: 'weighted', basis: 'kit' };
    const dmg: ObjectiveConfig = { ...cfg, kind: 'damage' };
    const hit = maxHit(gd.formulas, p, cfg, st.finals, active);
    expect(hit.crit).toBe(makeEvaluator(gd.formulas, p, dmg).score(st.finals, conditionalFromSets(active, dmg)));
    // At the goal's own uptimes the same build reads lower: the hit shown is the hypothetical max.
    const avgUptimes = makeEvaluator(gd.formulas, p, cfg).components(st.finals, conditionalFromSets(active, cfg)).peak;
    expect(hit.crit).toBeGreaterThan(avgUptimes);
  });
});

describe('result count does not make a run out of date (5.0.137)', () => {
  const cfg = defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa[0]);
  it('the run key ignores topN and the preset stamp, and still sees a real change', () => {
    const k = searchRunKey(cfg, 'current', 'in');
    expect(searchRunKey({ ...cfg, topN: 200, presetVersion: 1 }, 'current', 'in')).toBe(k);
    expect(searchRunKey({ ...cfg, timeLimitSec: cfg.timeLimitSec + 1 }, 'current', 'in')).not.toBe(k);
  });
  it('sameConfig ignores topN and presetVersion only', () => {
    expect(sameConfig({ ...cfg, topN: 10, presetVersion: 2 }, { ...cfg, topN: 50, presetVersion: 3 })).toBe(true);
    expect(sameConfig(cfg, { ...cfg, useDominance: !cfg.useDominance })).toBe(false);
    expect(sameConfig(undefined, cfg)).toBe(false);
  });
});

describe('a character 10 follows the new default only with the account default 50 (5.0.137)', () => {
  const profile = gd.profilesByCharacter.renoa[0];
  const saved = { ...defaultOptimizerConfig(gd, 'renoa', profile), presetVersion: 2, topN: 10 };
  it('account default 20 and a character saved at 10 stays 10', () => {
    const cfg = recommendationConfig(gd, 'renoa', profile, { ...defaultSettings(), defaultTopN: 20 }, saved, false, [profile]);
    expect(cfg.topN).toBe(10);
  });
  it('account default 50 and a character saved at 10 becomes 50', () => {
    expect(recommendationConfig(gd, 'renoa', profile, defaultSettings(), saved, false, [profile]).topN).toBe(50);
  });
});
