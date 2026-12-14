// The WebView counterpart of scripts/ocr-read-images.cjs: same job file, same reply file, but the
// screenshots are read by the WebView reader (src/scanner/web/readImage.ts) inside Microsoft Edge,
// the engine WebView2 (and so Tauri on Windows) uses. Tauri feasibility spike (REVIEW-012).
//   node scripts/scan-spike/ocr-read-images-webview.mjs <job.json> <out.json>
// job.json: { "request": <ScreenReadRequest>, "images": ["C:\\...\\4.png", ...], "resizeWidth"?: 1920 }
// Also writes <out.json>.timing.json: engine start-up and per-image times.
import { rolldown } from 'rolldown';
import { chromium } from 'playwright-core';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [jobFile, outFile] = process.argv.slice(-2);
const job = JSON.parse(readFileSync(jobFile, 'utf8'));

const bundler = await rolldown({ input: path.join(root, 'scripts', 'scan-spike', 'harness-entry.ts'), platform: 'browser', logLevel: 'silent' });
const { output } = await bundler.generate({ format: 'iife' });
await bundler.close();
const harness = output[0].code;

const nm = path.join(root, 'node_modules');
const routes = [
  ['/tesseract/', path.join(nm, 'tesseract.js', 'dist')],
  ['/core/', path.join(nm, 'tesseract.js-core')],
  ['/ocr/', path.join(nm, '@tesseract.js-data', 'eng', '4.0.0_best_int')],
];
const types = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.gz': 'application/gzip' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (file) => {
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  };
  if (url.pathname === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><meta charset="utf-8"><script src="/harness.js"></script>');
  if (url.pathname === '/harness.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(harness);
  if (url.pathname === '/img') return send(job.images[Number(url.searchParams.get('i'))]);
  for (const [prefix, dir] of routes) if (url.pathname.startsWith(prefix)) return send(path.join(dir, path.normalize(url.pathname.slice(prefix.length)).replace(/^([/\\])+/, '')));
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const timing = { engine: (await browser.version()), startupMs: 0, images: {} };
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/${process.env.CZNO_OCR_WORKERS ? `?workers=${encodeURIComponent(process.env.CZNO_OCR_WORKERS)}` : ''}`);
  await page.waitForFunction(() => window.cznoReady === true);
  if (process.env.CZNO_RESAMPLE) await page.evaluate((k) => window.cznoKernel(k), process.env.CZNO_RESAMPLE);
  timing.startupMs = await page.evaluate(() => window.cznoWarm());
  const out = {};
  for (let i = 0; i < job.images.length; i++) {
    const name = path.basename(job.images[i]);
    const t = Date.now();
    out[name] = job.wire
      ? await page.evaluate(({ i, request }) => window.cznoReadWire(`/img?i=${i}`, request), { i, request: job.request })
      : await page.evaluate(({ i, request, resizeWidth }) => window.cznoRead(`/img?i=${i}`, request, resizeWidth), { i, request: job.request, resizeWidth: job.resizeWidth });
    timing.images[name] = Date.now() - t;
  }
  if (errors.length) throw new Error(errors.join('\n'));
  writeFileSync(outFile, JSON.stringify(out, null, 1), 'utf8');
  writeFileSync(`${outFile}.timing.json`, JSON.stringify(timing, null, 1), 'utf8');
} finally {
  await browser.close();
  server.close();
}
