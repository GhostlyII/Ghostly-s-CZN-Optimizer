// The Tauri-origin fixture runner: same job/reply files as scripts/ocr-read-images.cjs, but the
// screenshots are read by the WebView reader inside a real Tauri app (the shell spike exe), with its
// CSP, its bundled OCR assets (/tesseract/, /core/, /ocr/) and the system WebView2. The exe runs on an
// empty temporary data folder; nothing is saved to the player's account. Tauri feasibility (REVIEW-012).
//   CZNO_TAURI_EXE=<czno-tauri-spike.exe> node scripts/scan-spike/ocr-read-images-tauri.mjs <job.json> <out.json>
// Uses cached resized fixtures when supplied, otherwise resizes in the test harness.
import { rolldown } from 'rolldown';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [jobFile, outFile] = process.argv.slice(-2);
const job = JSON.parse(readFileSync(jobFile, 'utf8'));
const exe = process.env.CZNO_TAURI_EXE;
if (!exe) throw new Error('Set CZNO_TAURI_EXE.');

const bundler = await rolldown({ input: path.join(root, 'scripts', 'scan-spike', 'harness-entry.ts'), platform: 'browser', logLevel: 'silent' });
const { output } = await bundler.generate({ format: 'iife' });
await bundler.close();
const harness = output[0].code;

const data = mkdtempSync(path.join(os.tmpdir(), 'czno-tauri-ocr-'));
const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); }); });
const child = spawn(exe, [], { windowsHide: true, stdio: 'ignore', env: { ...process.env, CZNO_USER_DATA_DIR: data, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } });
let browser;
const timing = { startupMs: 0, images: {} };
try {
  const deadline = Date.now() + 90000;
  while (!browser && Date.now() < deadline) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }); } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!browser) throw new Error('Tauri WebView did not open a debugging port.');
  let page;
  while (!page && Date.now() < deadline) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri'));
    if (!page) await new Promise((r) => setTimeout(r, 200));
  }
  if (!page) throw new Error('No Tauri page.');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForLoadState('load');
  timing.origin = page.url();
  await page.evaluate(harness);
  timing.startupMs = await page.evaluate(() => window.cznoWarm());
  const out = {};
  for (const file of job.images) {
    const name = path.basename(file);
    const t = Date.now();
    out[name] = await page.evaluate(({ b64, request, resizeWidth }) => window.cznoReadB64(b64, request, resizeWidth), { b64: readFileSync(file).toString('base64'), request: job.request, resizeWidth: job.resizeWidth });
    timing.images[name] = Date.now() - t;
  }
  if (errors.length) throw new Error(errors.join('\n'));
  writeFileSync(outFile, JSON.stringify(out, null, 1), 'utf8');
  writeFileSync(`${outFile}.timing.json`, JSON.stringify(timing, null, 1), 'utf8');
} finally {
  if (browser) await browser.close().catch(() => {});
  child.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(data, { recursive: true, force: true });
}
