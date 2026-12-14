import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { checkConstraints } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, finalStatsFromVec, prepareCharacter, relicVecWithoutSlot } from '@/domain/calc/stats';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, enabledConstraints, searchConstraints } from '@/domain/optimizer/prepare';
import { applyImport, planImport } from '@/domain/io/importer';
import { parseSaveData } from '@/domain/io/hubczn';
import { preCombatRelics, relicStats, saveLabel, sortSaves } from '@/domain/relics/saveData';
import { relicBaseStat, relicData } from '@/domain/relics/relics';
import { emptyAccount, zCharacterState } from '@/persistence/schema';
import type { CharacterState, SaveDataEntry } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const save = (id: string, favorite: number, score: number, relics: SaveDataEntry['relics']): SaveDataEntry => ({ id, name: '', score, favorite, locked: false, relics, slots: [] });
const item = (id: string) => relicData.items.find((i) => i.id === id)!;

describe('5.0.133 Save Data relics before combat', () => {
  it('counts the flat stat at the star grade and passive stat rows, not battle effects', () => {
    const corrupted = relicStats([{ id: 'eq_dll_009', star: 5 }]); // Corrupted Core: Unique accessory, "+15% Defense" (passive)
    expect(corrupted.stats).toEqual({ hpFlat: relicBaseStat('accessory', 'unique', 5).value, defPct: 15 });
    const helmet = relicStats([{ id: 'eq_nih_004', star: 3 }]); // Contaminated Helmet: Rare armor, +12% Defense, Max HP +6%
    expect(helmet.stats).toEqual({ defFlat: relicBaseStat('armor', 'rare', 3).value, defPct: 12, hpPct: 6 });
    // Verdant Day: "On odd turns, +8% Attack, +12% Defense" starts in battle: only its flat Health counts.
    expect(relicStats([{ id: 'eq_sec_011', star: 5 }]).stats).toEqual({ hpFlat: relicBaseStat('accessory', 'legend', 5).value });
    expect(relicStats([{ id: 'no-such-relic', star: 5 }]).stats).toEqual({});
    // 5.0.134: every stat effect without a condition counts (Verdant Shackles is stored as a battle buff but has none).
    expect(relicStats([{ id: 'eq_sec_013', star: 5 }]).stats).toEqual({ hpFlat: relicBaseStat('accessory', item('eq_sec_013').rarity, 5).value, atkPct: 12, defPct: 12 });
    // No condition id in the data, but the text sets one: Proof of Love ("When attacking ... +50% Crit Chance") and Sapient
    // Particle ("+25% Crit Chance against targets owning Shield") add only their flat stat.
    for (const id of ['eq_chr_ca_028', 'eq_sec_ca_019']) {
      const it = item(id);
      expect(relicStats([{ id, star: 5 }]).stats, id).toEqual({ [{ weapon: 'atkFlat', armor: 'defFlat', accessory: 'hpFlat' }[it.slot]]: relicBaseStat(it.slot, it.rarity, 5).value });
    }
    // Passive stat rows count even when the line goes on with a condition ("+10% Defense, and at the start of the next turn ...").
    expect(relicStats([{ id: 'eq_inv_ca_015', star: 5 }]).stats.defPct).toBe(10);
    expect(relicStats([{ id: 'eq_ds05_005', star: 5 }]).stats.hpPct).toBe(-10);
    // Every plain stat relic that counted before still counts.
    expect(relicStats([{ id: 'eq_p_inv_002', star: 5 }]).stats.critDmg).toBe(20);
    expect(relicStats([{ id: 'eq_chr_003', star: 5 }]).stats).toMatchObject({ atkPct: 10, critRate: -5 });
    // Effects for some cards only are not character stats: Fragment of Condensed Radiance (+50% Crit DMG to Bind Attack Cards).
    expect(relicStats([{ id: 'eq_g05_002', star: 5 }]).stats).toEqual({ atkFlat: relicBaseStat('weapon', item('eq_g05_002').rarity, 5).value });
    expect(helmet.parts.map((p) => p.name)).toEqual(['Contaminated Helmet', 'Contaminated Helmet', 'Contaminated Helmet']);
  });

  it('picks the save with favorite mark 1 first (then 2, then 3, then no mark), then the higher score; a pick, the hand-entered relics or none override it', () => {
    const a = save('a', 1, 90000, [{ id: 'eq_dll_009', star: 5 }]);
    const b = save('b', 3, 50000, [{ id: 'eq_nih_004', star: 5 }]);
    const c = save('c', 3, 60000, [{ id: 'eq_p_inv_002', star: 5 }]);
    expect(sortSaves([a, b, c]).map((s) => s.id)).toEqual(['a', 'c', 'b']);
    // 1 beats 2 beats 3, and a save with no mark comes last whatever its score
    const none = save('none', 0, 999999, []);
    const two = save('two', 2, 10, []);
    expect(sortSaves([none, b, two, a]).map((s) => s.id)).toEqual(['a', 'two', 'b', 'none']);
    expect(preCombatRelics({ saveData: [a, b, c] })).toMatchObject({ source: 'save', isDefault: true, save: { id: 'a' } });
    expect(preCombatRelics({ saveData: [a, b, c], saveDataPick: 'a' })).toMatchObject({ source: 'save', isDefault: false, save: { id: 'a' } });
    expect(preCombatRelics({ saveData: [a], saveDataPick: 'gone' })).toMatchObject({ source: 'save', isDefault: true, save: { id: 'a' } });
    expect(preCombatRelics({ saveData: [a], saveDataPick: 'none' })).toMatchObject({ source: 'none', relics: [] });
    const manual = [{ id: 'eq_nih_004', star: 4 }];
    expect(preCombatRelics({ saveData: [a], saveDataPick: 'manual', manualRelics: manual })).toMatchObject({ source: 'manual', relics: manual });
    expect(preCombatRelics({ manualRelics: manual })).toMatchObject({ source: 'manual', isDefault: true });
    expect(preCombatRelics({})).toMatchObject({ source: 'none' });
    expect(saveLabel({ ...a, name: 'Main' })).toBe('Main (90,000)');
    expect(saveLabel(a, 2)).toBe('Save 3 (90,000)');
  });

  it('adds the relics before combat and in combat, not to the game-screen column; Potential 7 goals see them', () => {
    const base: CharacterState = { ...defaultCharacterState(gd, 'nine'), baseStats: { atk: 400, def: 280, hp: 2000 } };
    const without = computeBuildStats(gd, prepareCharacter(gd, 'nine', base, settings), []);
    const withSave = computeBuildStats(gd, prepareCharacter(gd, 'nine', { ...base, saveData: [save('s', 3, 1, [{ id: 'eq_nih_004', star: 5 }])] }, settings), []);
    expect(withSave.screen.def.total).toBe(without.screen.def.total);
    expect(withSave.screenFinals.def).toBeGreaterThan(without.screenFinals.def);
    expect(withSave.finals.def).toBeGreaterThan(without.finals.def);
    expect(withSave.relics).toMatchObject({ kind: 'save', isDefault: true });
    expect(without.relics).toBeNull();
    expect(withSave.breakdown.def.map((l) => l.label)).toEqual(expect.arrayContaining(['Save Data relics %', 'Save Data relics flat']));
    const goals = enabledConstraints(defaultOptimizerConfig(gd, 'nine', gd.profilesByCharacter.nine?.[0] ?? null));
    const before = checkConstraints(without.finals, goals, without.screenFinals).details[0];
    const after = checkConstraints(withSave.finals, goals, withSave.screenFinals).details[0];
    expect(before).toMatchObject({ stat: 'def', min: 300, ok: false });
    expect(after.value).toBeGreaterThan(before.value);
  });

  it('the Relics compare estimate leaves the Save Data relics out (it adds the compared piece itself)', () => {
    const st: CharacterState = { ...defaultCharacterState(gd, 'nine'), saveData: [save('s', 3, 1, [{ id: 'eq_nih_004', star: 5 }])] };
    const p = prepareCharacter(gd, 'nine', st, settings);
    const plain = computeBuildStats(gd, prepareCharacter(gd, 'nine', defaultCharacterState(gd, 'nine'), settings), []);
    expect(finalStatsFromVec({ ...p, relicVec: relicVecWithoutSlot(st, 'armor') }, computeBuildStats(gd, p, []).gearVec).def).toBeCloseTo(plain.finals.def, 9);
    // A weapon comparison keeps the save's armor piece.
    expect(finalStatsFromVec({ ...p, relicVec: relicVecWithoutSlot(st, 'weapon') }, computeBuildStats(gd, p, []).gearVec).def).toBeGreaterThan(plain.finals.def);
  });

  it('optional goals (upper limits, for S) rank builds but are not search targets', () => {
    const cfg = defaultOptimizerConfig(gd, 'hugo', gd.profilesByCharacter.hugo[0]);
    expect(enabledConstraints(cfg).map((c) => [c.min, !!c.optional])).toEqual([[700, false], [1100, true]]);
    expect(searchConstraints(cfg).map((c) => c.min)).toEqual([700]);
    const req = buildSearchRequest(gd, 'hugo', undefined, settings, cfg, buildCandidatePool([], 'hugo', cfg.pool), 'r');
    expect(req.constraints.map((c) => c.min)).toEqual([700]);
  });

  it('reads Save Data from a sync snapshot and replaces a character\'s list on import; a pick that is gone falls back', () => {
    const snapshot = {
      capture_time: '2026-11-29T10:00:00',
      inventory: { piece_items: [] },
      characters: { characters: [{ res_id: 30047, exp: 0 }] },
      savedata: {
        saves: [
          { id: '501', char_res_id: 30047, name: 'Main', point: 66100, bookmark_slot: 3, lock: true, equip_datas: [{ res_id: 'eq_nih_004', star_grade: 5 }, { res_id: 'eq_dll_009' }] },
          { id: '502', char_res_id: 99999, point: 1, equip_datas: [] },
        ],
        slots: { '30047': { '1': '501', '3': '501' } },
      },
    };
    const parsed = parseSaveData(gd, snapshot.savedata)!;
    expect(Object.keys(parsed)).toEqual(['nine']);
    expect(parsed.nine[0]).toEqual({ id: '501', name: 'Main', score: 66100, favorite: 3, locked: true, relics: [{ id: 'eq_nih_004', star: 5 }, { id: 'eq_dll_009', star: 5 }], slots: [1, 3] });
    expect(parseSaveData(gd, undefined)).toBeUndefined();
    const account = emptyAccount();
    account.characters.nine = { ...defaultCharacterState(gd, 'nine'), saveData: [save('old', 1, 1, [])], saveDataPick: 'old' };
    const plan = planImport(gd, account, JSON.stringify(snapshot), 'snapshot.json');
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.saveData?.nine).toHaveLength(1);
    expect(plan.plan.messages.join(' ')).toMatch(/Save Data: 1 save for 1 character /);
    expect(plan.plan.saveDataComplete).toBe(false);
    const applied = applyImport(account, plan.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    expect(applied.summary.messages.join(' ')).toMatch(/default save counts again: Nine\./);
    const next = applied.account;
    expect(next.characters.nine.saveData?.map((s) => s.id)).toEqual(['501']);
    expect(next.characters.nine.saveDataPick).toBeNull();
    // A partial list (not complete) leaves other characters' saves alone; a complete one clears a character whose saves are all gone.
    const withOlga = { ...next, characters: { ...next.characters, olga: { ...defaultCharacterState(gd, 'olga'), saveData: [save('x', 0, 1, [])] } } };
    const partial = planImport(gd, withOlga, JSON.stringify(snapshot), 'snapshot.json');
    if (!partial.ok) throw new Error('plan');
    expect(applyImport(withOlga, partial.plan, { mode: 'merge', identical: 'skip', importEquipment: false }).account.characters.olga.saveData).toHaveLength(1);
    const complete = planImport(gd, withOlga, JSON.stringify({ ...snapshot, savedata: { ...snapshot.savedata, complete: true } }), 'snapshot.json');
    if (!complete.ok) throw new Error('plan');
    expect(applyImport(withOlga, complete.plan, { mode: 'merge', identical: 'skip', importEquipment: false }).account.characters.olga.saveData).toEqual([]);
  });

  it('saves the new fields in account data and still loads older files', () => {
    const st = zCharacterState.parse({ characterId: 'nine', saveData: [{ id: '1', relics: [{ id: 'eq_nih_004', star: 5 }] }], saveDataPick: 'manual', manualRelics: [{ id: 'eq_dll_009', star: 3 }] });
    expect(st.saveData?.[0]).toMatchObject({ id: '1', favorite: 0, locked: false, slots: [] });
    expect(st.manualRelics).toEqual([{ id: 'eq_dll_009', star: 3 }]);
    expect(zCharacterState.parse({ characterId: 'nine' }).saveData).toBeUndefined();
    expect(zCharacterState.safeParse({ characterId: 'nine', manualRelics: [{ id: 'x', star: 9 }] }).success).toBe(false);
    expect(item('eq_nih_004').slot).toBe('armor');
  });
});
