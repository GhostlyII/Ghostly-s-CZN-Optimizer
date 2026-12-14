import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { fragmentReadFromReply, fragmentReadRequest, looksLikePopup, parseFragmentScreen, STORAGE_LAYOUT } from '@/domain/ocr/fragmentScreen';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * Tauri feasibility spike (REVIEW-012): a capture in the Rust wire format (src-scan/capture, built
 * with `cargo build --release`) read by the WebView reader gives exactly the replies the same picture
 * gives as a PNG. Opt-in: needs the screenshots (CZNO_SCREENSHOTS_DIR), the built probe and Edge.
 */
const probe = join(process.cwd(), 'src-scan', 'capture', 'target', 'release', 'czno-capture-probe.exe');
const runner = join(process.cwd(), 'scripts', 'scan-spike', 'ocr-read-images-webview.mjs');

function run(job: object): Record<string, { texts: Record<string, string>; colors: Record<string, number[]>; bitmaps: object }> {
  const work = mkdtempSync(join(tmpdir(), 'czno-wire-'));
  try {
    writeFileSync(join(work, 'job.json'), JSON.stringify(job));
    const r = spawnSync(process.execPath, [runner, join(work, 'job.json'), join(work, 'out.json')], { encoding: 'utf8', timeout: 300000 });
    if (r.status !== 0) throw new Error(r.stderr);
    return JSON.parse(readFileSync(join(work, 'out.json'), 'utf8'));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

describe.skipIf(!screenshotsDir || !existsSync(probe))('Rust capture bytes through the WebView reader', () => {
  it('reads storage pop-ups from capture bytes exactly as from the PNG', () => {
    const gd = bundledGameData();
    const pngs = [4, 5, 6, 7, 11, 3].map((n) => join(screenshotsDir!, shot(n))).filter(existsSync);
    const work = mkdtempSync(join(tmpdir(), 'czno-wirebin-'));
    try {
      const bins = pngs.map((p) => {
        const out = join(work, `${basename(p)}.bin`);
        const r = spawnSync(probe, ['--wire', p, out]);
        expect(r.status).toBe(0);
        return out;
      });
      const request = fragmentReadRequest(STORAGE_LAYOUT);
      const fromPng = run({ request, images: pngs });
      const fromWire = run({ request, images: bins, wire: true });
      for (const p of pngs) {
        const a = fromPng[basename(p)];
        const b = fromWire[`${basename(p)}.bin`];
        expect(b.texts, basename(p)).toEqual(a.texts);
        expect(b.colors, basename(p)).toEqual(a.colors);
        expect(b.bitmaps, basename(p)).toEqual(a.bitmaps);
        if (looksLikePopup(STORAGE_LAYOUT, b as never)) expect(parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, b as never)).problems, basename(p)).toEqual([]);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 600000);
});
