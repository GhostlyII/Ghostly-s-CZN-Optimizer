import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { recommendedPresets } from '@/domain/buildPresets';

const gd = bundledGameData();

describe("Blazebell's patch (2026-11-12)", () => {
  it('reads her from the game files: 5-star Justice Controller with the game base stats', () => {
    expect(gd.characterById.blazebell).toMatchObject({ name: 'Blazebell', rarity: 5, class: 'controller', attribute: 'justice', faction: 'Sileyma' });
    expect(gd.characterById.blazebell.baseStats).toMatchObject({ level: 60, atk: 419, def: 197, hp: 336, sources: ['game-files'] });
    expect(gd.assets.characters.blazebell?.gameId).toBe(30136);
    expect(gd.assets.characters.blazebell?.portrait).toBeTruthy();
    expect(gd.assets.characters.blazebell?.class).toBeTruthy();
  });

  it("takes her stat Potentials from the game (Defense and Health Proficiency), not Prydwen's page (Crit)", () => {
    const nodes = gd.characterById.blazebell.potentials.filter((p) => p.stat).map((p) => [p.rank, p.stat!.stat, p.stat!.max]);
    expect(nodes).toEqual([['5', 'defPct', 8], ['6', 'hpPct', 8]]);
  });

  it('reads her Potential 7 from the game: 300 DEF, a default-on stat goal', () => {
    const p7 = gd.gameTables!.potential7.blazebell;
    expect(p7.text).toContain('300 or higher');
    expect(p7.effects.map((e) => [e.check, e.threshold])).toEqual([['def', 300]]);
    expect(gd.statGoals.blazebell).toEqual([expect.objectContaining({ stat: 'def', min: 300, default: 'on' })]);
  });

  it("recommends the game's build: a Support build with Snowflake 4 + Tetra 2, HP% / HP% / DEF%", () => {
    const rec = recommendedPresets(gd.profilesByCharacter.blazebell);
    expect(rec.support?.id).toBe('blazebell--game');
    expect(rec.damage).toBeNull();
    const p = rec.support!;
    expect(p.setOptions[0].sets).toEqual([{ setId: 'snowflake-of-our-first-meeting', pieces: 4 }, { setId: 'tetras-authority', pieces: 2 }]);
    // The game's lists come with its first stat of each slot first; the math orders the sub-stats (DEF carries her shield).
    expect([p.mainStats.ideal, p.mainStats.desire, p.mainStats.imagination].map((m) => m?.tiers[0].stats[0])).toEqual(['hpPct', 'hpPct', 'defPct']);
    expect(p.substats?.tiers.map((t) => t.stats[0])).toEqual(['defFlat', 'defPct', 'egoRecovery']);
    expect(p.defaultObjective).toBe('shield');
    expect(gd.profilesByCharacter.blazebell.map((x) => x.source)).toEqual(['game-files']);
  });

  it('adds Vivian, her signature partner, with the passive values from the game', () => {
    const vivian = gd.partners.find((p) => p.id === 'vivian')!;
    expect(vivian).toMatchObject({ gameId: 30137, rarity: 5, class: 'controller' });
    expect(vivian.statBonuses).toEqual([{ stat: 'defPct', byLimitBreak: [16, 18, 20, 22, 24] }]);
    // Growth comes from the game tables; they are the same as Tiana's.
    const tiana = gd.partners.find((p) => p.id === 'tiana')!;
    expect(vivian.growth?.start).toEqual([0, 9, 1]);
    expect(vivian.growth).toEqual(tiana.growth);
    expect(vivian.passiveText?.[4]).toContain('+12% Critical Chance to Justice Attribute allies');
    expect(gd.assets.partners.vivian?.portrait).toBeTruthy();
  });

  it('adds the three released partners the app was missing, with game values, and restores Prydwen\'s top picks', () => {
    const sig = gd.partners.find((p) => p.id === 'sig')!;
    for (const [id, gameId, cls, char] of [['ruixiang', 30092, 'ranger', 'fei'], ['eunie', 30114, 'ranger', 'hilde'], ['licinia', 30116, 'striker', 'arabella']] as const) {
      const p = gd.partners.find((x) => x.id === id)!;
      expect(p, id).toMatchObject({ gameId, rarity: 5, class: cls });
      expect(p.statBonuses).toEqual([{ stat: 'atkPct', byLimitBreak: [16, 18, 20, 22, 24] }]);
      expect(p.growth, id).toEqual(sig.growth); // the same growth tables as Sig
      expect(p.passiveText, id).toHaveLength(5);
      expect(gd.assets.partners[id]?.portrait, id).toBeTruthy();
      expect(gd.partnerConditionals[id]?.length, id).toBe(1);
      const top = gd.partnerRecs[char].find((r) => r.source === 'prydwen-character-pages');
      expect(top, char).toMatchObject({ partnerId: id, rank: 1, ego: 4 });
    }
  });

  it("lists Prydwen's teams and her support roles; Sproot has no Blazebell data yet", () => {
    const mine = gd.teams.filter((t) => t.members.includes('blazebell')).map((t) => t.members.join('+'));
    expect(mine).toEqual(expect.arrayContaining(['haru+blazebell+narja', 'rossweisse+blazebell+mika']));
    expect(gd.supportCharacters).toContain('blazebell');
    expect(gd.damageDealers).not.toContain('blazebell');
    expect(gd.profilesByCharacter.blazebell.some((p) => p.source === 'sproot-sheet')).toBe(false);
  });
});
