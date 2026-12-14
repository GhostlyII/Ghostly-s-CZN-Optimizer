import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import {
  detailsRequest,
  fragmentListOrSwapRequest,
  fragmentListRequest,
  setFilterPanelRequest,
  slotPanelRequest,
} from '@/domain/ocr/characterScreens';
import { storageMarkRequest, upgradeReadRequest, type ScreenReadReply, type ScreenReadRequest } from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * OCR speed and size baseline (2026-11-20, "OCR speed and coverage"). Opt-in: needs CZNO_PERF=1, CZNO_SCREENSHOTS_DIR and
 * CZNO_BENCH_OUT (a folder for the JSON result); CZNO_OCR_RUNNER=webview runs the reader in Edge (no app is started).
 * Each (screen, width) is one runner start; the first image of a start is "cold" (engine warm-up), the rest are warm.
 * Times are the reader's own milliseconds per image. Agreement compares every text region with the same image read at
 * the largest width of the same screen: a difference is a finding, not an error by itself (no expected values here).
 */
const dir = screenshotsDir;
const out = process.env.CZNO_BENCH_OUT;
const WIDTHS = (process.env.CZNO_BENCH_WIDTHS ?? '2560,1920,1600,1280').split(',').map(Number);

const GROUPS: Record<string, { request: () => ScreenReadRequest; shots: number[] }> = {
  details: { request: detailsRequest, shots: [44, 45, 47, 50, 51, 186, 187, 89] },
  slotPanel: { request: () => slotPanelRequest(), shots: [48, 59] },
  list: { request: fragmentListRequest, shots: [63, 64, 71, 76, 81, 82, 86] },
  listOrSwap: { request: fragmentListOrSwapRequest, shots: [147, 63] },
  upgrade: { request: upgradeReadRequest, shots: [171, 174, 176, 178, 180, 185] },
  storage: { request: storageMarkRequest, shots: [168, 169] },
  setFilter: { request: setFilterPanelRequest, shots: [160, 161, 166] },
};

const norm = (t: string | undefined) => (t ?? '').toLowerCase().replace(/[^a-z0-9.%+]/g, '');
const pct = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
};

describe.skipIf(!dir || !out || !process.env.CZNO_PERF)('OCR baseline', () => {
  it('measures every screen at every width', () => {
    mkdirSync(out!, { recursive: true });
    const only = process.env.CZNO_BENCH_GROUPS?.split(',');
    const result: Record<string, unknown> = {};
    for (const [name, g] of Object.entries(GROUPS)) {
      if (only && !only.includes(name)) continue;
      const files = g.shots.map((n) => shot(n)).filter((f) => existsSync(join(dir!, f)));
      const request = g.request();
      const reference: Record<string, ScreenReadReply> = {};
      const rows: Record<string, unknown> = {};
      for (const width of [...WIDTHS].sort((a, b) => b - a)) {
        const t0 = Date.now();
        const replies = runReader(request, files.map((f) => join(dir!, f)), width === 2560 ? undefined : width);
        const wall = Date.now() - t0;
        const ms = files.map((f) => replies[f].ms);
        const parts = files.map((f) => ({ ocr: (replies[f] as { ocrMs?: number }).ocrMs ?? 0, crop: (replies[f] as { cropMs?: number }).cropMs ?? 0 }));
        const warm = ms.slice(1);
        let compared = 0;
        let different = 0;
        const diffs: string[] = [];
        for (const f of files) {
          if (width === Math.max(...WIDTHS)) {
            reference[f] = replies[f];
            continue;
          }
          for (const key of Object.keys(reference[f]?.texts ?? {})) {
            compared++;
            if (norm(reference[f].texts[key]) !== norm(replies[f].texts[key])) {
              different++;
              if (diffs.length < 150) diffs.push(`${f.slice(0, 3)}:${key}|${(reference[f].texts[key] ?? '').slice(0, 28)}|${(replies[f].texts[key] ?? '').slice(0, 28)}`);
            }
          }
        }
        rows[width] = {
          images: files.length,
          wallMs: wall,
          coldMs: ms[0],
          warmP50: pct(warm, 0.5),
          warmP95: pct(warm, 0.95),
          meanOcrMs: Math.round(parts.reduce((a, p) => a + p.ocr, 0) / files.length),
          meanCropMs: Math.round(parts.reduce((a, p) => a + p.crop, 0) / files.length),
          textRegions: request.regions.length,
          compared,
          different,
          diffs,
        };
        console.log(name, width, JSON.stringify(rows[width]));
      }
      result[name] = rows;
      writeFileSync(join(out!, 'ocr-baseline.json'), JSON.stringify(result, null, 1), 'utf8');
    }
  }, 3_600_000);
});
