import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { ScannedCharacter } from '@/domain/ocr/equipPlan';
import { verifyAfterEquip } from '@/domain/ocr/equipVerify';
import type { SlotId } from '@/domain/types';

const gd = bundledGameData();

const piece = (slot: SlotId, value: number): FragmentDraft => ({
  slot,
  setId: 'tetras-authority',
  rarity: 'legendary',
  level: 5,
  mainStat: { stat: 'atkFlat', value },
  substats: [],
});
const worn = (pieces: Partial<Record<SlotId, FragmentDraft>>): ScannedCharacter => ({
  characterId: 'olga',
  filled: Object.keys(pieces) as SlotId[],
  pieces: Object.entries(pieces).map(([slot, draft]) => ({ slot: slot as SlotId, draft: draft as FragmentDraft, problems: [] })),
});

describe('the check after Equip for me (2026-11-20)', () => {
  it('is fine when every targeted slot shows the build\'s piece', () => {
    const targets = { shock: piece('shock', 22), denial: piece('denial', 30) };
    expect(verifyAfterEquip(gd, targets, worn({ shock: piece('shock', 22), denial: piece('denial', 30), ideal: piece('ideal', 9) }))).toEqual({ ok: true, off: [] });
  });

  it('names each targeted slot that is another piece, empty or not readable', () => {
    const targets = { shock: piece('shock', 22), suppression: piece('suppression', 11), denial: piece('denial', 30) };
    const read: ScannedCharacter = {
      characterId: 'olga',
      filled: ['shock', 'denial'],
      pieces: [
        { slot: 'shock', draft: piece('shock', 99), problems: [] },
        { slot: 'denial', draft: null, problems: ['Could not read the value'] },
      ],
    };
    const result = verifyAfterEquip(gd, targets, read);
    expect(result.ok).toBe(false);
    expect(result.off.map((x) => [x.slot, x.status])).toEqual([
      ['shock', 'another piece'],
      ['suppression', 'empty'],
      ['denial', 'not readable'],
    ]);
    expect(result.off[0].label).toMatch(/I Shock|Shock/);
  });

  it('ignores slots the build does not target', () => {
    expect(verifyAfterEquip(gd, { shock: piece('shock', 22) }, worn({ shock: piece('shock', 22), ideal: piece('ideal', 5) })).ok).toBe(true);
  });
});
