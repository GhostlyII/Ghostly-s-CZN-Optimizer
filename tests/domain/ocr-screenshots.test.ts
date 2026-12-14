import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import {
  fragmentReadFromReply,
  fragmentReadRequest,
  hasNextArrow,
  looksLikePopup,
  parseFragmentScreen,
  STORAGE_LAYOUT,
} from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * Runs the app's real screen reader (tesseract, under Electron) on the player's 2560x1440 storage
 * screenshots. Opt-in, because the screenshots are not part of the app: `npm run test:screens`
 * (builds the reader and uses the project's my-data/screenshots), or set CZNO_SCREENSHOTS_DIR.
 */
const dir = screenshotsDir;

const EXPECTED: Record<string, object | null> = {
  [shot(4)]: {
    slot: 'ideal',
    setId: 'tetras-authority',
    rarity: 'legendary',
    level: 5,
    mainStat: { stat: 'critRate', value: 27 },
    substats: [
      { stat: 'critDmg', value: 10.5, rolls: 3 },
      { stat: 'atkFlat', value: 5, rolls: 1 },
      { stat: 'egoRecovery', value: 10, rolls: 2 },
      { stat: 'extraDmg', value: 6, rolls: 2 },
    ],
  },
  [shot(5)]: {
    slot: 'denial',
    setId: 'tetras-authority',
    rarity: 'legendary',
    level: 5,
    mainStat: { stat: 'hpFlat', value: 37 },
    substats: [
      { stat: 'hpPct', value: 0.8, rolls: 1 },
      { stat: 'defPct', value: 4.2, rolls: 4 },
      { stat: 'defFlat', value: 8, rolls: 2 },
      { stat: 'atkFlat', value: 5, rolls: 1 },
    ],
  },
  [shot(6)]: {
    slot: 'imagination',
    setId: 'seths-scarab',
    rarity: 'legendary',
    level: 5,
    mainStat: { stat: 'defPct', value: 25 },
    substats: [
      { stat: 'hpPct', value: 2.9, rolls: 3 },
      { stat: 'extraDmg', value: 5.8, rolls: 2 },
      { stat: 'dotDmg', value: 6, rolls: 2 },
      { stat: 'atkPct', value: 0.9, rolls: 1 },
    ],
  },
  [shot(7)]: {
    slot: 'ideal',
    setId: 'bullet-of-order',
    rarity: 'rare',
    level: 3,
    mainStat: { stat: 'atkPct', value: 14 },
    substats: [
      { stat: 'dotDmg', value: 2.2, rolls: 1 },
      { stat: 'extraDmg', value: 2.2, rolls: 1 },
      { stat: 'defPct', value: 1.5, rolls: 2 },
      { stat: 'defFlat', value: 4, rolls: 1 },
    ],
  },
  [shot(11)]: {
    slot: 'shock',
    setId: 'starlight-and-dreams',
    rarity: 'legendary',
    level: 0,
    mainStat: { stat: 'atkFlat', value: 12 },
    substats: [
      { stat: 'dotDmg', value: 2.7, rolls: 1 },
      { stat: 'egoRecovery', value: 5, rolls: 1 },
      { stat: 'critRate', value: 1.4, rolls: 1 },
    ],
  },
  // Not the storage pop-up (character screens): must not produce a fragment.
  [shot(3)]: null,
  [shot(10)]: null,
};

describe.skipIf(!dir)('screen reader on saved screenshots', () => {
  it.each([
    ['2560x1440 (as captured)', undefined],
    ['1920x1080 (scaled down)', 1920],
    ['1600x900 (scaled down)', 1600],
  ])('reads storage pop-ups exactly and rejects other screens at %s', (_label, resizeWidth) => {
    const gd = bundledGameData();
    const images = Object.keys(EXPECTED).map((f) => join(dir!, f)).filter((f) => existsSync(f));
    expect(images.length).toBeGreaterThan(0);
    {
      const replies = runReader(fragmentReadRequest(STORAGE_LAYOUT), images, resizeWidth);
      for (const [name, reply] of Object.entries(replies)) {
        const popup = looksLikePopup(STORAGE_LAYOUT, reply);
        const res = popup ? parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, reply)) : null;
        console.log(name, `${reply.ms} ms`, popup ? (res!.ok ? 'ok' : res!.problems.join(' / ')) : 'not a pop-up');
        const expected = EXPECTED[name];
        expect(hasNextArrow(STORAGE_LAYOUT, reply), `${name} arrow`).toBe(expected !== null);
        if (expected === null) expect(res?.draft ?? null, name).toBeNull();
        else {
          expect(res?.problems, name).toEqual([]);
          expect(res?.draft, name).toEqual(expected);
        }
      }
    }
  }, 300000);
});
