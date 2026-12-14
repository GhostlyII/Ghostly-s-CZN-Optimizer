import { describe, expect, it } from 'vitest';
import { BUNDLED_RAW, buildGameData, bundledGameData, resolveSetId } from '@/domain/gameData';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('bundled game data', () => {
  const gd = bundledGameData();

  it('loads without validation errors', () => {
    const { errors } = buildGameData(BUNDLED_RAW);
    expect(errors).toEqual([]);
  });

  it('has the verified structure: 6 slots, 3 rarities, 22 sets, 41 released characters', () => {
    expect(gd.slots.map((s) => s.numeral)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI']);
    expect(gd.rarities.map((r) => [r.id, r.maxLevel, r.startingSubstats])).toEqual([
      ['uncommon', 3, 1],
      ['rare', 4, 2],
      ['legendary', 5, 3],
    ]);
    expect(gd.sets).toHaveLength(22);
    expect(gd.characters).toHaveLength(41);
    expect(gd.characters.every((c) => c.status === 'released')).toBe(true);
  });

  it('fixes the main stat of slots I-III and allows the published options on IV-VI', () => {
    expect(gd.slotById.shock.mainStats).toEqual(['atkFlat']);
    expect(gd.slotById.suppression.mainStats).toEqual(['defFlat']);
    expect(gd.slotById.denial.mainStats).toEqual(['hpFlat']);
    expect(gd.slotById.ideal.mainStats.sort()).toEqual(['atkPct', 'critDmg', 'critRate', 'hpPct']);
    expect(gd.slotById.imagination.mainStats.sort()).toEqual(['atkPct', 'defPct', 'egoRecovery', 'hpPct']);
    expect(gd.slotById.desire.mainStats).toContain('voidDmg');
    expect(gd.slotById.desire.mainStats).not.toContain('defPct');
  });

  it('includes the latest released character (Blazebell, 2026-11-12) and excludes unreleased ones', () => {
    expect(gd.characterById.anika?.rarity).toBe(4);
    expect(gd.characterById.anika?.attribute).toBe('order');
    expect(gd.characterById.rossweisse).toMatchObject({ rarity: 5, class: 'striker', attribute: 'justice', status: 'released' });
    // The game's own base stats (czn.gg has not published hers yet).
    expect(gd.characterById.rossweisse.baseStats).toMatchObject({ atk: 467, def: 155, hp: 376, sources: ['game-files'] });
    expect(gd.characterById.blazebell).toMatchObject({ rarity: 5, class: 'controller', attribute: 'justice', status: 'released' });
    expect(gd.characterById.blazebell.baseStats).toMatchObject({ atk: 419, def: 197, hp: 336, sources: ['game-files'] });
  });

  it('gives every character at least one sourced build profile', () => {
    for (const c of gd.characters) {
      const profiles = gd.profilesByCharacter[c.id] ?? [];
      expect(profiles.length, c.id).toBeGreaterThan(0);
      for (const p of profiles) expect(gd.sourceById[p.source], p.id).toBeDefined();
    }
  });

  it("the game's own Equip Recommended build is the only built-in profile of every character (game round, 2026-12-05)", () => {
    for (const c of gd.characters) expect(gd.profilesByCharacter[c.id].map((p) => p.source), c.id).toEqual(['game-files']);
    const olga = gd.profilesByCharacter.olga.at(-1)!;
    expect(olga.setOptions[0].sets).toEqual([{ setId: 'sanguine-thorn', pieces: 4 }, { setId: 'executioners-tool', pieces: 2 }]);
    expect(olga.mainStats.desire?.tiers[0].stats).toEqual(['instinctDmg', 'atkPct']);
    // the game lists the stats as a pool; the math orders them (the same five stats, DoT DMG first for her 79% DoT share)
    expect(olga.substats?.tiers.flatMap((t) => t.stats).sort()).toEqual(['atkFlat', 'atkPct', 'critDmg', 'critRate', 'dotDmg']);
    expect(olga.substats?.tiers[0].stats).toEqual(['dotDmg']);
    expect(olga.role).toBe('dps-atk');
  });

  it('has level-1 and level-60 base stats for every character from czn.gg, with disagreements flagged', () => {
    expect(gd.characters.filter((c) => !c.baseStats || !c.level1Stats).map((c) => c.id)).toEqual([]);
    // Blazebell (2026-11-12), Rossweisse (2026-10-21) and Dahlia (2026-12-01) are not in our czn.gg extract: game files only. Remove them here once it lists them.
    expect(gd.characters.filter((c) => !c.baseStats!.sources.includes('czngg')).map((c) => c.id)).toEqual(['blazebell', 'dahlia', 'rossweisse']);
    expect(gd.characters.filter((c) => c.baseStats!.confidence === 'estimate').map((c) => c.id)).toEqual([]);
    // Formerly estimated from the Archive (Lv 1 / Lv 62); now czn.gg's published level-60 values.
    expect(gd.characterById.anika.baseStats).toMatchObject({ atk: 405, def: 163, hp: 381, sources: ['czngg', 'game-files'] });
    expect(gd.characterById.hilde.baseStats).toMatchObject({ atk: 515, def: 141, hp: 317, sources: ['czngg', 'game-files'] });
    // czn.gg's level 1 equals every in-game Archive screen.
    for (const id of ['olga', 'arabella', 'hilde', 'fei', 'anika', 'magna']) {
      const c = gd.characterById[id];
      expect(c.level1Stats?.sources).toEqual(expect.arrayContaining(['game-screens', 'czngg']));
      expect(c.level1Stats?.confidence).toBe('verified');
    }
    // Prydwen differs for Cassius and Mika; the game's own tables (2026-10-17) side with czn.gg, so every
    // character's level-60 stats are verified by the game files. Prydwen's other numbers stay listed.
    expect(gd.characters.filter((c) => c.baseStats!.confidence !== 'verified').map((c) => c.id)).toEqual(['blazebell', 'dahlia', 'rossweisse']);
    expect(gd.characters.filter((c) => !c.baseStats!.sources.includes('game-files')).map((c) => c.id)).toEqual([]);
    expect(gd.characterById.cassius.baseStats).toMatchObject({ atk: 392, def: 186, hp: 313, confidence: 'verified' });
    expect(gd.characterById.cassius.dataGaps?.join(' ')).toContain('prydwen-character-pages lists ATK 423, DEF 186, HP 338');
  });

  it('carries the in-game Archive and screen values exactly', () => {
    // Olga measured on the Details page: no partner 467/176/377 minus Affinity Lv 23 (+24/+7/+21).
    expect(gd.characterById.olga.baseStats).toMatchObject({ level: 60, atk: 443, def: 169, hp: 356, confidence: 'verified' });
    expect(gd.characterById.hilde.archiveStats?.max).toMatchObject({ level: 62, atk: 533, def: 147, hp: 331, critRate: 13, critDmg: 137 });
    // Archive Max Growth includes Potential: 3% + 10% crit, 125% + 12% crit damage.
    for (const id of ['olga', 'arabella', 'hilde', 'fei', 'anika']) {
      const p = gd.characterById[id].potentials.filter((x) => x.stat).map((x) => [x.stat!.stat, x.stat!.max]);
      expect(p).toEqual([['critRate', 10], ['critDmg', 12]]);
    }
    // Cross-check: Olga's level curve applied to Magna's Archive values lands within 1% of Prydwen's level-60 base.
    const m = gd.characterById.magna;
    const est = 135 + (419 - 135) * ((443 - 150) / (459 - 150));
    expect(Math.abs(est - m.baseStats!.atk) / m.baseStats!.atk).toBeLessThan(0.01);
    // The same curve on the four Archive-only characters lands within 1% of czn.gg's published values.
    const olga = gd.characterById.olga;
    for (const id of ['arabella', 'hilde', 'fei', 'anika']) {
      const c = gd.characterById[id];
      for (const k of ['atk', 'def', 'hp'] as const) {
        const frac = (olga.baseStats![k] - olga.archiveStats!.level1[k]) / (olga.archiveStats!.max[k] - olga.archiveStats!.level1[k]);
        const e = c.archiveStats!.level1[k] + (c.archiveStats!.max[k] - c.archiveStats!.level1[k]) * frac;
        expect(Math.abs(e - c.baseStats![k]) / c.baseStats![k]).toBeLessThan(0.01);
      }
    }
  });

  it('resolves set aliases used by the community', () => {
    expect(resolveSetId(gd, 'Conquerer\'s Aspect')).toBe('conquerors-aspect');
    expect(resolveSetId(gd, 'Blackwing')).toBe('black-wing');
    expect(resolveSetId(gd, 'Executioners')).toBe('executioners-tool');
    expect(resolveSetId(gd, 'Scrab')).toBe('seths-scarab');
    expect(resolveSetId(gd, 'no such set')).toBeNull();
  });

  it("keeps the game's Desire main stats for Renoa (the guides' disagreeing builds are gone)", () => {
    const renoa = gd.profilesByCharacter.renoa;
    expect(renoa.map((p) => p.source)).toEqual(['game-files']);
    expect(renoa[0].mainStats.desire?.tiers[0].stats).toContain('voidDmg');
  });
});

describe('game data validation catches bad data', () => {
  it('rejects a profile that references an unknown set', () => {
    const raw = clone(BUNDLED_RAW) as typeof BUNDLED_RAW & { profiles: { profiles: unknown[] } };
    const extra = clone(bundledGameData().profiles[0]) as unknown as { id: string; setOptions: { sets: { setId: string }[] }[] };
    extra.id = 'x--bad-set';
    extra.setOptions[0].sets[0].setId = 'not-a-set';
    raw.profiles.profiles.push(extra);
    const { data, errors } = buildGameData(raw);
    expect(data).toBeNull();
    expect(errors.join('\n')).toMatch(/unknown set not-a-set/);
  });

  it('rejects duplicate character ids', () => {
    const raw = clone(BUNDLED_RAW) as typeof BUNDLED_RAW & { characters: { characters: unknown[] } };
    raw.characters.characters.push(raw.characters.characters[0]);
    const { errors } = buildGameData(raw);
    expect(errors.join('\n')).toMatch(/duplicate id/);
  });

  it('rejects missing required fields', () => {
    const raw = clone(BUNDLED_RAW) as typeof BUNDLED_RAW & { sets: { sets: Record<string, unknown>[] } };
    delete raw.sets.sets[0].pieces;
    const { data, errors } = buildGameData(raw);
    expect(data).toBeNull();
    expect(errors.some((e) => e.startsWith('sets.json'))).toBe(true);
  });

  it('rejects a recommended main stat that the slot cannot roll', () => {
    const raw = clone(BUNDLED_RAW) as typeof BUNDLED_RAW & { profiles: { profiles: unknown[] } };
    const p = clone(bundledGameData().profiles.find((x) => x.mainStats.desire)!);
    p.id = 'x--bad-main';
    p.mainStats.desire!.tiers[0].stats = ['defPct'];
    raw.profiles.profiles.push(p);
    const { errors } = buildGameData(raw);
    expect(errors.join('\n')).toMatch(/cannot roll/);
  });

  it('applies a valid override and refuses an invalid one', () => {
    const gd = bundledGameData();
    const renamed = { ...gd.characterById.renoa, name: 'Renoa (override test)' };
    const ok = buildGameData(BUNDLED_RAW, { kind: 'czno-gamedata-override', version: 1, characters: [renamed] });
    expect(ok.errors).toEqual([]);
    expect(ok.data?.characterById.renoa.name).toBe('Renoa (override test)');
    expect(ok.data?.override.active).toBe(true);

    const badProfile = { ...gd.profiles[0], id: 'x-bad', characterId: 'nobody' };
    const bad = buildGameData(BUNDLED_RAW, { kind: 'czno-gamedata-override', version: 1, profiles: [badProfile] });
    expect(bad.data).toBeNull();
  });
});
