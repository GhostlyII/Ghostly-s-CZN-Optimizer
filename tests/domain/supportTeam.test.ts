import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, compareSupport as compare, judgeRelic, type RelicVerdict } from '@/domain/relics/advisor';
import { kitAbilities, kitOf } from '@/domain/relics/kit';
import { usualPartners } from '@/domain/relics/partners';
import { relicData } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';

// the owner, 2026-12-10: a support's relic amplifies team damage first (valued on its usual partners), then AP / draw, then team survival, then its own Shield / Heal.
const gd = bundledGameData();
const relic = (name: string) => relicData.items.find((i) => i.name === name)!;
const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id))!;
const abilities = (id: string) => kitAbilities(kitOf(id), kitOf(id).filter((c) => c.role === 'epiphany'));

describe('AP ability', () => {
  it('is true for the kits with a card that gives AP and false for Nia', () => {
    for (const id of ['anika', 'blazebell', 'mika']) expect(abilities(id).ap, id).toBe(true);
    expect(abilities('nia').ap).toBe(false);
  });
  it('counts "Gain 1% AP" (Rei) and split segments "Heal 50% / 1 AP" (Tiphera), not "When AP is gained" (Rossweisse) or "for each AP" text', () => {
    for (const id of ['rei', 'tiphera']) expect(abilities(id).ap, id).toBe(true);
    for (const id of ['nia', 'rossweisse']) expect(abilities(id).ap, id).toBe(false);
  });
});

describe('The Final Command (+3% Attack to allies when AP is gained by this unit)', () => {
  it('is "no" for Nia, whose cards never gain AP, with the reason', () => {
    clearRelicAdvisorCache();
    const v = judgeRelic(relic('The Final Command'), who('nia'));
    expect(v.fit).toBe('no');
    expect(v.reasons[0]).toMatch(/gain AP/);
  });
  it('is a team-damage pick for Anika and ranks above Quantum Collector', () => {
    clearRelicAdvisorCache();
    const pool = [relic('The Final Command'), relic('Quantum Collector')];
    const slot = adviseRelics(who('anika'), { pool }).find((s) => s.slot === 'accessory')!;
    expect(slot.pick?.item.name).toBe('The Final Command');
    expect(slot.pick?.team?.teamDamage).toBeGreaterThan(0);
    expect(slot.pick?.reasons[0]).toMatch(/^Boosts allies' Attack \(up to \+18%\)\. Valued on .+, the characters Anika is most often teamed with\.$/);
    expect(slot.pick?.team?.source).toMatch(/^Partners counted from /);
  });
});

describe('usual partners', () => {
  it('Blazebell is teamed with Rossweisse in the game\'s own teams', () => {
    const p = usualPartners('blazebell')!;
    expect(p.ids).toContain('rossweisse');
    expect(p.fromGame).toBe(true);
    expect(p.ids.length).toBeLessThanOrEqual(3);
  });
  it('a character with no teams has none', () => {
    expect(usualPartners('no-such-character')).toBeNull();
  });
});

describe('support order', () => {
  it('a newer world wins a near tie of team damage (8.0 vs 8.3), a clearly larger team damage wins regardless of the world', () => {
    const base = judgeRelic(relic('Tentacles of a Ruined Age'), who('nia'));
    const mk = (id: string, damage: number, world: string): RelicVerdict => ({ ...base, item: { ...base.item, id, chaosWorlds: [world] }, team: { ...base.team!, teamDamage: damage } });
    const older = mk('a', 8.3, 'chaos_02');
    const newer = mk('b', 8.0, 'chaos_09');
    const big = mk('c', 12, 'chaos_01');
    const order = [older, newer, big].sort(compare).map((v) => v.item.id);
    expect(order).toEqual(['c', 'b', 'a']);
  });
  it('is antisymmetric over all pairs of one slot pool, for two supports and a world pool', () => {
    clearRelicAdvisorCache();
    for (const id of ['nia', 'anika']) {
      const vs = relicData.items.filter((i) => i.slot === 'weapon' && (i.chaosWorlds ?? []).includes('chaos_10')).map((i) => judgeRelic(i, who(id)));
      expect(vs.length).toBeGreaterThan(3);
      for (const a of vs) for (const b of vs) expect(Math.sign(compare(a, b)), `${id} ${a.item.id} ${b.item.id}`).toBe(-Math.sign(compare(b, a)) || 0);
    }
  });
  it('a piece with 0.9 team damage outranks one with 0', () => {
    const base = judgeRelic(relic('Tentacles of a Ruined Age'), who('nia'));
    const mk = (id: string, damage: number, world: string): RelicVerdict => ({ ...base, item: { ...base.item, id, chaosWorlds: [world] }, team: { ...base.team!, teamDamage: damage, enabler: 0, teamSurvival: 0, own: 0 }, basis: 0, themed: false });
    const small = mk('small', 0.9, 'chaos_01');
    const none = mk('none', 0, 'chaos_10');
    expect([none, small].sort(compare).map((v) => v.item.id)).toEqual(['small', 'none']);
    expect(compare(small, none)).toBeLessThan(0);
    expect(compare(none, small)).toBeGreaterThan(0);
  });
});

describe('damage dealers keep their picks (chaos_10)', () => {
  it('Luke, Tressa and Hilde pick the same weapon, armor and accessory as before the support re-rank', () => {
    clearRelicAdvisorCache();
    const picks = (id: string) => adviseRelics(who(id), { chaos: 'chaos_10' }).map((s) => `${s.slot}=${s.pick?.item.id}`);
    expect(picks('luke')).toEqual(['weapon=eq_g05_003', 'armor=eq_p_sec_006', 'accessory=eq_pub_031']);
    expect(picks('tressa')).toEqual(['weapon=eq_pub_038', 'armor=eq_p_sec_006', 'accessory=eq_pub_031']);
    expect(picks('hilde')).toEqual(['weapon=eq_pub_001', 'armor=eq_p_sec_006', 'accessory=eq_pub_031']);
  });
});
