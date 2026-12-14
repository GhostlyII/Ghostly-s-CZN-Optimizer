import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bundledGameData } from '@/domain/gameData';
import { partnerCardStats, partnerHolders, partnerPassiveText, resolvePartner, shownRecs } from '@/domain/calc/partners';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import type { PartnerInstance } from '@/domain/types';

const gd = bundledGameData();
const t = '2026-10-12T00:00:00.000Z';
const inst = (partnerId: string, p: Partial<PartnerInstance> = {}): PartnerInstance => ({ id: `i-${partnerId}`, partnerId, level: 60, ascend: 5, limitBreak: 0, locked: false, notes: '', createdAt: t, updatedAt: t, ...p });

describe('partner game data', () => {
  it('loads every partner with five limit-break values and unique game ids', () => {
    expect(gd.partners.length).toBe(54); // 53 + Edelyn (2026-12-01)
    expect(new Set(gd.partners.map((p) => p.gameId)).size).toBe(gd.partners.length);
    for (const p of gd.partners) {
      for (const b of p.statBonuses) expect(b.byLimitBreak).toHaveLength(5);
      for (const v of Object.values(p.passive.values)) expect(v).toHaveLength(5);
      // Every limit break is known since the game's own passive tables (2026-10-17), Emilie included.
      const hasNull = [...p.statBonuses.map((b) => b.byLimitBreak), ...Object.values(p.passive.values)].some((v) => v.includes(null));
      expect(hasNull, p.name).toBe(false);
      // Card stats and passive text come from the game's tables for every partner.
      expect(p.growth, p.name).toBeTruthy();
      expect(p.passiveText, p.name).toHaveLength(5);
    }
  });

  it('only references partner artwork that exists, and lists what is missing', () => {
    const root = join(__dirname, '..', '..', 'public', 'game');
    for (const a of Object.values(gd.assets.partners)) if (a.portrait) expect(existsSync(join(root, a.portrait))).toBe(true);
    for (const a of Object.values(gd.assets.characters)) if (a.portrait) expect(existsSync(join(root, a.portrait))).toBe(true);
    for (const s of Object.values(gd.assets.sets)) for (const p of Object.values(s.pieces)) expect(existsSync(join(root, p!))).toBe(true);
    // Since the owner's 104 px portraits (assets/, 2026-10-13): every character, and every partner but Capri.
    expect(gd.assets.missing.characters).toEqual([]);
    expect(gd.assets.missing.partners).toEqual(['Capri']);
    expect(gd.assets.missing.setPieces).toEqual([]);
    // Set icons are the game's own set emblems (icon_piece_set_<id>, 2026-10-18).
    expect(gd.assets.missing.sets).toEqual([]);
    for (const s of Object.values(gd.assets.sets)) expect(s.icon).toBe(`sets/set${s.gameId}.png`);
  });

  it('prefers Prydwen equipment presets while preserving Sproot partner recommendations', () => {
    for (const list of Object.values(gd.profilesByCharacter)) {
      const firstPrydwen = list.findIndex((p) => p.source === 'prydwen-character-pages');
      const lastSproot = list.map((p) => p.source).lastIndexOf('sproot-sheet');
      if (firstPrydwen >= 0 && lastSproot >= 0) expect(firstPrydwen).toBeLessThan(lastSproot);
    }
    // Sproot's pick is still listed (the owner, 2026-11-20: Prydwen first, Sproot as the cross-check).
    expect(gd.partnerRecs.renoa.find((r) => r.source === 'sproot-sheet')).toMatchObject({ partnerId: 'kiara', kind: 'signature' });
  });

  it('lists recommended partners with Prydwen first and keeps Sproot visible', () => {
    const rank = (s: string) => (s === 'prydwen-character-pages' ? 0 : s === 'sproot-sheet' ? 1 : 2);
    let withBoth = 0;
    for (const [id, list] of Object.entries(gd.partnerRecs)) {
      const ranks = list.map((r) => rank(r.source));
      expect(ranks, id).toEqual([...ranks].sort((a, b) => a - b));
      if (ranks.includes(0) && ranks.includes(1)) {
        withBoth++;
        const chips = shownRecs(list);
        expect(chips.length, id).toBeLessThanOrEqual(6);
        expect(chips[0].source, id).toBe('prydwen-character-pages');
        expect(chips.some((r) => r.source === 'sproot-sheet'), id).toBe(true);
      }
    }
    expect(withBoth).toBeGreaterThan(10);
  });
});

describe('partner stats', () => {
  it("computes card stats from the game's level and ascension tables, and % bonuses by limit break", () => {
    const ivy = gd.partnerById.ivy; // ATK% 16..24
    const s = partnerCardStats(ivy, { level: 60, ascend: 5, limitBreak: 4 });
    // Prydwen (October 2026) and the game tables: 155 ATK / 5 DEF / 144 HP at level 60, A5.
    expect(s.stats).toMatchObject({ atk: 155, def: 5, hp: 144, atkPct: 24 });
    expect(s.estimate).toBe(false);
    // Below level 60 the game's own table, not a linear estimate (which gave 91 ATK here).
    const low = partnerCardStats(ivy, { level: 30, ascend: 2, limitBreak: 0 });
    expect(low.stats).toMatchObject({ atk: 89, def: 2, hp: 69, atkPct: 16 });
    expect(low.estimate).toBe(false);
    expect(partnerCardStats(gd.partnerById.nakia, { level: 60, ascend: 3, limitBreak: 0 }).stats).toMatchObject({ atk: 87, def: 3, hp: 75 });
  });

  it('matches partner pages seen in the game', () => {
    // Emilie (30118), Lv 60, 5 ascensions, E0: +155 ATK, +5 DEF, +144 HP, +16% ATK.
    const emilie = gd.partnerByGameId[30118];
    expect(emilie.name).toBe('Emilie');
    const e = partnerCardStats(emilie, { level: 60, ascend: 5, limitBreak: 0 });
    expect(e.stats).toMatchObject({ atk: 155, def: 5, hp: 144, atkPct: 16 });
    expect(e.estimate).toBe(false);
    // Her higher limit breaks come from the game's passive table: 18/20/22/24% at E1-E4.
    const e4 = partnerCardStats(emilie, { level: 60, ascend: 5, limitBreak: 4 });
    expect(e4.stats.atkPct).toBe(24);
    expect(e4.unknownLimitBreak).toBe(false);
    expect(partnerPassiveText(emilie, 4)).toContain('by 24%');
    // Akad, Lv 36, 3 ascensions, E4 (passive Lv. 5): +67 ATK, +3 DEF, +56 HP, +16% ATK, exactly as in game
    // (the old linear model gave 57 HP).
    const akad = partnerCardStats(gd.partnerById.akad, { level: 36, ascend: 3, limitBreak: 4 });
    expect(akad.stats).toMatchObject({ atk: 67, def: 3, hp: 56, atkPct: 16 });
    expect(akad.estimate).toBe(false);
    // Erica, Lv 1, no ascension, E0: +0 ATK, +9 DEF, +1 HP, +16% DEF, exactly as in game (old model: 2 HP).
    const erica = partnerCardStats(gd.partnerById.erica, { level: 1, ascend: 0, limitBreak: 0 });
    expect(erica.stats).toMatchObject({ atk: 0, def: 9, hp: 1, defPct: 16 });
  });

  it('fills the passive text with the values for the limit break', () => {
    // The game's own wording per Ego level, with its line breaks.
    expect(partnerPassiveText(gd.partnerById.ivy, 0)).toMatch(/^Increase the assigned Combatant's Attack by 16%\.\n/);
    expect(partnerPassiveText(gd.partnerById.ivy, 4)).toContain('by 24%');
  });

  it('uses the equipped partner in the stat calculation, and manual stats only without one', () => {
    const st = defaultCharacterState(gd, 'renoa');
    const kiara = inst('kiara', { limitBreak: 4 });
    const none = computeBuildStats(gd, prepareCharacter(gd, 'renoa', st), []).finals.atk;
    const withKiara = computeBuildStats(gd, prepareCharacter(gd, 'renoa', { ...st, partnerInstanceId: kiara.id }, undefined, [kiara]), []).finals.atk;
    expect(withKiara).toBeGreaterThan(none);
    const manual = { ...st, partner: { ...st.partner, name: 'x', atk: 50 } };
    expect(resolvePartner(gd, manual, []).mode).toBe('manual');
    expect(resolvePartner(gd, { ...manual, partnerInstanceId: kiara.id }, [kiara]).mode).toBe('collection');
    // A dangling assignment (partner deleted) falls back safely.
    expect(resolvePartner(gd, { ...st, partnerInstanceId: 'gone' }, []).mode).toBe('none');
  });

  it('finds every character that holds a partner card', () => {
    const chars = { renoa: { ...defaultCharacterState(gd, 'renoa'), partnerInstanceId: 'p1' }, luke: { ...defaultCharacterState(gd, 'luke'), partnerInstanceId: 'p1' }, nine: defaultCharacterState(gd, 'nine') };
    expect(partnerHolders(chars, 'p1').sort()).toEqual(['luke', 'renoa']);
    expect(partnerHolders(chars, 'p1', 'renoa')).toEqual(['luke']);
  });
});
