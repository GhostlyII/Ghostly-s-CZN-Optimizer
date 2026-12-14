import { describe, expect, it } from 'vitest';
import { relicPool } from '@/domain/relics/advisor';
import { CHAOS_WORLDS, coversEveryChaosWorld, chaosWorldName, filterRelics, isGeneralRelic, relicSourceBadge, newestChaosName, relicCategoryLabels, relicSearchTerms, LIVE_SEASON, NEWEST_CHAOS, starLabel, relicBaseStat, relicData, relicStatsByStar, type RelicItem } from '@/domain/relics/relics';

const item = (id: string): RelicItem => {
  const it = relicData.items.find((x) => x.id === id);
  if (!it) throw new Error(`no relic ${id}`);
  return it;
};

describe('relic data (import_relics.py, run 5, 2026-11-22)', () => {
  it('has every real piece of the four tables (base, Sortie, Chaos, Joint Operation), in three slots, without developer test rows', () => {
    expect(relicData.items).toHaveLength(560);
    expect(relicData.meta.bySlot).toEqual({ weapon: 176, armor: 152, accessory: 232 });
    expect(relicData.items.some((i) => i.id.includes('_test_'))).toBe(false);
    expect(new Set(relicData.items.map((i) => i.id)).size).toBe(560);
    for (const i of relicData.items) {
      expect(['weapon', 'armor', 'accessory']).toContain(i.slot);
      expect(['common', 'uncommon', 'rare', 'legend', 'unique']).toContain(i.rarity);
      expect(i.lines.length).toBeGreaterThan(0);
    }
  });

  it('has no unresolved placeholder in any effect line or refinement', () => {
    expect(relicData.meta.unresolvedLines).toBe(0);
    for (const i of relicData.items) for (const l of i.lines) expect(l.text, `${i.id}: ${l.text}`).not.toMatch(/#\w+#/);
    expect(relicData.reinforce.some((r) => r.unresolved)).toBe(false);
    expect(relicData.reinforce).toHaveLength(56);
  });

  it('resolves placeholders from the effect sheets (hand-checked items)', () => {
    expect(item('eq_tut_005').lines[0].text).toBe('At the start of battle, gain 5 Thorns');
    expect(item('eq_sec_011').lines[0].text).toBe('On odd turns, +8% Attack, +12% Defense');
    expect(item('eq_pub_042').lines[0].text).toBe('+10% max HP');
    expect(item('eq_pub_ca_013').lines[0].text).toMatch(/apply 2 Weaken to a random enemy, increase Action Count of all enemies by 2/);
    expect(item('eq_ds04_004').lines.map((l) => l.text).join(' ')).toMatch(/On Counterattack, 1 Aftershock to the target/);
  });

  it('computes the flat stat as tier value x rarity rate, equal to every value seen in the game on 2026-11-22', () => {
    // Core Disassembler (Rare weapon) 1 star: Attack 25
    expect(relicBaseStat('weapon', 'rare', 1)).toMatchObject({ stat: 'attack', value: 25, exact: true });
    // Rune Code (Rare accessory) 1, 3, 5 stars: Health 20, 54, 75
    const rune = relicStatsByStar('accessory', 'rare').map((s) => s.value);
    expect([rune[0], rune[2], rune[4]]).toEqual([20, 54, 75]);
    // Guardian Core (Legend accessory) 3 stars: Health 60; Twisted Discipline (Legend armor) 3 stars: Defense 23
    expect(relicBaseStat('accessory', 'legend', 3)).toMatchObject({ stat: 'health', value: 60 });
    expect(relicBaseStat('armor', 'legend', 3)).toMatchObject({ stat: 'defense', value: 23 });
    // the rip's tables: five tiers with their level bands and the five rarity rates
    expect(relicData.statTiers.map((t) => [t.attack, t.defense, t.health])).toEqual([[28, 10, 22], [45, 17, 41], [62, 23, 60], [74, 27, 73], [82, 31, 83]]);
    expect(relicData.statTiers.map((t) => [t.levelFrom, t.levelTo])).toEqual([[1, 20], [21, 40], [41, 60], [61, 70], [71, 200]]);
    expect(relicData.rarityRates).toEqual({ common: 0.7, uncommon: 0.8, rare: 0.9, legend: 1, unique: 1.1 });
  });

  it('marks a product that ends in .5 as not exact (the game rounding is unconfirmed)', () => {
    expect(relicBaseStat('weapon', 'rare', 2).exact).toBe(false); // 45 x 0.9 = 40.5
    expect(relicBaseStat('weapon', 'rare', 1).exact).toBe(true);
    expect(relicBaseStat('weapon', 'legend', 5)).toMatchObject({ value: 82, exact: true });
  });

  it('classifies effect lines: Self or Team by the word ally/allies, plain stats parsed, conditions kept', () => {
    expect(item('eq_pub_038').lines[0]).toMatchObject({ scope: 'self', stats: [{ stat: 'atkPct', value: 18 }], statsOnly: true });
    expect(item('eq_pub_041').lines.some((l) => l.scope === 'team' && /allies/.test(l.gameText ?? l.text))).toBe(true); // team = the game's own text says allies
    expect(item('eq_pub_038').lines[1]).toMatchObject({ scope: 'self' }); // old wording said allies, the game says this unit / a random Combatant
    expect(item('eq_pub_039').lines[0]).toMatchObject({ scope: 'team', stats: [{ stat: 'atkPct', value: 8 }] });
    expect(item('eq_sec_013').lines[0]).toMatchObject({ stats: [{ stat: 'atkPct', value: 12 }, { stat: 'defPct', value: 12 }], statsOnly: true });
    expect(item('eq_sec_011').lines[0]).toMatchObject({ condition: 'on odd turns', stats: [{ stat: 'atkPct', value: 8 }, { stat: 'defPct', value: 12 }] });
    expect(item('eq_chr_016').lines[0]).toMatchObject({ condition: 'in chaos order battles', stats: [{ stat: 'defPct', value: 10 }] });
    // not a plain stat: a stat that only applies to some cards, or a line with another effect first
    expect(item('eq_g05_002').lines[0].stats).toBeUndefined();
    expect(item('eq_g04_010').lines[0].stats).toBeUndefined();
    expect(item('eq_p_inv_ca_008').lines[0].stats).toEqual([{ stat: 'atkPct', value: 15 }, { stat: 'defPct', value: 15 }, { stat: 'hpPct', value: 15 }]);
    expect(item('eq_g05_007').lines[0]).toMatchObject({ scope: 'team' });
    expect(item('eq_chr_ca_024').lines[0].kinds).toEqual(['flavor']);
    expect(item('eq_g05_004').lines[0].kinds).toContain('heal');
    expect(item('eq_pub_ca_017').lines[0].kinds).not.toContain('other');
  });

  it('keeps the structured target of an effect that hits an ally although the text says no ally (audit hint)', () => {
    const hinted = relicData.items.flatMap((i) => i.lines.filter((l) => l.scopeHint));
    expect(hinted.length).toBeGreaterThan(5);
    for (const l of hinted) expect(l.scope).toBe('self');
  });

  it('5.0.133: files pieces by Chaos world (the game collection books), General when no world lists them, Sortie apart', () => {
    expect(CHAOS_WORLDS).toEqual(['chaos_01', 'chaos_02', 'chaos_03', 'chaos_04', 'chaos_05', 'chaos_06', 'chaos_07', 'chaos_08', 'chaos_09', 'chaos_10']);
    expect(chaosWorldName('chaos_02')).toBe("Twin Star's Shadow");
    expect(NEWEST_CHAOS).toBe('chaos_10');
    expect(newestChaosName()).toBe('Celestial Bulwark');
    expect(item('eq_ds05_002')).toMatchObject({ name: 'Core Disassembler', slot: 'weapon', rarity: 'rare', chaosWorlds: ['chaos_10'] });
    expect(relicCategoryLabels(item('eq_ds05_002'))).toEqual(['Celestial Bulwark']);
    const chaos = relicData.items.filter((i) => !i.sortieOnly && !i.jointOnly);
    expect(chaos).toHaveLength(256);
    expect(chaos.filter((i) => !(i.chaosWorlds ?? []).length)).toHaveLength(17);
    expect(chaos.filter((i) => (i.chaosWorlds ?? []).length === 1)).toHaveLength(159);
    const multi = chaos.find((i) => (i.chaosWorlds ?? []).length > 1)!;
    expect(relicCategoryLabels(multi).length).toBe(multi.chaosWorlds!.length);
    expect(relicData.items.filter((i) => i.sortieOnly).every((i) => relicCategoryLabels(i).join() === 'Sortie' && !(i.chaosWorlds ?? []).length)).toBe(true);
    expect(relicCategoryLabels(chaos.find(isGeneralRelic)!)).toEqual(['General']);
    // every new piece of the live season belongs to the newest world
    expect(relicData.items.filter((i) => i.newInSeason === LIVE_SEASON).every((i) => i.chaosWorlds?.includes('chaos_10'))).toBe(true);
    expect(relicData.items.filter((i) => i.ban.length).map((i) => i.ban[0]).sort()).toEqual(['ds04_ban', 'ds05_ban']);
  });

  it('lists the premade Save Data: 214 entries for all 41 characters, relics at a star grade', () => {
    // 2026-12-01: + Dahlia's entity_30138_1-4 and ds05_02_01-06 = 10 more rows.
    expect(relicData.saveData).toHaveLength(214);
    expect(new Set(relicData.saveData.map((s) => s.characterId)).size).toBe(41);
    for (const s of relicData.saveData) {
      expect(s.relics.length).toBeGreaterThan(0);
      for (const r of s.relics) expect(relicData.items.some((i) => i.id === r.id), `${s.id}: ${r.id}`).toBe(true);
    }
  });

  it('Q12: search abbreviations match the full words', () => {
    const all = relicData.items;
    expect(relicSearchTerms('crit')).toEqual(['crit', 'critical']);
    expect(relicSearchTerms('crit dmg')).toContain('critical damage');
    expect(relicSearchTerms('  ')).toEqual([]);
    const full = filterRelics(all, { text: 'critical' }).length;
    expect(full).toBeGreaterThan(0);
    expect(filterRelics(all, { text: 'crit' }).length).toBeGreaterThanOrEqual(full);
  });

  it('filters by slot, rarity, Chaos world, scope, kind and text', () => {
    const all = relicData.items;
    expect(filterRelics(all, { slot: 'weapon' })).toHaveLength(174);
    expect(filterRelics(all, { world: 'chaos_10' }).length).toBe(29); // The world's own pieces.
    const general = filterRelics(all, { world: 'general' });
    expect(general).toHaveLength(45); // Ten unassigned and 35 found in every world.
    expect(general.every((i) => !i.sortieOnly && (!(i.chaosWorlds ?? []).length || coversEveryChaosWorld(i)))).toBe(true);
    expect(filterRelics(all, { world: 'chaos_02' }).every((i) => i.chaosWorlds?.includes('chaos_02') && !isGeneralRelic(i))).toBe(true);
    expect(filterRelics(all, { scope: 'team' }).every((i) => i.lines.some((l) => l.scope === 'team'))).toBe(true);
    expect(filterRelics(all, { text: 'core disassembler' }).map((i) => i.id)).toEqual(['eq_ds05_002']);
    expect(filterRelics(all, { slot: 'armor', rarity: 'legend', kind: 'shield' }).every((i) => i.slot === 'armor' && i.rarity === 'legend')).toBe(true);
    expect(filterRelics(all, { text: 'zzz-no-such-relic' })).toEqual([]);
  });
});

describe('live season, Sortie flag and star labels (Stage 1, 2026-11-22)', () => {
  it('knows the live season and the 16 pieces it lists as new', () => {
    expect(relicData.meta.liveSeason).toBe('disaster_s05');
    const fresh = relicData.items.filter((i) => i.newInSeason === 'disaster_s05');
    expect(fresh.map((i) => i.id).sort()).toEqual(['eq_ds05_001', 'eq_ds05_002', 'eq_ds05_003', 'eq_ds05_004', 'eq_ds05_005', 'eq_ds05_006', 'eq_ds05_007', 'eq_ds05_008', 'eq_g05_001', 'eq_g05_002', 'eq_g05_003', 'eq_g05_004', 'eq_g05_005', 'eq_g05_006', 'eq_g05_007', 'eq_g05_008']);
    expect(fresh.every((i) => !i.sortieOnly)).toBe(true);
    expect(filterRelics(relicData.items, { newInSeason: LIVE_SEASON })).toHaveLength(16);
  });

  it('flags exactly the assault-table pieces as Sortie only and can hide them', () => {
    expect(relicData.items.filter((i) => i.sortieOnly).every((i) => i.table === 'assault')).toBe(true);
    expect(relicData.items.filter((i) => i.table === 'assault').every((i) => i.sortieOnly)).toBe(true);
    const shown = filterRelics(relicData.items, { hideSortie: true });
    expect(shown.some((i) => i.sortieOnly)).toBe(false);
    expect(shown.length + relicData.items.filter((i) => i.sortieOnly).length).toBe(553);
  });

  it('Joint Operation: 27 relic(multi) pieces (eq_mp_001-027), flagged jointOnly, no Chaos world, filed apart and kept out of the Chaos pool', () => {
    const joint = relicData.items.filter((i) => i.jointOnly);
    expect(joint).toHaveLength(27);
    expect(joint.every((i) => i.table === 'multi' && /^eq_mp_0\d\d$/.test(i.id) && !i.sortieOnly && !(i.chaosWorlds ?? []).length && i.newInSeason === null)).toBe(true);
    expect(relicData.items.filter((i) => i.table === 'multi')).toHaveLength(27);
    expect(joint.every((i) => relicCategoryLabels(i).join() === 'Joint Operation' && !isGeneralRelic(i))).toBe(true);
    expect(joint.every((i) => relicSourceBadge(i, 'all').text === 'Joint Operation')).toBe(true);
    expect(joint.every((i) => i.lines.length > 0 && i.icon)).toBe(true);
    const ids = new Set(joint.map((i) => i.id));
    expect(filterRelics(relicData.items, { onlyJoint: true })).toHaveLength(27);
    expect(filterRelics(relicData.items, { hideJoint: true }).some((i) => ids.has(i.id))).toBe(false);
    expect(filterRelics(relicData.items, { world: 'general' }).some((i) => ids.has(i.id))).toBe(false);
    expect(relicPool('all').some((i) => ids.has(i.id))).toBe(false);
    expect(relicPool(null).some((i) => ids.has(i.id))).toBe(false);
  });

  it('keeps the game drop tags (reward_tag) of the season pieces', () => {
    expect(item('eq_ds05_002').rewardTag).toEqual(['fgt', 'delang', 'ds05f']);
    expect(item('eq_g05_002').rewardTag).toEqual([]);
  });

  it('writes star grades out of 5', () => {
    expect(starLabel(3)).toBe('3/5');
  });
});

describe('relic pictures (2026-11-22)', () => {
  it('has a picture name for every piece', () => {
    expect(relicData.items.every((i) => /^relic_\d+(_\d+)?$/.test(i.icon))).toBe(true);
  });
});
