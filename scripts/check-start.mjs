// Start check, run by `npm run build` before the Tauri build (2026-10-25): opens the app in headless Edge from
// the Vite dev server and fails when it does not reach its sidebar or any page error appears. Unit tests do not
// render the whole app; 5.0.61-5.0.65 crashed on start (React hooks after an early return) and nothing noticed.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const { chromium } = require('playwright-core');

const port = await new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const n = s.address().port;
    s.close(() => resolve(n));
  });
});
const vite = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore', env: { ...process.env, CZNO_NO_WATCH: '1' } });
let browser;
let failed = '';
try {
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  try {
    await page.locator('.nav-item', { hasText: 'Dashboard' }).first().waitFor({ timeout: 30000 });
  } catch {
    failed = 'the app did not reach its sidebar';
  }
  await page.waitForTimeout(1000);
  // The crash guard (5.0.101) turns a page that fails to draw into a message instead of a blank window,
  // so open every sidebar page and fail on that message too.
  if (!failed) {
    const crashed = async () => (await page.locator('[data-testid=page-crash], [data-testid=app-crash]').count()) > 0;
    if (await crashed()) failed = 'the first page shows the crash guard';
    const ids = await page.locator('nav.nav [data-testid^=nav-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    for (const id of ids) {
      if (failed) break;
      await page.locator(`[data-testid=${id}]`).click();
      await page.waitForTimeout(300);
      if (await crashed()) failed = `${id.slice(4)} page shows the crash guard: ${(await page.locator('[role=alert]').first().innerText()).replace(/\s+/g, ' ').slice(0, 300)}`;
    }
  }
  if (errors.length) failed = `page error: ${errors.join(' | ')}`;
} catch (e) {
  failed = e instanceof Error ? e.message : String(e);
} finally {
  await browser?.close().catch(() => {});
  vite.kill();
}
if (failed) {
  console.error(`Start check failed: ${failed}`);
  process.exit(1);
}
console.log('Start check passed: the app opens and every sidebar page draws without errors.');
