import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { fragmentReadFromReply, looksLikePopup, parseFragmentScreen, storageMarkRequest, STORAGE_LAYOUT, trashMarked, trashUnmarked } from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * Storage Assessment pass (the Mark in game run) on LIVE 1920x1080 Storage pop-ups (fixtures 346-360, 2026-11-21, 15 of 30 consecutive
 * pieces: all those where any crop/zoom of a sub-stat value disagreed). The second, tight-crop read of every sub-stat value used zoom 3,
 * which turned a "5" into a "9" ("+3.5%" read 3.9, "+8.5%" read 8.9): 5 of 30 pieces were unreadable (17%), so the pass skipped them
 * without marking. Zoom 1 on the tight crop reads the same values correctly (and the roll table settles a clipped leading "1").
 * Opt-in: CZNO_SCREENSHOTS_DIR with CZNO_OCR_RUNNER=webview.
 */
const dir = screenshotsDir;
const have = (n: number) => !!dir && existsSync(join(dir, shot(n)));
const gd = bundledGameData();

// fixture -> [stat, value] pairs transcribed from the screenshot (frames 346, 347, 348, 355, 356 were checked by eye)
const SPOT: Record<number, [string, number][]> = {
  346: [['critDmg', 10.5]],
  347: [['hpPct', 3.5], ['critRate', 3.9]],
  348: [['critDmg', 2.5], ['critRate', 3.8]],
  355: [['dotDmg', 5.8], ['critDmg', 5.2]],
  356: [['dotDmg', 8.5], ['critDmg', 7.9]],
};

describe('Storage Assessment pass: live 1920x1080 pop-ups', () => {
  it('every pop-up reads with no problems, and the checked values are right', () => {
    const nums = Array.from({ length: 15 }, (_, i) => 346 + i).filter(have);
    if (nums.length === 0) return;
    const r = runReader(storageMarkRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const reply = r[shot(n)];
      expect(looksLikePopup(STORAGE_LAYOUT, reply), `${n} popup`).toBe(true);
      // 352 is a piece the game already marked with the red trash icon; every other one is unmarked
      expect(n === 352 ? trashMarked(reply) : trashUnmarked(reply), `${n} trash state`).toBe(true);
      const res = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, reply));
      expect(res.problems, `${n}`).toEqual([]);
      expect(res.ok, `${n}`).toBe(true);
      for (const [stat, value] of SPOT[n] ?? []) {
        expect(res.draft?.substats.find((s) => s.stat === stat)?.value, `${n} ${stat}`).toBe(value);
      }
    }
  }, 900000);

  // fixtures 361-366: set "Snowflake of Our First Meeting" (its title wraps onto two lines and is clipped; 364 and 365 are +0 pieces, whose Set Effect box sits one row higher);
  // 367-370: main stat "11%" read as "1%" at zoom 1 (8 of 590 pieces).
  it('long set titles are taken from the Set Effect box, and a main stat of 11% is not read as 1%', () => {
    const nums = Array.from({ length: 10 }, (_, i) => 361 + i).filter(have);
    if (nums.length === 0) return;
    const r = runReader(storageMarkRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const res = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r[shot(n)]));
      expect(res.problems, `${n}`).toEqual([]);
      expect(res.ok, `${n}`).toBe(true);
      if (n <= 366) expect(res.draft?.setId, `${n}`).toBe('snowflake-of-our-first-meeting');
      else expect(res.draft?.mainStat, `${n}`).toMatchObject({ stat: 'atkPct', value: 11 });
    }
    expect(parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r[shot(367)])).draft?.setId).toBe('battlefield-evolution');
  }, 900000);
});

// Fixture 407 (2491x1401 live, 2026-11-22): "+8.5%" read 8.9 by the zoom-2 crop and 8.5 by the tight crop; both fit the roll table, so a third
// (wide, zoom 1) read decides when it sides with one of them (here 8.5).
describe('Storage pop-up at 2491x1401: two of three reads', () => {
  it('+8.5% on Seth\'s Scarab Suppression is read as 8.5', () => {
    const f = shot(407);
    if (!dir || !existsSync(join(dir, f))) return;
    const r = runReader(storageMarkRequest(), [join(dir, f)]);
    const res = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r[f]));
    expect(res.problems).toEqual([]);
    expect(res.draft?.substats.find((s) => s.stat === 'dotDmg')?.value).toBe(8.5);
  }, 300000);
});
