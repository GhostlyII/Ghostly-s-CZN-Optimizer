import { afterEach, describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, compareDps, compareSupport as compare, judgeRelic, type RelicVerdict } from '@/domain/relics/advisor';
import { chosenEpiphanyCards, kitAbilities, kitOf } from '@/domain/relics/kit';
import { usualPartners } from '@/domain/relics/partners';
import { relicData } from '@/domain/relics/relics';
import { supportValues } from '@/domain/relics/supportValue';
import { setTopUsage, shownUsage, type TopUsage } from '@/domain/relics/topUsage';
import { bundledGameData } from '@/domain/gameData';

// the owner, 2026-12-10: lowest / expected / highest team damage, chosen epiphanies only, wording with the character's name, top-player usage.
const gd = bundledGameData();
const relic = (name: string) => relicData.items.find((i) => i.name === name)!;
const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id))!;

describe('lowest / expected / highest team damage', () => {
  const final = relic('The Final Command');
  const clover = relic('Clover of the Forest');
  const sv = (r: typeof final, id: string, epiphanies?: Record<string, number>) => supportValues(r, { id, name: who(id).name, epiphanies });

  it('The Final Command on Blazebell: lowest 0 (a condition not met gives nothing), highest 18, expected 18 (her own AP card triggers it); on Nia never, so 0', () => {
    const b = sv(final, 'blazebell');
    expect(b.ranges).toEqual([{ word: 'Attack', lowest: 0, expected: 18, highest: 18 }]);
    expect(b.teamDamageLow).toBeLessThan(b.teamDamage);
    expect(b.teamDamage).toBe(b.teamDamageHigh);
    const n = sv(final, 'nia');
    expect(n.teamDamage).toBe(0);
    expect(n.teamDamageHigh).toBe(0);
    expect(n.ranges).toEqual([]);
    expect(n.never).toMatch(/gain AP/);
  });
  it('a condition teammates or the fight must meet counts the midpoint of lowest and highest', () => {
    const s = sv(relic('Harp of Conflict'), 'nia');
    expect(s.ranges[0]).toEqual({ word: 'Damage', lowest: 0, expected: 7.5, highest: 15 });
    expect(Math.abs(s.teamDamage - (s.teamDamageLow + s.teamDamageHigh) / 2)).toBeLessThanOrEqual(0.1);
    expect(s.reason).toMatch(/middle of the range/);
  });
  it('a timing-only condition (start of the turn) is always on: Split Design Core is 1 stack at the lowest and the highest expected', () => {
    const s = sv(relic('Split Design Core'), 'nia');
    expect(s.ranges[0]).toEqual({ word: 'Damage', lowest: 8, expected: 24, highest: 24 });
    expect(s.teamDamage).toBe(s.teamDamageHigh);
    expect(s.reason).not.toMatch(/middle of the range/);
  });
  it('Blazebell takes The Final Command (18% expected) over Clover of the Forest (+10%) in Chaos 10', () => {
    clearRelicAdvisorCache();
    const slot = adviseRelics(who('blazebell'), { chaos: 'chaos_10' }).find((x) => x.slot === 'accessory')!;
    expect(slot.pick?.item.name).toBe('The Final Command');
    expect(sv(final, 'blazebell').teamDamage).toBeGreaterThan(sv(clover, 'blazebell').teamDamage);
    // Anika's cards never Recover, so Clover of the Forest is 0 for her.
    expect(sv(clover, 'anika').teamDamage).toBe(0);
    expect(sv(clover, 'anika').never).toMatch(/Recover/);
  });
  it('only CHOSEN epiphanies open a condition (Arabella draws only through an epiphany)', () => {
    const item = { ...final, effects: final.effects!.map((e) => ({ ...e, condition: 'cdp_draw_by_owner_eff' })) };
    const kit = kitOf('arabella');
    const draw = kit.find((c) => c.role === 'epiphany' && kitAbilities(kit, [c]).draw && !kitAbilities(kit).draw)!;
    expect(draw).toBeTruthy();
    const none = supportValues(item, { id: 'arabella', name: 'Arabella' });
    expect(none.teamDamage).toBe(0);
    expect(none.never).toBeTruthy();
    const other = supportValues(item, { id: 'arabella', name: 'Arabella', epiphanies: { [draw.of!]: ((draw.epiphany as number) % 5) + 1 } });
    expect(other.teamDamage).toBe(0);
    const chosen = supportValues(item, { id: 'arabella', name: 'Arabella', epiphanies: { [draw.of!]: draw.epiphany as number } });
    expect(chosen.teamDamage).toBeGreaterThan(0);
    expect(chosenEpiphanyCards(kit, undefined)).toEqual([]);
    expect(chosenEpiphanyCards(kit, { [draw.of!]: draw.epiphany as number }).map((c) => c.id)).toEqual([draw.id]);
  });
  it('the advisor character\'s chosen epiphanies reach the verdict', () => {
    clearRelicAdvisorCache();
    const kit = kitOf('arabella');
    const draw = kit.find((c) => c.role === 'epiphany' && kitAbilities(kit, [c]).draw && !kitAbilities(kit).draw)!;
    const base = { ...who('arabella'), role: 'support' as const, isSupport: true };
    const item = { ...relic('The Final Command'), id: 'zz_draw_final' };
    item.effects = item.effects!.map((e) => ({ ...e, condition: 'cdp_draw_by_owner_eff' }));
    expect(judgeRelic(item, base).team?.teamDamage).toBe(0);
    expect(judgeRelic(item, { ...base, epiphanies: { [draw.of!]: draw.epiphany as number } }).team?.teamDamage).toBeGreaterThan(0);
  });
  it('split cards of an epiphany join the abilities only with that epiphany chosen', () => {
    for (const ch of gd.characters) {
      const kit = kitOf(ch.id);
      for (const sp of kit.filter((c) => c.role === 'split' && c.of?.includes('_rsp'))) {
        const parent = kit.find((c) => c.id === sp.of);
        if (!parent) continue;
        const withIt = kitAbilities(kit, chosenEpiphanyCards(kit, { [parent.of!]: parent.epiphany as number }));
        const without = kitAbilities(kit, chosenEpiphanyCards(kit, undefined));
        for (const k of ['heals', 'shields', 'draw', 'ap', 'exhaust', 'discard'] as const) if (without[k]) expect(withIt[k], `${ch.id} ${k}`).toBe(true);
      }
    }
  });
  it('the reason names the character, shows the range, and has no "it", "its", "her" or "his"', () => {
    clearRelicAdvisorCache();
    let seen = 0;
    for (const id of ['nia', 'anika', 'blazebell', 'mika', 'adelheid']) {
      const c = who(id);
      for (const s of adviseRelics(c, { chaos: 'chaos_10' })) {
        for (const v of [s.pick, ...s.alternatives]) {
          const r = v?.team?.reason;
          if (!r) continue;
          seen++;
          expect(r, r).toMatch(/^Boosts allies' [A-Za-z' ]+( \((\+[\d.]+(–[\d.]+)?|up to \+[\d.]+)%\))?\./);
          expect(r).toContain(`${c.name} is most often teamed with`);
          expect(r).not.toMatch(/\b(it|its|it's|her|his|she|he|they|their)\b/i);
          expect(r).not.toMatch(/game's|community|ranking/i);
        }
      }
    }
    expect(seen).toBeGreaterThan(4);
  });
});

describe('top-player usage', () => {
  afterEach(() => {
    setTopUsage(null);
    clearRelicAdvisorCache();
  });

  it('a ranking team counts 2 per player (at most 6 per team composition), and shows its source', () => {
    const fixture: TopUsage = {
      teams: [
        { members: ['zz-test', 'luke'], count: 1 },
        { members: ['zz-test', 'tressa'], count: 2 },
        { members: ['zz-test', 'hilde'], count: 1 },
        { members: ['zz-test', 'yuki'], count: 0 },
        { members: ['someone-else', 'yuki'], count: 50 },
      ],
      relics: {},
    };
    const p = usualPartners('zz-test', fixture)!;
    expect(p.ids[0]).toBe('tressa');
    expect(p.ids).toHaveLength(3);
    expect(p.ids).not.toContain('yuki');
    expect(p.sources).toEqual(['ranking']);
    expect(p.fromGame).toBe(false);
    // The bundled data is empty today: nothing changes without a fixture.
    expect(usualPartners('zz-test')).toBeNull();
  });
  it('injected data reaches supportValues and the partner line says where they come from', () => {
    clearRelicAdvisorCache();
    setTopUsage({ teams: [{ members: ['nia', 'luke'], count: 40 }], relics: {} });
    const n = supportValues(relic('Tentacles of a Ruined Age'), { id: 'nia', name: 'Nia' });
    expect(n.partners![0]).toBe('Luke');
    expect(n.source).toMatch(/teams it is often played with/);
    expect(n.source).not.toMatch(/ranked/i);
  });
  it('usage is a tie-break inside the same team-damage bucket, before the newer world, and never over the math', () => {
    const base = judgeRelic(relic('Tentacles of a Ruined Age'), who('nia'));
    const mk = (id: string, damage: number, world: string, usage?: { used: number; players: number }): RelicVerdict => ({ ...base, item: { ...base.item, id, chaosWorlds: [world] }, team: { ...base.team!, teamDamage: damage }, usage });
    const popular = mk('popular', 8.0, 'chaos_02', { used: 12, players: 15 });
    const newer = mk('newer', 8.2, 'chaos_09', { used: 2, players: 15 });
    expect([newer, popular].sort(compare).map((v) => v.item.id)).toEqual(['popular', 'newer']);
    // A clearly larger team damage wins whatever the usage.
    const big = mk('big', 12, 'chaos_01', { used: 0, players: 15 });
    expect([popular, big].sort(compare).map((v) => v.item.id)).toEqual(['big', 'popular']);
    // Fewer than 5 players: ignored, the newer world wins as before.
    const small = mk('small', 8.0, 'chaos_02', { used: 4, players: 4 });
    expect([small, newer].sort(compare).map((v) => v.item.id)).toEqual(['newer', 'small']);
  });
  it('a damage dealer: usage breaks a tie of the estimated gain tenths only', () => {
    const base = judgeRelic(relic('The Final Command'), who('luke'));
    const mk = (id: string, tenths: number, usage?: { used: number; players: number }): RelicVerdict => ({ ...base, fit: 'fits', item: { ...base.item, id }, gain: { ...base.gain!, gain: tenths / 10, neverTriggers: null } as RelicVerdict['gain'], usage });
    const a = mk('a', 40, { used: 1, players: 10 });
    const b = mk('b', 40, { used: 9, players: 10 });
    expect([a, b].sort(compareDps).map((v) => v.item.id)).toEqual(['b', 'a']);
    const c = mk('c', 41, { used: 0, players: 10 });
    expect([b, c].sort(compareDps).map((v) => v.item.id)).toEqual(['c', 'b']);
  });
  it('the verdict carries the counts and the line shows only with 5 or more players', () => {
    clearRelicAdvisorCache();
    const r = relic('The Final Command');
    setTopUsage({ teams: [], relics: { blazebell: { players: 15, relics: { [r.id]: 12 } }, anika: { players: 4, relics: { [r.id]: 4 } } } });
    expect(judgeRelic(r, who('blazebell')).usage).toEqual({ used: 12, players: 15 });
    expect(shownUsage(judgeRelic(r, who('blazebell')).usage)).toEqual({ used: 12, players: 15 });
    expect(shownUsage(judgeRelic(r, who('anika')).usage)).toBeNull();
    expect(judgeRelic(r, who('luke')).usage).toBeUndefined();
  });
});
