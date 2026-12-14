import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { fragmentReadFromReply, fragmentReadRequest, looksLikePopup, parseFragmentScreen, STORAGE_LAYOUT } from '@/domain/ocr/fragmentScreen';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * End to end through the shipped Tauri scanner (Tauri port, REVIEW-012): a controlled test window shows a
 * saved storage pop-up at its exact size; the Tauri app captures that window and reads it through its
 * public `window.czno.scan.read` (helper window check → native capture → WebView OCR). Opt-in, and it
 * puts a topmost window on screen for a few seconds:
 *   CZNO_E2E_CAPTURE=1 CZNO_TAURI_EXE=<exe> CZNO_SCREENSHOTS_DIR=... CZNO_PRERESIZED_DIR=... (1920 copies)
 * Places: CZNO_E2E_PLACES="2560@0,0;1920@-1920,185" (window width @ physical screen position).
 */
const exe = process.env.CZNO_TAURI_EXE;
const enabled = !!(process.env.CZNO_E2E_CAPTURE && exe && existsSync(exe) && screenshotsDir);
const places = (process.env.CZNO_E2E_PLACES ?? '2560@0,0').split(';').map((p) => {
  const [w, pos] = p.split('@');
  const [x, y] = pos.split(',').map(Number);
  return { width: Number(w), x, y };
});

const EXPECTED: Record<number, object> = {
  4: { slot: 'ideal', setId: 'tetras-authority', rarity: 'legendary', level: 5, mainStat: { stat: 'critRate', value: 27 } },
  7: { slot: 'ideal', setId: 'bullet-of-order', rarity: 'rare', level: 3, mainStat: { stat: 'atkPct', value: 14 } },
  11: { slot: 'shock', setId: 'starlight-and-dreams', rarity: 'legendary', level: 0, mainStat: { stat: 'atkFlat', value: 12 } },
};

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = (s.address() as net.AddressInfo).port; s.close(() => resolve(n)); }); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!enabled)('Tauri scanner end to end on a controlled test window', () => {
  it('captures and reads storage pop-ups through window.czno.scan.read', async () => {
    const gd = bundledGameData();
    const work = mkdtempSync(join(tmpdir(), 'czno-e2e-'));
    const port = await freePort();
    const app = spawn(exe!, [], { windowsHide: true, stdio: 'ignore', env: { ...process.env, CZNO_USER_DATA_DIR: work, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } });
    const report: string[] = [];
    let browser;
    try {
      const deadline = Date.now() + 90000;
      while (!browser && Date.now() < deadline) {
        try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }); } catch { await wait(200); }
      }
      expect(browser, 'Tauri debugging port').toBeTruthy();
      let page;
      while (!page && Date.now() < deadline) {
        page = browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri'));
        if (!page) await wait(200);
      }
      await page!.waitForLoadState('load');
      await page!.waitForFunction(() => !!(window as unknown as { czno?: unknown }).czno);
      const request = fragmentReadRequest(STORAGE_LAYOUT);
      for (const place of places) {
        for (const n of Object.keys(EXPECTED).map(Number)) {
          const name = shot(n);
          const image = place.width === 2560 ? join(screenshotsDir!, name) : join(process.env.CZNO_PRERESIZED_DIR!, String(place.width), name);
          const handleFile = join(work, `hwnd-${place.width}-${n}.txt`);
          const win = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(process.cwd(), 'scripts', 'scan-spike', 'test-window.ps1'), '-Image', image, '-X', String(place.x), '-Y', String(place.y), '-HandleFile', handleFile, '-Seconds', '20'], { windowsHide: true, stdio: 'ignore' });
          try {
            const shown = Date.now() + 20000;
            while (!existsSync(handleFile) || !readFileSync(handleFile, 'utf8').trim()) {
              if (Date.now() > shown) throw new Error('The test window did not open.');
              await wait(100);
            }
            await wait(400); // let the window paint
            const hwnd = readFileSync(handleFile, 'utf8').trim();
            const t = Date.now();
            const res = await page!.evaluate(async ({ hwnd, request }) => (window as unknown as { czno: { scan: { read(r: unknown): Promise<unknown> } } }).czno.scan.read({ ...request, hwnd }), { hwnd, request });
            const ms = Date.now() - t;
            const r = res as { ok: boolean; error?: string; result: never };
            expect(r.ok, `${basename(image)} @${place.width}: ${r.error}`).toBe(true);
            const reply = r.result as { width: number; height: number };
            expect([reply.width, reply.height], basename(image)).toEqual([place.width, Math.round((place.width * 1440) / 2560)]);
            expect(looksLikePopup(STORAGE_LAYOUT, r.result), basename(image)).toBe(true);
            const parsed = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r.result));
            expect(parsed.problems, `${basename(image)} @${place.width}`).toEqual([]);
            expect(parsed.draft, `${basename(image)} @${place.width}`).toMatchObject(EXPECTED[n]);
            report.push(`${place.width} ${name}: ok, ${ms} ms (capture + read)`);
          } finally {
            win.kill();
          }
        }
      }
      console.log(report.join('\n'));
    } finally {
      if (browser) await browser.close().catch(() => undefined);
      app.kill();
      await wait(500);
      rmSync(work, { recursive: true, force: true });
    }
  }, 600000);
});
