import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { matchCharacterName } from '@/domain/ocr/characterScreens';
import { windowShapeProblem } from '@/domain/ocr/windowShape';

const gd = bundledGameData();
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Every one-letter change of a name: a letter dropped, replaced or added. */
function singleEdits(name: string): string[] {
  const base = letters(name);
  const out = new Set<string>();
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  for (let i = 0; i < base.length; i++) {
    out.add(base.slice(0, i) + base.slice(i + 1));
    for (const c of alphabet) out.add(base.slice(0, i) + c + base.slice(i + 1));
  }
  for (let i = 0; i <= base.length; i++) for (const c of alphabet) out.add(base.slice(0, i) + c + base.slice(i));
  out.delete(base);
  return [...out];
}

describe('character name matching (2026-11-20 ambiguity guard)', () => {
  it('accepts every exact name, with any capitals or punctuation', () => {
    for (const c of gd.characters) {
      expect(matchCharacterName(gd, c.name)).toBe(c.id);
      expect(matchCharacterName(gd, ` ${c.name.toUpperCase()}. `)).toBe(c.id);
    }
  });

  it('never turns a one-letter misread into a different character, except when the misread is itself another name', () => {
    const names = new Set(gd.characters.map((c) => letters(c.name)));
    let guessed = 0;
    let refused = 0;
    for (const c of gd.characters) {
      for (const variant of singleEdits(c.name)) {
        const match = matchCharacterName(gd, variant);
        if (match === null) refused++;
        else if (match === c.id) guessed++;
        else expect(names.has(variant), `${c.name} read as "${variant}" matched ${match}`).toBe(true);
      }
    }
    // Both kinds happen: long unambiguous names are still recognized after a slip, doubtful reads are refused.
    expect(guessed).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(100);
  });

  it('refuses the misreads found in the Phase 3 review instead of guessing', () => {
    for (const read of ['nika', 'aika', 'mnika', 'amika', 'ania', 'olea', 'orlga']) expect(matchCharacterName(gd, read), read).toBeNull();
    // Still recognized: a one-letter slip that only one name is near.
    expect(matchCharacterName(gd, 'Anilka')).toBe('anika');
  });

  it('keeps short names exact-only and ignores reads that are too short', () => {
    expect(matchCharacterName(gd, 'Nin')).toBeNull();
    expect(matchCharacterName(gd, 'x')).toBeNull();
    expect(matchCharacterName(gd, '')).toBeNull();
  });
});

describe('window shape check (2026-11-20)', () => {
  it('accepts 16:9 sizes the game can use', () => {
    for (const [w, h] of [[2560, 1440], [1920, 1080], [1600, 900], [1280, 720], [3840, 2160], [1918, 1080]]) {
      expect(windowShapeProblem({ width: w, height: h }), `${w}x${h}`).toBeNull();
    }
  });

  it('refuses other shapes, tiny windows and unreadable sizes, with a message that says what to do', () => {
    expect(windowShapeProblem({ width: 3440, height: 1440 })).toMatch(/3440x1440.*wider than 16:9.*2560x1440.*Nothing was clicked/);
    expect(windowShapeProblem({ width: 1920, height: 1200 })).toMatch(/taller than 16:9/);
    expect(windowShapeProblem({ width: 1024, height: 768 })).toMatch(/16:9/);
    expect(windowShapeProblem({ width: 1024, height: 576 })).toMatch(/too small.*1280x720/);
    for (const bad of [null, undefined, { width: 0, height: 0 }, { width: 1920, height: 0 }, { width: Number.NaN, height: 1080 }]) {
      expect(windowShapeProblem(bad as never)).toMatch(/Could not read the size/);
    }
  });
});
