import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { buildRank, countRolls, gradePercent, recommendedSubstats, standardBuild } from '@/domain/calc/buildRank';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import type { CharacterState, Fragment, PartnerInstance, SlotId, StatId } from '@/domain/types';

/**
 * "Does the app match the game": real builds checked against the game's character Details page.
 * Olga, 2026-10-13: fragment rolls from the owner's hub-czn export, cross-checked against the
 * fragment screenshots; Details page screenshots with and without her partner Emilie.
 */
const gd = bundledGameData();
const T = '2026-10-13T00:00:00.000Z';
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };

function frag(id: string, slot: SlotId, setId: string, main: [StatId, number], subs: [StatId, number][]): Fragment {
  return {
    id, slot, setId, rarity: 'legendary', level: 5,
    mainStat: { stat: main[0], value: main[1] },
    substats: subs.map(([stat, value]) => ({ stat, value })),
    locked: false, favorite: false, equippedBy: 'olga', reservedFor: null, tags: [], notes: '',
    source: { kind: 'manual', at: T }, createdAt: T, updatedAt: T,
  };
}

const olgaBuild = [
  frag('shock', 'shock', 'sanguine-thorn', ['atkFlat', 22], [['critDmg', 9.9], ['egoRecovery', 6], ['dotDmg', 3.1], ['critRate', 3.7]]),
  frag('suppression', 'suppression', 'sanguine-thorn', ['defFlat', 22], [['extraDmg', 3.3], ['critRate', 3.2], ['dotDmg', 8.1], ['critDmg', 6.1]]),
  frag('denial', 'denial', 'sanguine-thorn', ['hpFlat', 36.65], [['dotDmg', 6.0], ['critDmg', 9.0], ['critRate', 1.3], ['defFlat', 7]]),
  frag('ideal', 'ideal', 'sanguine-thorn', ['critRate', 27], [['egoRecovery', 10], ['critDmg', 2.7], ['atkFlat', 5], ['dotDmg', 12.2]]),
  frag('desire', 'desire', 'executioners-tool', ['atkPct', 25], [['critRate', 4.7], ['dotDmg', 9.4], ['defFlat', 5], ['defPct', 1.2]]),
  frag('imagination', 'imagination', 'executioners-tool', ['atkPct', 25], [['critDmg', 9.4], ['dotDmg', 8.9], ['hpPct', 1.3], ['extraDmg', 3.0]]),
];

const emilie: PartnerInstance = { id: 'p-emilie', partnerId: 'emilie', gameUid: '1027963633', level: 60, ascend: 5, limitBreak: 0, locked: true, notes: '', createdAt: T, updatedAt: T };
const olgaState = (withPartner: boolean): CharacterState => ({
  ...defaultCharacterState(gd, 'olga'),
  affection: { atk: 24, def: 7, hp: 21 }, // Affinity Lv 23
  partnerInstanceId: withPartner ? emilie.id : null,
});

describe('app matches the game: Olga', () => {
  it('reproduces the Details page with Emilie equipped', () => {
    const p = prepareCharacter(gd, 'olga', olgaState(true), settings, [emilie]);
    const s = computeBuildStats(gd, p, olgaBuild).screen;
    expect(s.atk).toEqual({ base: 622, bonus: 326, total: 948 });
    expect(s.def).toEqual({ base: 181, bonus: 36, total: 217 });
    expect(s.hp).toEqual({ base: 521, bonus: 44, total: 565 });
    expect(s.critRate).toBe(52.9);
    expect(s.critDmg).toBe(199.1);
    expect(s.egoRecovery).toBe(16);
    expect(s.extraDmg).toBe(6.3);
    expect(s.dotDmg).toBe(47.7);
  });

  it('reproduces the Details page with no partner', () => {
    const p = prepareCharacter(gd, 'olga', olgaState(false), settings, []);
    const s = computeBuildStats(gd, p, olgaBuild).screen;
    expect(s.atk).toEqual({ base: 467, bonus: 249, total: 716 });
    expect(s.def).toEqual({ base: 176, bonus: 36, total: 212 });
    expect(s.hp).toEqual({ base: 377, bonus: 42, total: 419 });
    expect(s.critRate).toBe(52.9);
    expect(s.critDmg).toBe(199.1);
  });

  it('keeps the partner % passive for combat only', () => {
    const p = prepareCharacter(gd, 'olga', olgaState(true), settings, [emilie]);
    const b = computeBuildStats(gd, p, olgaBuild);
    // Emilie's +16% Attack is not on the Details page but is counted in combat (assumption, labelled in the app).
    expect(b.screen.atk.total).toBe(948);
    expect(b.finals.atk).toBeGreaterThan(948 * 1.15);
  });
});

describe('build rank against the standard build', () => {
  const p = prepareCharacter(gd, 'olga', olgaState(true), settings, [emilie]);
  const profile = gd.profilesByCharacter.olga[0];
  const objective = defaultObjectiveConfig(gd, profile, 'instinct');
  const std = standardBuild(gd, p, objective, profile);

  it('builds a standard of six +5 Legendary pieces with four sub-stats each', () => {
    expect(std).toHaveLength(6);
    for (const f of std) {
      expect(f.level).toBe(5);
      expect(f.substats).toHaveLength(4);
      expect(f.substats.some((s) => s.stat === f.mainStat.stat)).toBe(false);
    }
  });

  it('ranks the standard itself SS (100%), no gear F, and caps at B+ when a target is missed', () => {
    expect(buildRank(gd, p, objective, profile, [], std, std)).toMatchObject({ rank: 'ss', targetsMet: true });
    expect(buildRank(gd, p, objective, profile, [], std, std).percent).toBeCloseTo(100, 0);
    // No gear: F. With kit damage the percent is the share of the standard build's damage, which is
    // not 0 without gear (the character still deals damage).
    const bare = buildRank(gd, p, objective, profile, [], [], std);
    expect(bare.rank).toBe('f');
    expect(bare.percent).toBeLessThan(40);
    expect(buildRank(gd, p, { ...objective, basis: 'guide' }, profile, [], [], standardBuild(gd, p, { ...objective, basis: 'guide' }, profile))).toMatchObject({ rank: 'f', percent: 0 });
    const missed = buildRank(gd, p, objective, profile, [{ stat: 'def', min: 9999 }], std, std);
    expect(missed).toMatchObject({ rank: 'b', modifier: '+', label: 'B+', cappedByTargets: true });
    expect(missed.unmet[0]).toMatch(/DEF/);
    // A missed optional goal holds the grade at A+ instead (S and up need every goal).
    expect(buildRank(gd, p, objective, profile, [{ stat: 'def', min: 9999, optional: true }], std, std)).toMatchObject({ rank: 'a', modifier: '+', cappedBy: 'optional' });
    // Olga's real build (her best) is ranked on the same scale.
    const real = buildRank(gd, p, objective, profile, [], olgaBuild, std);
    expect(real.percent).toBeGreaterThan(50);
  });
});
describe('standard build follows the guides (2026-10-22)', () => {
  const haruP = prepareCharacter(gd, 'haru', defaultCharacterState(gd, 'haru'), settings, []);
  // A build with no set options of its own (the guides' Sproot Haru tab had none; now a hand-made one) uses the character's built-in build's.
  const haruNoSets = { ...gd.profilesByCharacter.haru[0], id: 'haru--nosets', setOptions: [] };

  it("uses the character's built-in set options when the active build lists none", () => {
    const std = standardBuild(gd, haruP, defaultObjectiveConfig(gd, haruNoSets, 'justice'), haruNoSets);
    const counts = new Map<string, number>();
    for (const f of std) counts.set(f.setId, (counts.get(f.setId) ?? 0) + 1);
    // The game's option for Haru: every set it names is worn the number of times it asks for.
    for (const s of gd.profilesByCharacter.haru[0].setOptions[0].sets) expect(counts.get(s.setId) ?? 0, s.setId).toBeGreaterThanOrEqual(s.pieces);
  });

  it('explicit alternatives retain their own sub-stats and stop at a ">>>" gap', () => {
    const base = gd.profilesByCharacter.beryl[0];
    // The game build lists exactly its own stats (no other source's list is merged in).
    expect([...recommendedSubstats(gd, base)!].sort()).toEqual([...new Set(base.substats!.tiers.flatMap((t) => t.stats))].sort());
    // A custom build's "CRIT Rate% = CRIT DMG% > DEF > DEF% >>> ATK > ATK%": ATK after the gap does not count.
    const alt = { ...base, id: 'x--gap', substats: { raw: '', tiers: [{ stats: ['critRate', 'critDmg'] as const, rel: null }, { stats: ['defFlat'] as const, rel: '>' as const }, { stats: ['defPct'] as const, rel: '>' as const }, { stats: ['atkFlat'] as const, rel: '>>>' as const }, { stats: ['atkPct'] as const, rel: '>' as const }].map((t) => ({ ...t, stats: [...t.stats] })) } };
    const rec = recommendedSubstats(gd, alt)!;
    expect(rec.has('defFlat') && rec.has('critRate')).toBe(true);
    expect(rec.has('atkFlat')).toBe(false);
  });

  it("gives the standard 36 useful rolls, and counts a real build's useful rolls", () => {
    // The game lists as few as three useful sub-stats: when a piece's main stat is one of them (Tiphera's DEF on pieces II and VI), that piece has
    // only two useful lines, so her standard build is 32 (36 minus 2 pieces x 2 rolls), and the rank counts against that same standard.
    for (const [cid, standard] of [['haru', 36], ['tiphera', 32], ['cassius', 36], ['beryl', 36], ['olga', 36]] as const) {
      const prof = gd.profilesByCharacter[cid][0];
      const pp = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
      const objective = defaultObjectiveConfig(gd, prof, gd.characterById[cid].attribute);
      const std = standardBuild(gd, pp, objective, prof);
      expect(countRolls(gd, std, recommendedSubstats(gd, prof)).useful, cid).toBe(standard);
      expect(buildRank(gd, pp, objective, prof, [], std, std), cid).toMatchObject({ usefulRolls: standard, standardUsefulRolls: standard, totalRolls: 48 });
    }
    // Olga's real build: 48 rolls (+5 Legendary), most in Crit / ATK / DoT DMG.
    const olgaP = prepareCharacter(gd, 'olga', olgaState(true), settings, [emilie]);
    const prof = gd.profilesByCharacter.olga[0];
    const r = buildRank(gd, olgaP, defaultObjectiveConfig(gd, prof, 'instinct'), prof, [], olgaBuild);
    expect(r.totalRolls).toBe(48);
    expect(r.usefulRolls).toBeGreaterThan(30);
    expect(r.usefulRolls).toBeLessThan(48);
  });
});

describe("Game builds (game round, 2026-12-05; the guides' builds copied 2026-10-22 are gone)", () => {
  it("has a game build for every character, with the game's sets and main stats", () => {
    for (const c of gd.characters) expect(gd.profilesByCharacter[c.id].map((x) => x.id), c.id).toEqual([`${c.id}--game`]);
    const haru = gd.profilesByCharacter.haru[0];
    expect(haru.setOptions[0].relativeScore).toBeNull();
    expect(haru.mainStats.desire?.tiers[0].stats).toContain('justiceDmg');
  });

  it("5.0.133: stat goals from the game's Potential 7 thresholds (A) and upper limits (S), including Extra DMG, DoT DMG and Ego Recovery", () => {
    const goals = (cid: string, stat: string) => (gd.statGoals[cid] ?? []).filter((g) => g.stat === stat).map((g) => [g.min, g.default]);
    expect(goals('olga', 'dotDmg')).toEqual([[6, 'on']]);
    expect(goals('hilde', 'extraDmg')).toEqual([[6, 'on']]);
    expect(goals('renoa', 'critRate')).toEqual([[60, 'on']]);
    expect(goals('nia', 'egoRecovery')).toEqual([[70, 'on']]);
    expect(goals('narja', 'def')).toEqual([[300, 'on']]);
    expect(goals('nine', 'def')).toEqual([[300, 'on'], [350, 'off']]);
    expect(goals('tenebria', 'atk')).toEqual([[600, 'on'], [700, 'off']]); // the game's numbers, not the text's +1% per 20
    expect(goals('hugo', 'atk')).toEqual([[700, 'on'], [1100, 'off']]);
    expect(goals('mika', 'egoRecovery')).toEqual([[40, 'on'], [90, 'off']]);
    expect(goals('khalipe', 'atk')).toEqual([[700, 'on']]);
    expect(goals('orlea', 'atk')).toEqual([]);
    for (const cid of ['adelheid', 'haru', 'maribell', 'rei', 'tiphera', 'yuki', 'owen', 'beryl', 'lucas', 'tressa']) expect(gd.statGoals[cid]?.length, cid).toBeGreaterThan(0);
    expect(Object.keys(gd.statGoals)).toHaveLength(41); // 40 + Dahlia (ATK 600, optional 700)
    expect(gd.statGoals.hugo[1].note).toMatch(/very high/);
  });
});

describe('build rank grades', () => {
  it('uses the published Fribbels thresholds through WTF+ without minus grades', () => {
    const g = (p: number) => {
      const r = gradePercent(p);
      return `${r.rank.toUpperCase()}${r.modifier}`;
    };
    const tiers: [number, string][] = [[40,'F'],[45,'F+'],[50,'D'],[55,'D+'],[60,'C'],[65,'C+'],[70,'B'],[75,'B+'],[80,'A'],[85,'A+'],[90,'S'],[95,'S+'],[100,'SS'],[106,'SS+'],[113,'SSS'],[121,'SSS+'],[130,'WTF'],[140,'WTF+']];
    tiers.forEach(([percent,label],i) => {
      expect(g(percent)).toBe(label);
      expect(g(percent + 0.001)).toBe(label);
      expect(g(percent - 0.001)).toBe(i ? tiers[i-1][1] : 'F');
      expect(gradePercent(percent).nextAt).toBe(tiers[i+1]?.[0] ?? null);
    });
    expect([0,12,39.9].map(g)).toEqual(['F','F','F']);
    expect(g(200)).toBe('WTF+'); // CZN has no Fribbels-verified-import AEON tier.

  });
});