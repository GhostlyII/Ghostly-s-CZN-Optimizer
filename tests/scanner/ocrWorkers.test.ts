import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailsRequest, fragmentListOrSwapRequest, fragmentListRequest, setFilterPanelRequest, slotPanelRequest } from '@/domain/ocr/characterScreens';
import { storageMarkRequest, upgradeReadRequest, type ScreenReadRequest } from '@/domain/ocr/fragmentScreen';
import { ocrRunner, runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * OCR Fix A (2026-11-21): the reader may use two OCR workers; a region must read exactly the same with one or two. Opt-in:
 * CZNO_SCREENSHOTS_DIR and CZNO_OCR_RUNNER=webview (Edge, no app). Compares every text, confidence, colour and bitmap.
 */
const dir = screenshotsDir;
const GROUPS: [string, () => ScreenReadRequest, number[]][] = [
  ['details', detailsRequest, [44, 186, 187, 8, 235, 240, 244]],
  ['slotPanel', () => slotPanelRequest(), [48, 59, 188, 206, 214, 269, 270]],
  ['list', fragmentListRequest, [63, 71, 82, 226, 227, 228]],
  ['listOrSwap', fragmentListOrSwapRequest, [147, 267, 268]],
  ['upgrade', upgradeReadRequest, [171, 178, 180, 245, 249, 253, 256]],
  ['storage', storageMarkRequest, [168, 257, 258, 259, 260]],
  ['setFilter', setFilterPanelRequest, [160, 161, 166]],
];

describe.skipIf(!dir || ocrRunner !== 'webview')('one OCR worker and two give identical reads', () => {
  it.each([undefined, 1280])('every region, colour and bitmap is the same (resize %s)', (width) => {
    let compared = 0;
    for (const [name, request, nums] of GROUPS) {
      const files = nums.map((n) => shot(n)).filter((f) => existsSync(join(dir!, f)));
      const paths = files.map((f) => join(dir!, f));
      const run = (workers: string) => {
        process.env.CZNO_OCR_WORKERS = workers;
        try {
          return runReader(request(), paths, width);
        } finally {
          delete process.env.CZNO_OCR_WORKERS;
        }
      };
      const one = run('1');
      const two = run('2');
      for (const f of files) {
        const strip = (r: Record<string, unknown>) => ({ texts: r.texts, confidence: r.confidence, colors: r.colors, bitmaps: r.bitmaps, width: r.width, height: r.height });
        expect({ name, f, ...strip(two[f] as never) }).toEqual({ name, f, ...strip(one[f] as never) });
        compared += Object.keys((one[f] as { texts: object }).texts).length;
      }
    }
    expect(compared).toBeGreaterThan(300);
  }, 1_800_000);
});
