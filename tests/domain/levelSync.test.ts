import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState, effectiveState, prepareCharacter } from '@/domain/calc/stats';
import { parseHubCzn } from '@/domain/io/hubczn';

/**
 * 2026-10-25, checked against the game's Stats tab: Beryl at level 50 / Promotion 4 (no partner, Affinity 16) and
 * Rin synchronized (Protos Synchronization stage 4) showed numbers the app did not reproduce.
 */
const gd = bundledGameData();

describe('base stats by level and Promotion', () => {
  it("uses the game's table below level 60 (Beryl, level 50, Promotion 4: base 426 / 116 / 255)", () => {
    const st = { ...defaultCharacterState(gd, 'beryl'), level: 50, promotion: 4 };
    expect(prepareCharacter(gd, 'beryl', st).base).toEqual({ atk: 426, def: 116, hp: 255 });
  });
  it('guesses the lowest Promotion for the level when it is not known, and keeps level 60 as before', () => {
    const at50 = prepareCharacter(gd, 'beryl', { ...defaultCharacterState(gd, 'beryl'), level: 50 }).base;
    expect(at50).toEqual({ atk: 426, def: 116, hp: 255 });
    const at60 = prepareCharacter(gd, 'beryl', { ...defaultCharacterState(gd, 'beryl'), level: 60 }).base;
    expect(at60).toEqual({ atk: gd.characterById.beryl.baseStats!.atk, def: gd.characterById.beryl.baseStats!.def, hp: gd.characterById.beryl.baseStats!.hp });
  });
  it("the game's Stats tab for Beryl with Affinity 16 and no gear: base + Affinity", () => {
    const st = { ...defaultCharacterState(gd, 'beryl'), level: 50, promotion: 4, affection: { atk: 15, def: 5, hp: 15 } };
    const s = computeBuildStats(gd, prepareCharacter(gd, 'beryl', st), []);
    expect([s.screen.atk.total, s.screen.def.total, s.screen.hp.total]).toEqual([441, 121, 270]);
  });
});

describe('Protos Synchronization', () => {
  it('lifts level and Potentials to the stage (Rin: Crit nodes 0 -> 5, node 7 on), never lowers them', () => {
    const own = { ...defaultCharacterState(gd, 'rin'), level: 60, potentialLevels: { '5': 0, '6': 0, '7': 0 }, synchronized: true };
    const eff = effectiveState(gd, 'rin', own);
    expect(eff.level).toBe(60);
    expect(eff.potentialLevels).toMatchObject({ '5': 5, '6': 5, '7': 1 });
    const s = computeBuildStats(gd, prepareCharacter(gd, 'rin', own), []);
    expect(s.screen.critRate).toBeCloseTo(13, 5);
    expect(s.screen.critDmg).toBeCloseTo(137, 5);
    const notSynced = { ...own, synchronized: false };
    expect(effectiveState(gd, 'rin', notSynced)).toBe(notSynced);
    expect(effectiveState(gd, 'rin', { ...own, level: 20 }).level).toBe(55);
  });
  it('reads Promotion and Synchronization from account sync data', () => {
    const gid = gd.assets.characters.rin.gameId;
    const obj = { inventory: { piece_items: [] }, characters: { characters: [{ res_id: gid, exp: 720000, ascend: 5, limit_break: 0, partner_id: 0, synchro_time: 1772312781 }] } };
    const prog = parseHubCzn(gd, obj, 'now').characterProgress.rin;
    expect(prog.promotion).toBe(5);
    expect(prog.synchronized).toBe(true);
    const off = parseHubCzn(gd, { ...obj, characters: { characters: [{ ...obj.characters.characters[0], synchro_time: null }] } }, 'now').characterProgress.rin;
    expect(off.synchronized).toBe(false);
  });
});
