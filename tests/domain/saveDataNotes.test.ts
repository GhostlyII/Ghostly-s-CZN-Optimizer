import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { characterSetup } from '@/domain/calc/accountRanks';
import { SAVE_DATA_P7_IDS, SAVE_DATA_SET_IDS, saveDataNotes } from '@/domain/calc/modelCoverage';
import { uncountedSets } from '@/domain/calc/uncounted';
import { effectMax, usableEffects } from '@/domain/calc/kit';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();
const account = emptyAccount();

describe('"could be better with the right Save Data" notes (2026-11-20, display only)', () => {
  it('every note names a real character, set and Potential 7 card bonus', () => {
    for (const setId of SAVE_DATA_SET_IDS) expect(gd.setById[setId], setId).toBeTruthy();
    for (const id of SAVE_DATA_P7_IDS) {
      expect(gd.characterById[id], id).toBeTruthy();
      // The character really has a Potential 7 bonus tied to a card (a skill target) in the game data.
      const effects = gd.gameTables?.potential7[id]?.effects ?? [];
      expect(effects.some((e) => e.target.kind === 'skill'), id).toBe(true);
    }
    // Mika's bonus heals, so it has no damage note.
    expect(SAVE_DATA_P7_IDS).not.toContain('mika');
  });

  it('a set note shows exactly for the characters whose recommended set is at 0% in the default preset', () => {
    const shown: string[] = [];
    for (const c of gd.characters) {
      const { cfg } = characterSetup(gd, account, c.id);
      const unc = uncountedSets(gd, cfg, c.id);
      const notes = saveDataNotes(c.id, unc);
      const setNote = notes.find((n) => /pc counts only/.test(n));
      if (setNote) {
        shown.push(c.id);
        expect(setNote).toMatch(/up to \+[\d.]+% damage \(not counted here\)/);
        expect(unc.some((u) => setNote.startsWith(`${u.name} ${u.pieces}pc`))).toBe(true);
      }
    }
    // The eight characters of Packet A (ledger, 2026-11-20) had a guide set at 0%; the game's own builds (game round, 2026-12-05) recommend other sets for them,
    // so no default preset has such a set any more and no set note shows. The note itself is checked below with the set in the list.
    expect(shown.sort()).toEqual([]);
    const packetA: Record<string, string> = { amir: 'conquerors-aspect', haru: 'conquerors-aspect', fei: 'prelude-to-a-hero', selena: 'prelude-to-a-hero', hilde: 'seths-scarab', kayron: 'line-of-justice', luke: 'battlefield-evolution', sereniel: 'battlefield-evolution' };
    for (const [id, setId] of Object.entries(packetA)) {
      const notes = saveDataNotes(id, [{ setId, name: gd.setById[setId].name, pieces: 4 }]);
      expect(notes.some((n) => /pc counts only/.test(n)), id).toBe(true);
    }
  });

  it('a set note disappears once the set counts, and Potential 7 notes name the card', () => {
    expect(saveDataNotes('amir', [])).toEqual([]);
    const rei = saveDataNotes('rei', []);
    expect(rei).toHaveLength(1);
    expect(rei[0]).toMatch(/Predator's Blade.*up to \+30% damage.*not counted here/);
    expect(saveDataNotes('rin', [])).toEqual([]);
    expect(saveDataNotes('mika', [])).toEqual([]);
  });

  it('changes no score: the notes read nothing but their own text and the uncounted list', () => {
    // Same effect values as the Potential 7 data the score reads; nothing here feeds back into it.
    for (const id of SAVE_DATA_P7_IDS) {
      const before = usableEffects(gd.gameTables?.potential7[id]).map(effectMax);
      saveDataNotes(id, []);
      expect(usableEffects(gd.gameTables?.potential7[id]).map(effectMax)).toEqual(before);
    }
  });
});
