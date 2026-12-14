import { describe, expect, it } from 'vitest';
import { assessInventory, rateForCharacter } from '@/domain/calc/assessment';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment } from '@/domain/types';
import { overlayFor } from '@/state/upgradeWatch';

const gd = bundledGameData();
/**
 * the owner's Shock piece, 2026-11-22 (Keep upgrading? said SSS+; for Adelheid it is poor). Game round (2026-12-05): only the game's sets count, and Starlight and
 * Dreams is Adelheid's alone, so the piece is a Black Wing one (Veronica's and Hugo's set); the sub-stats are unchanged.
 */
const piece = {
  id: 'ron-starlight', slot: 'shock', setId: 'black-wing', rarity: 'legendary', level: 5, mainStat: { stat: 'atkFlat', value: 22 },
  substats: [{ stat: 'hpPct', value: 1, rolls: 1 }, { stat: 'extraDmg', value: 9.2, rolls: 3 }, { stat: 'critRate', value: 4.5, rolls: 3 }, { stat: 'hpFlat', value: 10, rolls: 1 }],
  locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'manual', at: '' }, createdAt: '', updatedAt: '',
} as unknown as Fragment;
const account = { ...emptyAccount(), inventory: [piece] };

describe('piece grade for the wearer (run 3 proposal B, the owner: "okay")', () => {
  it('the best grade names who it is for, and Adelheid\'s own grade is much lower', () => {
    const a = assessInventory(gd, account).get('ron-starlight')!;
    expect(['veronica', 'hugo', 'heidemarie']).toContain(a.gradeBy);
    expect(a.grade!.percent).toBeGreaterThan(110);
    const adelheid = rateForCharacter(gd, account, piece, 'adelheid')!;
    // Adelheid's game build is a shield / heal support (value = DEF-based). The piece's sub-stats are Crit Chance, Extra DMG and two HP lines: none of
    // them adds shield value (HP is not part of her shield, Crit and Extra DMG do not touch it), so every roll is worth 0 and the grade is exactly F at 0%.
    expect(adelheid.percent).toBe(0);
    expect(adelheid.label).toBe('F');
  });

  it('the overlay shows the wearer\'s grade first and the best character after it', () => {
    const a = assessInventory(gd, account).get('ron-starlight')!;
    const adelheid = rateForCharacter(gd, account, piece, 'adelheid')!;
    const p = overlayFor(gd, piece, a, false, null, false, { id: 'adelheid', label: adelheid.label });
    expect(p.grade).toBe(adelheid.label);
    expect(p.gradeNote).toMatch(/^for Adelheid · best SSS.* for (Veronica|Hugo|Heidemarie)$/);
  });

  it('without a wearer the grade still says whose it is', () => {
    const a = assessInventory(gd, account).get('ron-starlight')!;
    const p = overlayFor(gd, piece, a, false, null, false);
    expect(p.grade).toBe(a.grade!.label);
    expect(p.gradeNote).toMatch(/^best SSS.* for (Veronica|Hugo|Heidemarie)$/);
  });

  it('a wearer who is the best character gets no repeated "best"', () => {
    const a = assessInventory(gd, account).get('ron-starlight')!;
    const p = overlayFor(gd, piece, a, false, null, false, { id: a.gradeBy!, label: a.grade!.label });
    expect(p.gradeNote).toBe(`for ${gd.characterById[a.gradeBy!].name}`);
  });
});
