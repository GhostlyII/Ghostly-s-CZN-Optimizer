import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { anchorPercent, buildRank, gradePercent, perfectBuild, rollLuck, statValueModel } from '@/domain/calc/buildRank';
import { defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import type { Fragment } from '@/domain/types';

/** Perfect-build anchor and the ZERO tier (2026-11-21, Fribbels-style scale: standard 100, perfect 200, ZERO from 150). */
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

function setup(cid: string) {
  const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings);
  const profile = gd.profilesByCharacter[cid][0];
  const cfg = defaultOptimizerConfig(gd, cid, profile);
  const model = statValueModel(gd, p, cfg.objective, profile);
  return { p, profile, cfg, model };
}
const from = (frags: Fragment[], kind: Fragment['source']['kind']): Fragment[] => frags.map((f) => ({ ...f, source: { kind, at: f.source.at } }));

describe('anchoring above 100', () => {
  it('leaves everything at or below 100 alone and stretches the part above so the perfect build reads 200', () => {
    expect(anchorPercent(80, 150)).toBe(80);
    expect(anchorPercent(100, 150)).toBe(100);
    expect(anchorPercent(110, 150)).toBeCloseTo(120, 9);
    expect(anchorPercent(150, 150)).toBeCloseTo(200, 9);
    expect(anchorPercent(120, 140)).toBeCloseTo(150, 9);
  });

  it('does not stretch when the perfect build is unknown or barely better than the standard one', () => {
    expect(anchorPercent(120, null)).toBe(120);
    expect(anchorPercent(120, 105)).toBe(120);
    expect(anchorPercent(120, 109.9)).toBe(120);
  });

  it('keeps ZERO out of piece ratings and offers it only to build ranks', () => {
    expect(gradePercent(150).rank).toBe('wtf');
    expect(gradePercent(150, true)).toMatchObject({ rank: 'zero', modifier: '' });
    expect(gradePercent(149.9, true)).toMatchObject({ rank: 'wtf', modifier: '+', nextAt: 150 });
    expect(gradePercent(140, true).rank).toBe('wtf');
  });
});

describe('perfect build and ZERO', () => {
  it.each(['hugo', 'olga', 'rin'])('%s: standard build is 100 (SS), the perfect build is 200', (cid) => {
    const { p, profile, cfg, model } = setup(cid);
    const standard = buildRank(gd, p, cfg.objective, profile, [], model.standard, model);
    // About 100 (the piece-rating curve puts the standard build at 100.2 to 101.0, as before the anchoring).
    expect(standard.percent).toBeGreaterThan(99);
    expect(standard.percent).toBeLessThan(102);
    expect(standard.label).toBe('SS');
    const perfect = perfectBuild(gd, model, profile);
    expect(perfect).toHaveLength(6);
    for (const f of perfect) {
      expect(f.substats).toHaveLength(4);
      expect(f.substats.map((s) => s.rolls)).toEqual([5, 1, 1, 1]);
    }
    const r = buildRank(gd, p, cfg.objective, profile, [], from(perfect, 'ocr'), model);
    expect(r.rawPercent).toBeGreaterThan(110);
    expect(r.perfectPercent).toBeCloseTo(r.rawPercent, 6);
    expect(r.percent).toBeCloseTo(200, 6);
    expect(r.rank).toBe('zero');
    expect(r.label).toBe('ZERO');
    expect(r.zero).toEqual({ reachable: true, missing: [] });
  });

  it('caps typed-in or sample pieces, missed goals and unfinished pieces at WTF+', () => {
    const { p, profile, cfg, model } = setup('hugo');
    const perfect = perfectBuild(gd, model, profile);
    const typed = buildRank(gd, p, cfg.objective, profile, [], from(perfect, 'manual'), model);
    expect(typed.percent).toBeCloseTo(200, 6);
    expect(typed.label).toBe('WTF+');
    expect(typed.zero.missing).toEqual(['pieces read in game or synced (not typed in)']);
    expect(buildRank(gd, p, cfg.objective, profile, [], from(perfect, 'sample'), model).label).toBe('WTF+');
    // One typed-in piece among verified ones is enough to cap.
    const mixed = from(perfect, 'import').map((f, i) => (i === 0 ? { ...f, source: { kind: 'manual' as const, at: f.source.at } } : f));
    expect(buildRank(gd, p, cfg.objective, profile, [], mixed, model).label).toBe('WTF+');
    // A +4 piece is not a finished build.
    const unfinished = from(perfect, 'import').map((f, i) => (i === 2 ? { ...f, level: 4 } : f));
    const u = buildRank(gd, p, cfg.objective, profile, [], unfinished, model);
    expect(u.label).toBe('WTF+');
    expect(u.zero.missing).toContain('six +5 Legendary pieces');
    // A missed stat goal holds the grade down as before, and is named for ZERO too.
    const goal = buildRank(gd, p, cfg.objective, profile, [{ stat: 'atk', min: 1e9, basis: 'screen' }], from(perfect, 'ocr'), model);
    expect(goal.rank).not.toBe('zero');
    expect(goal.zero.missing).toContain('every stat goal met');
    // Five pieces: not ZERO.
    expect(buildRank(gd, p, cfg.objective, profile, [], from(perfect.slice(0, 5), 'ocr'), model).rank).not.toBe('zero');
  });

  it('keeps builds at or below the standard exactly as measured (no stretch)', () => {
    const { p, profile, cfg, model } = setup('olga');
    const r = buildRank(gd, p, cfg.objective, profile, [], model.standard.slice(0, 5), model);
    expect(r.percent).toBe(r.rawPercent);
    expect(r.perfectPercent).toBeNull();
    expect(r.percent).toBeLessThan(100);
  });
});

describe('the Growth Guide goal and roll luck (2026-11-21)', () => {
  it('imports the game\'s bar for all 41 characters: 18, 24 or 30', () => {
    const guide = gd.gameTables!.growthGuide;
    expect(Object.keys(guide)).toHaveLength(41); // 40 + Dahlia (24)
    expect(new Set(Object.values(guide).map((g) => g.validSubCount))).toEqual(new Set([18, 24, 30]));
    expect(guide.olga.validSubCount).toBe(30);
    expect(guide.blazebell.validSubCount).toBe(18);
    expect(guide.mika.validSubCount).toBe(18);
  });

  it('counts rolls in the game\'s valid sub-stats against the bar', () => {
    const { p, profile, cfg, model } = setup('olga');
    const valid = gd.gameTables!.growthGuide.olga.validSubstats.filter((s) => gd.substatPool.includes(s));
    expect(valid.length).toBeGreaterThanOrEqual(4);
    const on = model.standard.map((f) => ({ ...f, substats: valid.filter((s) => s !== f.mainStat.stat).slice(0, 4).map((stat) => ({ stat, value: Math.round(((gd.substatRolls[stat]!.legendary!.min + gd.substatRolls[stat]!.legendary!.max) / 2) * 2 * 10) / 10, rolls: 2 })) }));
    const r = buildRank(gd, p, cfg.objective, profile, [], on, model);
    expect(r.gameBar).toEqual({ valid: 48, bar: 30, met: true });
    const outside = gd.substatPool.filter((s) => !gd.gameTables!.growthGuide.olga.validSubstats.includes(s));
    const off = model.standard.map((f) => ({ ...f, substats: outside.filter((s) => s !== f.mainStat.stat).slice(0, 4).map((stat) => ({ stat, value: Math.round(gd.substatRolls[stat]!.legendary!.max * 2 * 10) / 10, rolls: 2 })) }));
    expect(buildRank(gd, p, cfg.objective, profile, [], off, model).gameBar).toEqual({ valid: 0, bar: 30, met: false });
    expect(buildRank(gd, p, cfg.objective, profile, [], on.slice(0, 3), model).gameBar).toEqual({ valid: 24, bar: 30, met: false });
  });

  it('rates the rolls: a maximal roll is high, a minimal one low, and quality is the average', () => {
    const { model } = setup('olga');
    const stat = gd.gameTables!.growthGuide.olga.validSubstats.find((s) => gd.substatPool.includes(s) && s !== model.standard[0].mainStat.stat)!;
    const r = gd.substatRolls[stat]!.legendary!;
    const piece = (value: number, rolls: number) => ({ ...model.standard[0], substats: [{ stat, value, rolls }] });
    const set = new Set([stat]);
    expect(rollLuck(gd, [piece(r.max * 2, 2)], set)).toEqual({ high: 2, mid: 0, low: 0, quality: 100 });
    expect(rollLuck(gd, [piece(r.min * 2, 2)], set)).toEqual({ high: 0, mid: 0, low: 2, quality: 0 });
    const half = rollLuck(gd, [piece(((r.min + r.max) / 2) * 2, 2)], set)!;
    expect(half.mid).toBe(2);
    expect(half.quality).toBeGreaterThan(45);
    expect(half.quality).toBeLessThan(55);
    expect(rollLuck(gd, [piece(r.max, 1)], new Set())).toBeNull();
  });

  it('is full marks on the perfect build: every valid roll maximal', () => {
    const { p, profile, cfg, model } = setup('hugo');
    const r = buildRank(gd, p, cfg.objective, profile, [], from(perfectBuild(gd, model, profile), 'ocr'), model);
    expect(r.rollLuck?.quality).toBe(100);
    expect(r.rollLuck?.low).toBe(0);
    expect(r.rollLuck?.mid).toBe(0);
  });
});
