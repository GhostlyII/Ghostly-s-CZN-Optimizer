import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, enemyDebuffs, judgeRelic, MAX_ALTERNATIVES, relicPickSplit, relicPool, type AdvisorCharacter, type RelicVerdict } from '@/domain/relics/advisor';
import { relicPickIdsByPiece } from '@/domain/relics/rosterPicks';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { relicData, type RelicItem } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';

// 5.0.138 Phase 1.7: a slot without a regular pick gets a marked fallback; alternatives are only acceptable picks, at most 5.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const validOf = (id: string) => gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null;
const who = (id: string, role: string): AdvisorCharacter => advisorCharacter(id, validOf(id), role)!;
const POOL = relicPool(null);
const armorOf = (c: AdvisorCharacter, pool: RelicItem[]) => adviseRelics(c, { pool }).find((s) => s.slot === 'armor')!;

/** An armor piece that inflicts Vulnerable on all enemies at the start of the turn (no stat, no effect numbers). */
const debuff: RelicItem = {
  ...relic('eq_pub_020'),
  id: 'test_debuff_armor',
  name: 'Test Debuff Armor',
  slot: 'armor',
  cardFilters: [],
  stackTalents: [],
  // The effect applies the game's Vulnerable status (cs00_0002) to all enemies: the debuff is read from this data, not from the text.
  effects: [{ kind: 'status', eff: 'CS_SET_ADD_IGNORE_COND', value: 2, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_ALL_ENEMY', status: 'cs00_0002' }],
  lines: [{ text: 'At the start of the turn, 2 Vulnerable to all enemies', scope: 'self', kinds: ['status'], keywords: ['vulnerable'], structuredTargets: [] }],
};
const REPENTANCE = relic('eq_ds05_004'); // "At the end of the turn, 2 Vulnerable to all enemies that have Shield (1 time per battle)"
const MASK = relic('eq_p_sec_007'); // "Increase Damage Amount by 35% against targets in a Vulnerable state" (requires the status, applies none)
const survival = relic('eq_pub_022'); // Survivor's Hood: "At the start of battle, gain 140% Fixed Shield"

describe('fallback picks', () => {
  it('a damage dealer with no damage armor gets a marked survival fallback, with its line', () => {
    const anika = who('anika', 'dps-atk');
    const slot = armorOf(anika, [survival, relic('eq_pub_020')]);
    expect(slot.pick?.item.id).toBeTruthy();
    expect(slot.pick?.fallback).toBe('survival');
    expect(slot.pick?.fallbackChip).toBe('Utility pick');
    expect(slot.pick?.fallbackNote).toBe("Nothing in this pool adds to Anika's damage; this piece keeps Anika standing.");
    expect(slot.noGoodFit).toBe(false);
  });

  it('a piece that applies Vulnerable to enemies is the tier-1 fallback and beats a survival piece', () => {
    const anika = who('anika', 'dps-atk');
    // 5.0.139: the fit is "Fits" with `noEstimate: 'debuff'` (it was "unknown"), but gain 0 never makes it a regular pick (the owner's rule): it stays the marked fallback.
    const v = judgeRelic(debuff, anika);
    expect(v.fit).toBe('fits');
    expect(v.noEstimate).toBe('debuff');
    expect(v.reasons[0]).toMatch(/^Applies Vulnerable \(enemies take more damage\); the hit estimate does not count it, so it ranks after pieces that add to every hit\.$/);
    const slot = armorOf(anika, [survival, debuff]);
    expect(slot.pick?.item.id).toBe(debuff.id);
    expect(slot.pick?.fallback).toBe('indirect');
    expect(slot.pick?.fallbackChip).toBe('Utility pick');
    expect(slot.pick?.fallbackNote).toBe("Nothing in this pool adds to Anika's damage directly; this piece applies Vulnerable to enemies, which can help.");
    // the next fallback of the same tier list is marked too; here only the debuff piece is tier 1, so the survival piece is not listed
    expect(slot.alternatives).toEqual([]);
  });

  it('a support gets the "Fallback" chip, and a regular pick is never marked', () => {
    const mika = who('mika', 'support');
    const slot = armorOf(mika, [debuff]);
    expect(slot.pick?.fallback).toBe('indirect');
    expect(slot.pick?.fallbackChip).toBe('Fallback');
    expect(slot.pick?.fallbackNote).toContain("Nothing in this pool matches Mika's support job");
    const weapon = adviseRelics(who('anika', 'dps-atk'), { pool: [relic('eq_pub_038')] }).find((s) => s.slot === 'weapon')!;
    expect(weapon.pick?.fit).toBe('fits');
    expect(weapon.pick?.fallback).toBeUndefined();
    expect(weapon.pick?.fallbackChip).toBeUndefined();
  });

  it('cards that can never trigger and card-limit "no" pieces are never fallbacks, even with a Shield line', () => {
    // RFS-17 for a kit without 0-cost Attack cards cannot trigger; a Shield line added to it must not make it a survival fallback.
    const rfs = relic('eq_pub_003');
    const withShield: RelicItem = { ...rfs, id: 'test_rfs_shield', lines: [...rfs.lines, { text: 'At the start of the turn, gain 40% Fixed Shield', scope: 'self', kinds: ['shield'], keywords: [], structuredTargets: [] }] };
    const renoa = who('renoa', 'dps-atk');
    expect(judgeRelic(withShield, renoa).gain?.neverTriggers).toBeTruthy();
    for (const pool of [[rfs], [withShield]]) {
      const slot = adviseRelics(renoa, { pool }).find((s) => s.slot === 'weapon')!;
      expect(slot.pick).toBeNull();
      expect(slot.noGoodFit).toBe(true);
    }
  });

  it('the note keeps the line\'s own condition and frequency (Shield of Repentance)', () => {
    const anika = who('anika', 'dps-atk');
    const slot = armorOf(anika, [REPENTANCE]);
    expect(slot.pick?.fallback).toBe('indirect');
    expect(slot.pick?.fallbackNote).toBe("Nothing in this pool adds to Anika's damage directly; this piece applies Vulnerable to enemies that have Shield (once per battle), which can help.");
  });

  it('a line that only REQUIRES a status on the target is situational damage, not an applier (Mask of Flames)', () => {
    expect(enemyDebuffs(MASK).names).toEqual([]);
    expect(enemyDebuffs(REPENTANCE).names).toEqual(['Vulnerable']);
    const slot = armorOf(who('anika', 'dps-atk'), [MASK]);
    expect(slot.pick?.fallback).toBe('indirect');
    // 5.0.139 (changed pin): the piece is now "Fits if met" with an if-met number, so the fallback note names the condition and the number
    // instead of the generic "depends on the enemy" sentence. It still is not an applier.
    expect(slot.pick?.fit).toBe('if');
    expect(slot.pick?.fallbackNote).toMatch(/^Nothing in this pool adds to Anika's damage in every fight; this relic adds about \d+(\.\d)?% more damage against targets in a Vulnerable state\.$/);
    expect(slot.pick?.fallbackNote).not.toMatch(/applies/);
    // 5.0.139 (changed pin): a "Fits if met" piece with an if-met number (Mask of Flames) now goes before an applier without one; the applier
    // is still the fallback when no piece has a number (the Repentance-only test above), and a number-less 'if' piece does not outrank it.
    const both = armorOf(who('anika', 'dps-atk'), [MASK, REPENTANCE]);
    expect(both.pick?.item.id).toBe(MASK.id);
    expect(both.alternatives.map((a) => a.item.id)).not.toContain(REPENTANCE.id); // alternatives never hold a "Fits if met" piece
  });

  it('survival lines: "+20% Damage, 1 Damage Reduction" stays a damage line; a shield on the ENEMY is never survival', () => {
    const anika = who('anika', 'dps-atk');
    const gauntlets = relic('eq_chr_014'); // "+20% Damage, 1 Damage Reduction"
    expect(judgeRelic(gauntlets, anika).lines[0].reason).not.toMatch(/^Keeps/);
    for (const id of ['eq_p_dll_002', 'eq_ds05_002', 'eq_p_dll_001']) {
      // Radiant Orb, Core Disassembler, Cavalry of Lightning: lines about shields on targets
      const item = relic(id);
      const slot = adviseRelics(anika, { pool: [item] }).find((s) => s.slot === item.slot)!;
      expect(slot.pick?.fallback ?? 'none', item.name).not.toBe('survival');
      expect(judgeRelic(item, anika).lines.every((l) => !/^Keeps/.test(l.reason)), item.name).toBe(true);
    }
    // A pure "gain 2 Damage Reduction" line is still survival-only
    expect(judgeRelic(relic('eq_g05_005'), anika).fit).toBe('no');
  });

  it('a no-stack piece another combatant has still leaves a pick, and the box list keeps it', () => {
    const adel = who('adelheid', 'support');
    const hammer = relic('eq_ds05_001');
    // 1.0: Runic Hammer (+20% Crit DMG to Unique cards, cannot stack) is no longer a support's default pick (an always-on team Attack piece outranks it), so this runs on a small pool where it leads.
    const ALL = relicData.items; // 2026-12-12: the Branch pieces are Swamp-only now, not in the default pool
    const POOL_H = [hammer, ...ALL.filter((i) => i.slot === 'weapon' && i.name === 'Branch of the Sacred Tree'), ...ALL.filter((i) => i.slot === 'weapon' && i.name === 'Branch of Eternity')];
    const free = adviseRelics(adel, { pool: POOL_H }).find((s) => s.slot === 'weapon')!;
    expect(free.pick!.item.id).toBe(hammer.id);
    expect(free.alternatives.length).toBeGreaterThan(0);
    const taken = adviseRelics(adel, { pool: POOL_H, taken: new Set([hammer.id]) }).find((s) => s.slot === 'weapon')!;
    expect(taken.pick).not.toBeNull();
    expect(taken.pick!.item.id).not.toBe(hammer.id);
    expect(taken.held.map((v) => v.item.id)).toEqual([hammer.id]);
    // the taken piece takes none of the alternative places: the list is the next usable pieces
    expect(taken.alternatives.some((a) => a.item.id === hammer.id)).toBe(false);
    const rest = free.alternatives.filter((a) => a.item.id !== taken.pick!.item.id);
    expect(taken.alternatives.slice(0, rest.length).map((a) => a.item.id)).toEqual(rest.map((a) => a.item.id));
  });
});

// 5.0.144: with the rip's world data and the 69 pieces found in every Chaos world (General), the real default pool (Chaos 10 + General) has a regular pick in
// every slot of every character, so it produces no fallback at all. The fallback rules are tested on a deliberately small pool: the pieces new in the live season only.
const LIMITED = relicData.items.filter((i) => i.newInSeason === 'disaster_s05');

describe('alternatives: top 5, only acceptable pieces', () => {
  it('the real default pool now has no fallback slot (it is why the fallback tests use a limited pool)', () => {
    let slots = 0;
    for (const id of Object.keys(allCharacterPlay())) {
      const c = advisorCharacter(id, validOf(id), buildRoleOf(gd, null, id))!;
      slots += adviseRelics(c, { pool: POOL }).filter((s) => s.pick?.fallback).length;
    }
    expect(slots).toBe(0);
    expect(relicPickSplit(validOf, { pool: POOL }, (id) => buildRoleOf(gd, null, id)).fallbacks.size).toBe(0);
  });

  const accepted = (v: RelicVerdict, c: AdvisorCharacter) => v.fit === 'fits' || v.fit === 'partial' || (c.isSupport && v.fit === 'team') || (c.role === 'dps' && v.fit === 'unknown' && (v.gain?.gain ?? 0) >= 0.05);

  it('over every character, the default pool (5 alternatives) and the limited pool (fallbacks): at most 5, none that do not fit, fallback lists stay in their tier', () => {
    let max = 0;
    let fallbackSlots = 0;
    let checked = 0;
    for (const id of Object.keys(allCharacterPlay())) {
      const c = advisorCharacter(id, validOf(id), buildRoleOf(gd, null, id))!;
      for (const s of [...adviseRelics(c, { pool: POOL }), ...adviseRelics(c, { pool: LIMITED })]) {
        max = Math.max(max, s.alternatives.length);
        expect(s.alternatives.length, `${c.name} ${s.slot}`).toBeLessThanOrEqual(MAX_ALTERNATIVES);
        if (s.pick?.fallback) {
          fallbackSlots++;
          // a fallback is never a piece that cannot trigger or a card-limit "no"
          expect(s.pick.gain?.neverTriggers ?? null, `${c.name} ${s.slot}`).toBeNull();
          expect(s.pick.fit === 'no' && s.pick.lines.some((l) => l.fit === 'no' && l.rule !== 'role'), `${c.name} ${s.slot}`).toBe(false);
          for (const a of s.alternatives) {
            expect(a.fit === 'no' && a.lines.some((l) => l.fit === 'no' && l.rule !== 'role'), `${c.name} ${s.slot} ${a.item.name}`).toBe(false);
            expect(a.fallback, `${c.name} ${s.slot} ${a.item.name}`).toBe(s.pick.fallback);
            expect(a.gain?.neverTriggers ?? null).toBeNull();
          }
        } else {
          for (const a of s.alternatives) {
            checked++;
            expect(a.fit, `${c.name} ${s.slot} ${a.item.name}`).not.toBe('no');
            expect(accepted(a, c), `${c.name} ${s.slot} ${a.item.name}`).toBe(true);
          }
        }
      }
    }
    expect(max).toBe(MAX_ALTERNATIVES);
    expect(checked).toBeGreaterThan(50);
    expect(fallbackSlots).toBeGreaterThan(0);
  });

  it('"Suggested for" lists regular picks only; fallbacks are kept apart, and the roster filter ignores them', () => {
    const { picks, fallbacks } = relicPickSplit(validOf, { pool: LIMITED }, (id) => buildRoleOf(gd, null, id));
    expect(fallbacks.size).toBeGreaterThan(0);
    const ids = relicPickIdsByPiece(validOf, { pool: LIMITED }, (id) => buildRoleOf(gd, null, id));
    const nameOf = (id: string) => allCharacterPlay()[id].name;
    for (const [piece, names] of fallbacks) {
      expect(names.every((n) => !/\(/.test(n))).toBe(true);
      // none of the fallback names is also listed as a regular pick of that piece through the roster ids, unless it is a regular pick in another slot
      const regularNames = picks.get(piece) ?? [];
      const idNames = (ids.get(piece) ?? []).map(nameOf);
      expect(idNames.slice().sort()).toEqual(regularNames.slice().sort());
    }
    // Shield of Repentance is a regular pick for Sereniel (Vulnerable theme) and only a fallback for the others: they are not in the roster ids.
    // In the limited pool (16 pieces) two more Vulnerable-themed kits, Khalipe and Amir, also have it as a regular pick.
    const rep = relic('eq_ds05_004').id;
    expect(picks.get(rep)!.slice().sort()).toEqual(['Amir', 'Khalipe', 'Sereniel']);
    expect(fallbacks.get(rep)!.length).toBeGreaterThan(5);
    expect(ids.get(rep)!.slice().sort()).toEqual(['amir', 'khalipe', 'sereniel']);
  });
});
