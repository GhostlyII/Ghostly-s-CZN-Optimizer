import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { assessInventory, goalRule, KEEP_TAG, verdictCounts } from '@/domain/calc/assessment';
import { profileMainStats } from '@/domain/optimizer/prepare';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment, SlotId, StatId } from '@/domain/types';

const gd = bundledGameData();
const T = '2026-10-25T00:00:00.000Z';

function frag(id: string, slot: SlotId, setId: string, main: [StatId, number], subs: [StatId, number][], level = 5): Fragment {
  return {
    id,
    slot,
    setId,
    rarity: 'legendary',
    level,
    mainStat: { stat: main[0], value: main[1] },
    substats: subs.map(([stat, value]) => ({ stat, value })),
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'manual', at: T },
    createdAt: T,
    updatedAt: T,
  };
}

/** An account owning every character, with these pieces. */
function account(inventory: Fragment[]) {
  const a = emptyAccount();
  for (const c of gd.characters) a.characters[c.id] = { ...defaultCharacterState(gd, c.id), owned: true };
  a.inventory = inventory;
  return a;
}

describe("the owner's goal sub-stat rule (2026-10-25)", () => {
  const goals: StatId[] = ['critDmg', 'critRate', 'atkPct', 'extraDmg'];
  const subs = (...stats: StatId[]) => ({ substats: stats.map((stat) => ({ stat, value: 1 })) });
  it('3-line piece: one goal sub-stat passes only when it is a top-two', () => {
    expect(goalRule(gd, subs('critRate', 'hpFlat', 'defFlat'), goals)).toBeNull();
    expect(goalRule(gd, subs('atkPct', 'hpFlat', 'defFlat'), goals)).toMatch(/only 1 goal sub-stat of 3/);
    expect(goalRule(gd, subs('atkPct', 'extraDmg', 'defFlat'), goals)).toBeNull();
  });
  it('4-line piece: one goal sub-stat fails whatever its rank; none at all fails too', () => {
    expect(goalRule(gd, subs('critDmg', 'hpFlat', 'defFlat', 'hpPct'), goals)).toMatch(/only 1 goal sub-stat of 4/);
    expect(goalRule(gd, subs('critDmg', 'critRate', 'defFlat', 'hpPct'), goals)).toBeNull();
    expect(goalRule(gd, subs('hpFlat', 'defFlat', 'hpPct'), goals)).toMatch(/none of its sub-stats/);
  });
});

describe('Storage Assessment', () => {
  it('discards a Desire (V) piece whose main stat no user of its set builds with (Veiled Radiance example)', () => {
    const users = gd.characters.filter((c) => (gd.profilesByCharacter[c.id] ?? []).some((p) => p.setOptions.some((o) => o.sets.some((s) => s.setId === 'veiled-radiance'))));
    expect(users.length).toBeGreaterThan(0);
    const allowed = new Set(users.flatMap((c) => (gd.profilesByCharacter[c.id] ?? []).flatMap((p) => profileMainStats(p, 'desire'))));
    const bad = gd.slotById.desire.mainStats.find((s) => !allowed.has(s));
    expect(bad).toBeDefined();
    const f = frag('vr', 'desire', 'veiled-radiance', [bad!, 16], [['critDmg', 6], ['critRate', 3], ['atkPct', 2], ['extraDmg', 3]]);
    const a = assessInventory(gd, account([f])).get('vr')!;
    expect(a.verdict).toBe('discard');
    expect(a.reasons.join(' ')).toMatch(/main stat is not in the builds of/);
  });

  it('never discards a locked, worn, saved-build or "keep"-tagged piece, and says why it is kept', () => {
    const junk = (id: string) => frag(id, 'shock', 'veiled-radiance', ['atkFlat', 22], [['hpFlat', 20], ['defFlat', 9], ['hpPct', 1], ['defPct', 1]]);
    const free = junk('free');
    const locked = { ...junk('locked'), locked: true };
    const tagged = { ...junk('tagged'), tags: [KEEP_TAG] };
    const inBuild = junk('saved');
    const acc = account([free, locked, tagged, inBuild]);
    acc.loadouts = [{ id: 'l1', characterId: gd.characters[0].id, name: 'x', slots: { shock: 'saved' }, origin: 'manual', notes: '', createdAt: T, updatedAt: T }];
    const a = assessInventory(gd, acc);
    expect(a.get('free')!.verdict).toBe('discard');
    for (const id of ['locked', 'tagged', 'saved']) {
      expect(a.get(id)!.verdict).toBe('keep');
      expect(a.get(id)!.protected).toBe(true);
      expect(a.get(id)!.reasons[0]).toMatch(/so it is kept/);
    }
    expect(verdictCounts(a)).toMatchObject({ discard: 1, keep: 3 });
  });

  it('keeps a piece better than what a user of its set wears, and advises upgrading an unlevelled good one', () => {
    const users = gd.characters.filter((c) => (gd.profilesByCharacter[c.id] ?? []).some((p) => p.setOptions.some((o) => o.sets.some((s) => s.setId === 'executioners-tool'))));
    const cid = users[0].id;
    const great = frag('great', 'shock', 'executioners-tool', ['atkFlat', 22], [['critDmg', 13], ['critRate', 6], ['atkPct', 4], ['extraDmg', 6]]);
    const seed = frag('seed', 'shock', 'executioners-tool', ['atkFlat', 12], [['critDmg', 3.2], ['critRate', 1.6], ['atkPct', 1.1]], 0);
    const a = assessInventory(gd, account([great, seed]));
    expect(a.get('great')!.verdict).toBe('keep');
    expect(['enhance', 'keep']).toContain(a.get('seed')!.verdict);
    expect(a.get('great')!.candidates).toContain(cid);
  });
});

describe('Enhancement Recommendation (phase 3)', () => {
  it('gives a high chance for a strong unlevelled piece, a low one for a weak one, nothing for a maxed one, and the same chance every time', async () => {
    const { potentialScorer, upgradeChance } = await import('@/domain/calc/potential');
    const { accountStatModels } = await import('@/domain/calc/accountRanks');
    const acc = account([]);
    // A crit damage dealer: one of the characters whose most valuable sub-stat is Crit DMG.
    const models = accountStatModels(gd, acc, gd.characters.map((c) => c.id));
    const cid = [...models].find(([, m]) => m.ranked[0] === 'critDmg' || m.ranked[0] === 'critRate')![0];
    const score = potentialScorer(gd, models.get(cid)!);
    const strong = frag('s', 'shock', 'executioners-tool', ['atkFlat', 12], [['critDmg', 5.1], ['critRate', 2.6], ['atkPct', 1.6]], 0);
    const weak = frag('w', 'shock', 'executioners-tool', ['atkFlat', 12], [['hpFlat', 12], ['defFlat', 5], ['defPct', 0.8]], 0);
    const bar = 55;
    const hi = upgradeChance(gd, score, strong, bar)!;
    const lo = upgradeChance(gd, score, weak, bar)!;
    expect(hi).toBeGreaterThan(lo);
    expect(lo).toBeLessThan(0.25);
    expect(upgradeChance(gd, score, strong, bar)).toBe(hi);
    expect(upgradeChance(gd, score, { ...strong, level: 5 }, bar)).toBeNull();
  });
});

describe('piece grade and likely grade at +5 (round 2, R2)', () => {
  it('grades on the build-grade scale, predicts the same every time, and never predicts below the grade now', () => {
    const seed = frag('seed', 'shock', 'executioners-tool', ['atkFlat', 12], [['critDmg', 3.2], ['critRate', 1.6], ['atkPct', 1.1]], 0);
    const maxed = frag('maxed', 'shock', 'executioners-tool', ['atkFlat', 22], [['critDmg', 13], ['critRate', 6], ['atkPct', 4], ['extraDmg', 6]]);
    const a1 = assessInventory(gd, account([seed, maxed]));
    const a2 = assessInventory(gd, account([seed, maxed]));
    const s = a1.get('seed')!;
    expect(s.grade?.label).toMatch(/^(F|E|D|C|B|A|S|SS|SSS|WTF)\+?$/);
    expect(s.likely).not.toBeNull();
    expect(s.likely!.percent).toBeGreaterThanOrEqual(s.grade!.percent);
    expect(s.likely!.chanceA).toBeGreaterThanOrEqual(0);
    expect(a2.get('seed')!.likely).toEqual(s.likely);
    expect(a1.get('maxed')!.likely).toBeNull();
    expect(a1.get('maxed')!.grade!.percent).toBeGreaterThan(s.grade!.percent);
  });

  it('has no grade for a set no character builds with', () => {
    const used = new Set(gd.characters.flatMap((c) => (gd.profilesByCharacter[c.id] ?? []).flatMap((p) => p.setOptions.flatMap((o) => o.sets.map((x) => x.setId)))));
    const unused = gd.sets.find((x) => !used.has(x.id));
    if (!unused) return; // every set is used by someone in this game data
    const a = assessInventory(gd, account([frag('u', 'shock', unused.id, ['atkFlat', 12], [['critDmg', 3]], 0)])).get('u')!;
    expect(a.verdict).toBe('spare');
    expect(a.protected).toBe(false);
    expect(a.reasons.join(' ')).toMatch(/No build guide covers/);
    expect(a.grade).toBeNull();
    expect(a.likely).toBeNull();
  });
});
