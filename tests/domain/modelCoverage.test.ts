import { withPlayStyle } from '@/domain/playStyles';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { characterSetup } from '@/domain/calc/accountRanks';
import { MODEL_COVERAGE_IDS, modelCoverageNotes } from '@/domain/calc/modelCoverage';
import { defaultObjectiveConfig, weightedBasis } from '@/domain/calc/objectives';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();

describe('model coverage notes (2026-11-20, disclosure only)', () => {
  it('names only characters that exist, with non-empty, distinct text', () => {
    for (const id of MODEL_COVERAGE_IDS) {
      expect(gd.characterById[id], id).toBeTruthy();
      const notes = modelCoverageNotes(gd, id, 'kit');
      expect(notes.length, id).toBeGreaterThan(0);
      expect(new Set(notes).size).toBe(notes.length);
      for (const n of notes) expect(n.trim().length).toBeGreaterThan(10);
    }
    expect(MODEL_COVERAGE_IDS.length).toBeGreaterThanOrEqual(20);
  });

  it('adds the support-value note on guide priorities and says nothing for characters with nothing to report', () => {
    expect(modelCoverageNotes(gd, 'adelheid', 'guide').join(' ')).toMatch(/support value .* is not scored/);
    expect(modelCoverageNotes(gd, 'adelheid', 'kit')).toEqual([]);
    expect(modelCoverageNotes(gd, 'nobody', 'guide')).toEqual([]);
  });

  it('changes no score: the objective settings are what they were without the notes', () => {
    // The notes are plain text; the default objective for every character is built without reading them.
    const account = emptyAccount();
    for (const c of gd.characters) {
      const { cfg, profile } = characterSetup(gd, account, c.id);
      // a character with play styles (Hilde) starts on the default style's damage mix
      const again = defaultObjectiveConfig(withPlayStyle(gd, c.id), profile, c.attribute);
      expect(weightedBasis(cfg.objective)).toBe(weightedBasis(again));
      expect(cfg.objective.damageMix).toEqual(again.damageMix);
    }
  });
});
