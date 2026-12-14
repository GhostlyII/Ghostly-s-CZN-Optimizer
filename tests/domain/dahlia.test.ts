import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { recommendedPresets } from '@/domain/buildPresets';
import { saveDataFocus } from '@/domain/relics/saveDataFocus';
import { relicData } from '@/domain/relics/relics';
import { suggestPartners } from '@/domain/calc/partnerInsights';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();

describe("Dahlia's patch (2026-12-01)", () => {
  it('reads her from the game files: 5-star Justice Hunter with the game base stats', () => {
    expect(gd.characterById.dahlia).toMatchObject({ name: 'Dahlia', rarity: 5, class: 'hunter', attribute: 'justice', faction: 'Xera Empire [Agent Management Bureau]', status: 'released' });
    expect(gd.characterById.dahlia.baseStats).toMatchObject({ level: 60, atk: 491, def: 155, hp: 329, sources: ['game-files'] });
    expect(gd.characterById.dahlia.level1Stats).toMatchObject({ atk: 170, def: 45, hp: 78 });
    expect(gd.characterById.dahlia.dataGaps).toBeUndefined();
    expect(gd.assets.characters.dahlia?.gameId).toBe(30138);
    expect(gd.assets.characters.dahlia?.portrait).toBeTruthy();
    expect(gd.assets.characters.dahlia?.class).toBeTruthy();
  });

  it('takes her Potentials from the game: Critical Chance at 5, Critical Damage at 6, and the node-7 wording', () => {
    const nodes = gd.characterById.dahlia.potentials.filter((p) => p.stat).map((p) => [p.rank, p.stat!.stat, p.stat!.max]);
    expect(nodes).toEqual([['5', 'critRate', 10], ['6', 'critDmg', 12]]);
    expect(gd.characterById.dahlia.potentials.map((p) => p.rank)).toEqual(['1', '2', '3', '3-1', '4', '5', '5-1', '5-2', '6', '7']);
    expect(gd.characterById.dahlia.egoManifest.map((e) => e.rank)).toEqual(['E1', 'E2', 'E3', 'E4', 'E5', 'E6']);
  });

  it('reads her Potential 7 from the game: Attack 600 is a default-on goal, 700 the optional upper limit', () => {
    const p7 = gd.gameTables!.potential7.dahlia;
    expect(p7.text).toContain('600 or higher');
    expect(p7.effects.map((e) => [e.check, e.threshold])).toEqual([['atk', 600], ['atk', 600]]);
    // threshold 600 (A rank); the +2% per 20 Attack step is full at 600 + 10 / 0.1 = 700 (S rank, optional)
    expect(gd.statGoals.dahlia).toEqual([expect.objectContaining({ stat: 'atk', min: 600, default: 'on' }), expect.objectContaining({ stat: 'atk', min: 700, default: 'off' })]);
  });

  it("her one build is the game's Equip Recommended build (Snowflake 4 + Black Wing 2); the guide's Veiled Radiance 4 build is gone (game round, 2026-12-05)", () => {
    const list = gd.profilesByCharacter.dahlia;
    expect(list.map((p) => p.source)).toEqual(['game-files']);
    const [game] = list;
    // Extra DMG is in the game's list and her Promise VOW / Blooming Energy hits are Extra Attacks (~70% at E0, 2026-12-05), so the math ranks it among her valuable sub-stats
    const order = game.substats!.tiers.flatMap((t) => t.stats);
    expect(order).toContain('extraDmg');
    expect(order.indexOf('extraDmg')).toBeLessThan(order.length - 1);
    expect(game.substats!.tiers.at(-1)!.stats).not.toEqual(['extraDmg']);
    expect(game.role).toBe('dps-atk');
    expect(game.setOptions[0].sets).toEqual([{ setId: 'snowflake-of-our-first-meeting', pieces: 4 }, { setId: 'black-wing', pieces: 2 }]);
    expect(recommendedPresets(list).damage?.id).toBe(game.id);
    // the app's estimate: Veiled Radiance 4 is 0.8 of her damage (as Rossweisse's), Snowflake 4 is 0.6
    expect(gd.characterFocus.dahlia.setShares['veiled-radiance']).toBe(0.8);
    expect(gd.gameTables!.growthGuide.dahlia.validSubCount).toBe(24);
    // her Potential 7 goal stays the game's 600 (Prydwen says 700; 700 stays the optional upper limit)
    expect(gd.statGoals.dahlia.map((g) => [g.min, g.default])).toEqual([[600, 'on'], [700, 'off']]);
  });

  it("lists the game's Shavrakhar party first, then Prydwen's two Dahlia teams (T0.5, the same party, and T1)", () => {
    const mine = gd.teams.filter((t) => t.members.includes('dahlia'));
    expect(mine.map((t) => [t.source, t.tier, t.members.join()])).toEqual([
      ['game-teams', null, 'rossweisse,blazebell,dahlia'],
      ['prydwen-teams', 'T0.5', 'rossweisse,blazebell,dahlia'],
      ['prydwen-teams', 'T1', 'dahlia,blazebell,mika'],
    ]);
  });

  it('is a damage dealer (team tier 1) with an app estimate that preserves her set assumptions', () => {
    expect(gd.damageDealers).toContain('dahlia');
    expect(gd.supportCharacters).not.toContain('dahlia');
    // her set shares stay as they were; the note now explains the Extra Attack share (2026-12-05)
    expect(gd.characterFocus.dahlia.setShares).toEqual({ 'veiled-radiance': 0.8, 'snowflake-of-our-first-meeting': 0.6, 'cursed-corpse': 1 });
    expect(gd.characterFocus.dahlia.estimate).toMatch(/Promise VOW.*Blooming Energy.*Promise LUV.*~70% Extra at E0 \(2026-12-05.*E1.*360%.*E4/);
    expect(gd.characterFocus.dahlia.estimate).not.toMatch(/Vribbels|Prydwen|Sproot/i);
    expect(gd.characterFocus.dahlia).toMatchObject({ extraAttack: 0.7, dot: 0, setShares: { 'snowflake-of-our-first-meeting': 0.6, 'cursed-corpse': 1 } });
    expect(gd.kits.dahlia).toBeTruthy();
  });

  it("takes her Save Data focus from the game: the Promise LUV card", () => {
    const rows = relicData.saveData.filter((s) => String(s.characterId) === '30138' || s.id.startsWith('ds05_02_'));
    expect(rows.filter((s) => s.id.startsWith('entity_30138_')).map((s) => s.id).sort()).toEqual(['entity_30138_1', 'entity_30138_2', 'entity_30138_3', 'entity_30138_4']);
    expect(rows.filter((s) => s.type === 'GOODS').map((s) => s.title)).toEqual(['[Promise LUV]-specialized Save Data']);
    const focus = saveDataFocus('dahlia');
    expect(focus.cards.map((c) => c.name)).toEqual(['Promise LUV']);
    expect(focus.unmatched).toEqual([]);
  });

  it("adds Edelyn, her signature partner, with the passive values from the game; her conditional effects stay uncounted", () => {
    const edelyn = gd.partners.find((p) => p.id === 'edelyn')!;
    expect(edelyn).toMatchObject({ gameId: 30139, rarity: 5, class: 'hunter', sources: ['game-files'] });
    expect(edelyn.statBonuses).toEqual([{ stat: 'atkPct', byLimitBreak: [16, 18, 20, 22, 24] }]);
    expect(edelyn.passive.values).toEqual({ 'ATK%': [16, 18, 20, 22, 24], 'CRate%': [10, 13, 15, 17, 20], 'CDmg%': [5, 7, 8, 9, 10] });
    expect(edelyn.ego).toMatchObject({ name: 'Precise Support', cost: 2 });
    // Growth comes from the game tables; they are the same as Sig's.
    const sig = gd.partners.find((p) => p.id === 'sig')!;
    expect(edelyn.growth?.start).toEqual([27, 0, 1]);
    expect(edelyn.growth).toEqual(sig.growth);
    expect(edelyn.passiveText).toHaveLength(5);
    expect(edelyn.passiveText?.[4]).toContain('+20% Critical Chance to the assigned Combatant');
    expect(gd.assets.partners.edelyn?.portrait).toBeTruthy();
    expect(gd.partnerConditionals.edelyn).toBeUndefined();
    // the signature link is the game's, marked as such
    const game = gd.partnerRecs.dahlia.find((r) => r.source === 'game-files')!;
    expect(game).toMatchObject({ partnerId: 'edelyn', kind: 'signature' });
    // Prydwen's ranking (2026-12-03): Edelyn E4, Edelyn E0, Serithea E4, Janet E0, Serithea E0, Yuri E4
    const pry = gd.partnerRecs.dahlia.filter((r) => r.source === 'prydwen-character-pages');
    expect(pry.map((r) => [r.partnerId, r.ego])).toEqual([['edelyn', 4], ['edelyn', 0], ['serithea', 4], ['janet', 0], ['serithea', 0], ['yuri', 4]]);
    // no Sproot class-standard pick: the rest is the game's own signature link
    expect(gd.partnerRecs.dahlia.filter((r) => r.source !== 'prydwen-character-pages').every((r) => r.source === 'game-files' && r.partnerId === 'edelyn')).toBe(true);
  });

  it('the roster partner suggestion gives Edelyn to an owned Dahlia, and she leads teams only after Rossweisse (tier 1)', () => {
    const account = emptyAccount();
    account.characters.dahlia = { ...defaultCharacterState(gd, 'dahlia'), owned: true };
    account.partners.push({ id: 'p-edelyn', partnerId: 'edelyn', level: 1, ascend: 0, limitBreak: 0, locked: false, notes: '', createdAt: '2026-12-01T00:00:00.000Z' } as (typeof account.partners)[number]);
    const s = suggestPartners(gd, account).find((x) => x.characterId === 'dahlia')!;
    expect(s.instance?.partnerId).toBe('edelyn');
    expect(gd.mainDpsTier.dahlia).toBe(1);
    expect(gd.mainDpsTier.rossweisse).toBe(0);
  });
});
