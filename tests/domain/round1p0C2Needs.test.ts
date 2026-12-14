import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conditionalFromSets, defaultObjectiveConfig } from '@/domain/calc/objectives';
import { gainWord, mainStatAdvice, rollWorth, subStatPriority, type RollWorth } from '@/domain/calc/scoreExplain';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { I } from '@/domain/calc/vectors';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS, type Fragment } from '@/domain/types';

// Round 1.0 lane C2: "What this build needs next" ranking (reporting only) under both crit damage models.
const gd = bundledGameData();
const MODELS = ['displayedIsTotalMultiplier', 'bonusAddedToOne'] as const;

function setup(cid: string, critModel: (typeof MODELS)[number]) {
  const profile = gd.profilesByCharacter[cid][0];
  const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), { critModel, setBonusStacking: 'default' }, []);
  const cfg = defaultObjectiveConfig(gd, profile, gd.characterById[cid].attribute);
  const sample = generateFragments(gd, { count: 120, seed: 138, levels: 'max' });
  const frags = SLOT_IDS.map((s) => sample.find((f) => f.slot === s && f.rarity === 'legendary')).filter((f): f is Fragment => !!f);
  const st = computeBuildStats(gd, p, frags);
  return { p, cfg, st, cond: conditionalFromSets(st.sets.active, cfg) };
}

const row = (stat: RollWorth['stat'], delta: number, base = 10, zeroReason?: RollWorth['zeroReason']): RollWorth => ({ stat, roll: 1, delta, deltaPct: (delta / base) * 100, base, zeroReason, why: '' });

describe('sub-stat priority from the roll-worth rows', () => {
  it.each(MODELS)('ranks the same numbers as the roll table under the %s crit model', (critModel) => {
    const { p, cfg, st, cond } = setup('haru', critModel);
    const worth = rollWorth(gd, p, cfg, st.gearVec, cond);
    const pr = subStatPriority(worth, cfg);
    expect(pr.hasBaseline).toBe(true);
    expect(pr.word).toBe('damage');
    expect(pr.ranked.length).toBeGreaterThan(0);
    // Same numbers as the table, best first, places never skip backwards.
    const shown = worth.filter((r) => r.delta > 1e-9);
    expect(pr.ranked.map((r) => r.stat)).toEqual(shown.map((r) => r.stat));
    pr.ranked.forEach((r, i) => {
      expect(r.deltaPct).toBe(shown[i].deltaPct);
      if (i > 0) expect(r.place).toBeGreaterThanOrEqual(pr.ranked[i - 1].place);
    });
    expect(pr.ranked[0].place).toBe(1);
    // Every stat is in exactly one place: ranked, not counted, capped or always-crit.
    const all = [...pr.ranked.map((r) => r.stat), ...pr.notCounted, ...pr.capped, ...pr.alwaysCrit];
    expect(new Set(all).size).toBe(worth.length);
  });

  it('crit models: Crit Chance and Crit DMG rolls at a low and a normal Crit Chance, under both models (reported, never changed here)', () => {
    const seen: Record<string, { rate: number; dmg: number }> = {};
    for (const critModel of MODELS) {
      for (const rate of [0, 10, 40]) {
        const { p, cfg, st, cond } = setup('haru', critModel);
        const v = Float64Array.from(st.gearVec);
        // Replace the gear's Crit Chance so the build sits at a chosen (low) Crit Chance.
        v[I.critRate] = rate;
        const worth = rollWorth(gd, p, cfg, v, cond);
        const get = (s: string) => worth.find((r) => r.stat === s)!;
        seen[`${critModel}@${rate}`] = { rate: get('critRate').deltaPct, dmg: get('critDmg').deltaPct };
        // Both stats must at least be non-negative worth for this goal; the ranking never errors under either model.
        expect(get('critRate').deltaPct).toBeGreaterThanOrEqual(0);
        expect(get('critDmg').deltaPct).toBeGreaterThanOrEqual(0);
        expect(subStatPriority(worth, cfg).hasBaseline).toBe(true);
      }
    }
    if (process.env.C2_CRIT_REPORT) writeFileSync(process.env.C2_CRIT_REPORT, JSON.stringify(seen, null, 1));
    expect(Object.keys(seen)).toHaveLength(6);
    // Finding for the owner: at a very low Crit Chance a Crit DMG roll is NOT worth more than a Crit Chance roll under either model (plausible).
    for (const m of MODELS) expect(seen[`${m}@0`].rate).toBeGreaterThan(seen[`${m}@0`].dmg);
  });

  it('near-ties (within 2% of the first stat of the group) share a place', () => {
    const cfg = { kind: 'weighted', basis: 'kit' } as never;
    const pr = subStatPriority([row('atkPct', 5.0), row('critDmg', 4.95), row('hpPct', 4.0), row('critRate', 3.0)], cfg);
    expect(pr.ranked.map((r) => [r.stat, r.place])).toEqual([['atkPct', 1], ['critDmg', 1], ['hpPct', 3], ['critRate', 4]]);
  });

  it('keeps "not counted", "at the cap" and "every hit crits" apart, and shows no list without a baseline', () => {
    const cfg = { kind: 'weighted', basis: 'kit' } as never;
    const pr = subStatPriority([row('atkPct', 2), row('defPct', 0, 10, 'notWeighted'), row('critRate', 0, 10, 'cap'), row('egoRecovery', 0, 10, 'notWeighted')], cfg);
    expect(pr.notCounted).toEqual(['defPct', 'egoRecovery']);
    expect(pr.capped).toEqual(['critRate']);
    expect(subStatPriority([row('atkPct', 0, 0)], cfg).hasBaseline).toBe(false);
    expect(subStatPriority([], cfg).hasBaseline).toBe(false);
  });

  it('names the gain in the goal own words, "damage" only for a kit damage goal', () => {
    const { cfg } = setup('haru', 'displayedIsTotalMultiplier');
    expect(gainWord(cfg)).toBe('damage');
    expect(gainWord({ ...cfg, kind: 'shield' })).toBe('shield / heal');
    expect(gainWord({ ...cfg, kind: 'hp' })).toBe('max HP');
    const support = gd.profilesByCharacter.cassius[0];
    // a support with a shield / heal kit opens on that goal (game round, 2026-12-05); the weighted goal on a stat order is a "build score"
    expect(gainWord(defaultObjectiveConfig(gd, support, gd.characterById.cassius.attribute))).toBe('shield / heal');
    expect(gainWord({ ...defaultObjectiveConfig(gd, support, gd.characterById.cassius.attribute), kind: 'weighted', basis: 'guide' })).toBe('build score');
  });
});

describe('main stats from the profile tiers', () => {
  it('first tier is best (equal stats are co-best), the next tier is the alternative, and a missing slot is left out', () => {
    const profile = {
      mainStats: {
        ideal: { tiers: [{ stats: ['critRate', 'critDmg'] }, { stats: ['atkPct'], rel: '>' }] },
        desire: { tiers: [{ stats: ['atkPct'] }] },
        imagination: null,
      },
    } as never;
    expect(mainStatAdvice(profile)).toEqual([
      { slot: 'ideal', best: ['critRate', 'critDmg'], alt: ['atkPct'], altClose: false },
      { slot: 'desire', best: ['atkPct'], alt: [], altClose: false },
    ]);
    expect(mainStatAdvice(null)).toEqual([]);
    expect(mainStatAdvice({ mainStats: {} } as never)).toEqual([]);
  });
});

describe('close alternative main stats', () => {
  it('a next tier related by ">=" is flagged as close to the best', () => {
    const profile = { mainStats: { ideal: { tiers: [{ stats: ['critRate'], rel: null }, { stats: ['critDmg'], rel: '>=' }] } } } as never;
    expect(mainStatAdvice(profile)).toEqual([{ slot: 'ideal', best: ['critRate'], alt: ['critDmg'], altClose: true }]);
  });
});
