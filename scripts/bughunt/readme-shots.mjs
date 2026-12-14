// README screenshots (5.0.134): headless Edge on the dev server, a FRESH browser profile and the app's own generated sample
// inventory (240 random fragments, every character marked owned): no account file, no real data, nothing in the game is touched.
//
//   node scripts/bughunt/readme-shots.mjs [--out docs/screenshots] [--size 1600x900]
//
// Gears three characters through the Optimizer so the Dashboard, character page and Optimizer show real grades, enters sample
// relics by hand for the first one (Save Data card, "Before combat" column) and walks the pages the README shows.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(app, 'package.json'));
const { chromium } = require('playwright-core');
const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : def);
const out = path.resolve(app, opt('out', 'docs/screenshots'));
const [W, H] = opt('size', '1600x900').split('x').map(Number);
// --only main,teams,tutorial (default: all). Teams and tutorial need only the sample inventory, not the geared characters.
const want = (n) => !opt('only', '') || opt('only', '').split(',').includes(n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); }); });
const port = await freePort();
const vite = spawn(process.execPath, [path.join(app, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: app, stdio: 'ignore' });
const url = `http://127.0.0.1:${port}/`;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(url)).ok) break; } catch { /* not up yet */ }
  await sleep(500);
}
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const notes = [];
// Game artwork is blurred in the pictures (portraits, piece / relic / card art), the interface around it stays sharp: the README shows what
// the app looks like without reproducing the game's art (the owner, 2026-11-29). --no-censor keeps the art (private use only).
const censorOn = !args.includes('--no-censor');
const censor = () =>
  page.evaluate(() => {
    for (const img of document.querySelectorAll('img')) {
      const r = img.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      if (size < 8) continue;
      img.style.filter = `blur(${Math.max(3, Math.round(size / 6))}px) saturate(0.75)`;
    }
    // Art used as a CSS background (cards, banners) is swapped for a flat gradient so the text on top stays sharp.
    for (const el of document.querySelectorAll('*')) {
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg.includes('url(')) el.style.backgroundImage = 'linear-gradient(135deg, #3a3560, #1d2a46)';
    }
    // The app version and the game-data date are left blank, so the pictures stay valid for every release (the owner, 2026-11-29).
    const fixes = [
      [/Global server, game version of [\d-]+ \(game files ripped on that day\)\./g, 'Global server.'],
      [/Game data \d{4}\.\d{2}\.\d{2}/g, ''],
      [/\bv\d+\.\d+\.\d+(?:-beta\.\d{10})?\b/g, ''],
    ];
    // React writes such a line as several text pieces ("Game data " + date), so whole elements without child elements are matched.
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length) continue;
      const before = el.textContent ?? '';
      let t = before;
      for (const [re, to] of fixes) t = t.replace(re, to);
      if (t !== before) el.textContent = t;
    }
  });
const shot = async (name, locator) => {
  await sleep(500);
  if (censorOn) await censor().catch(() => {});
  const file = path.join(out, `${name}.png`);
  try {
    if (locator) await locator.screenshot({ path: file });
    else await page.screenshot({ path: file });
    console.log('saved', name, `${Math.round(fs.statSync(file).size / 1024)} KB`);
  } catch (e) {
    notes.push(`${name}: ${String(e).split('\n')[0]}`);
  }
};
const go = async (id, pageId = id) => {
  await page.getByTestId(`nav-${id}`).click();
  await page.getByTestId(`page-${pageId}`).waitFor({ timeout: 15000 });
  await sleep(600);
};
const palette = async (text) => {
  await page.keyboard.press('Control+K');
  const input = page.getByPlaceholder(/Go to a page or character/);
  await input.waitFor();
  await input.fill(text);
  await sleep(200);
  await input.press('Enter');
  await sleep(700);
};

try {
  await page.goto(url);
  await page.getByTestId('nav-dashboard').waitFor();
  await page.getByRole('button', { name: 'I understand' }).click({ timeout: 2000 }).catch(() => {});
  // Dark theme.
  await go('settings');
  await page.getByTestId('theme-seg').getByRole('button', { name: 'Dark', exact: true }).click();
  await sleep(400);
  // Sample inventory (the app's own generator).
  await go('dashboard');
  await page.getByTestId('load-sample').click();
  await sleep(2000);

  if (want('main')) {
  // Gear three characters through the Optimizer.
  const gear = async (name, withRelics) => {
    await palette(`Optimize ${name}`);
    await page.getByTestId('page-optimizer').waitFor();
    if (withRelics) {
      const pick = async (slot, id, star) => {
        // 1.0: the relic picker is a search box (open the slot's editor, open the list, click the option, close the editor).
        const change = page.getByTestId(`savedata-change-${slot}`);
        if (await change.isVisible().catch(() => false)) await change.click();
        const input = page.getByTestId(`savedata-manual-${slot}`);
        await input.click();
        await page.locator(`[role=option][data-value="${id}"]`).click({ timeout: 10000 });
        await page.getByTestId(`savedata-manual-star-${slot}`).selectOption(String(star));
        if (await change.isVisible().catch(() => false)) await change.click();
      };
      await pick('weapon', 'eq_p_inv_002', 5); // Shell Bug Horn: +20% Critical Damage
      await pick('armor', 'eq_nih_004', 5); // Contaminated Helmet: +12% Defense, +6% Max HP
      await pick('accessory', 'eq_sec_013', 5); // Verdant Shackles: +12% Attack and Defense
    }
    await page.getByTestId('opt-set-mode').getByRole('button', { name: 'Any sets' }).click();
    await sleep(300);
    await page.getByTestId('opt-run').click();
    await page.getByTestId('result-card').first().waitFor({ timeout: 90000 });
    await sleep(1200);
  };
  await gear('Nine', true);
  await shot('optimizer');
  await page.getByTestId('result-card').first().getByTestId('result-equip').click();
  await page.getByTestId('confirm-equip').click();
  await sleep(1200);
  for (const name of ['Arabella', 'Hilde']) {
    await gear(name, false);
    await page.getByTestId('result-card').first().getByTestId('result-equip').click();
    await page.getByTestId('confirm-equip').click();
    await sleep(1200);
  }

  // Dashboard, inventory, analysis.
  await go('dashboard');
  // Let the "Build equipped" notification go away before the picture.
  await page.locator('.toast').first().click({ timeout: 1500 }).catch(() => {});
  await sleep(2500);
  await shot('dashboard');
  await go('inventory');
  await shot('inventory');
  await page.getByTestId('tab-assessment').click();
  await page.getByTestId('page-assessment').waitFor();
  await shot('fragment-analysis');

  // Character page with the Save Data card and the Before combat column.
  await palette('Nine');
  await page.getByTestId('page-character').waitFor();
  await sleep(800);
  await shot('character');
  const card = page.getByTestId('savedata-card');
  if (await card.count()) { await card.scrollIntoViewIfNeeded(); await shot('save-data', card); }

  // Relics: the new-to-Chaos list and a comparison for Nine.
  await go('relics');
  await shot('relics');
  const group = page.locator('[data-testid^="relic-group-"]').first();
  for (let i = 0; i < 3; i++) await group.locator('[data-testid^="relic-compare-eq_"]').nth(i).click();
  await sleep(1200);
  await page.getByTestId('relic-damage-who').scrollIntoViewIfNeeded();
  await page.evaluate(() => { const m = document.querySelector('.main'); if (m) m.scrollTop -= 190; });
  await shot('relic-compare');

  }

  // Partner gallery (the "Select partner" picker on a character page).
  if (want('partners')) {
    await palette('Hilde');
    await page.getByTestId('page-character').waitFor();
    await page.getByRole('button', { name: /Select partner|Change partner/ }).first().click();
    await sleep(1200);
    await page.locator('.toast').first().click({ timeout: 1500 }).catch(() => {});
    await shot('partner-gallery');
    await page.keyboard.press('Escape');
  }

  // Teams.
  if (want('teams')) {
    await go('account', 'teams');
    await page.locator('.toast').first().click({ timeout: 1500 }).catch(() => {});
    await page.getByTestId('weak-all').click();
    await page.getByTestId('find-teams').click();
    await page.getByTestId('teams-results').locator('.team, [data-testid^="team-"]').first().waitFor({ timeout: 60000 }).catch(() => {});
    await sleep(1500);
    await shot('team-optimizer');
  }

  // The first-run tutorial (step 6, the Optimizer).
  if (want('tutorial')) {
  await go('settings');
  await page.getByTestId('settings-restart-tour').click();
  await page.getByTestId('tour-step-welcome').waitFor();
  for (let i = 0; i < 5; i++) { await page.getByTestId('tour-next').click(); await sleep(450); }
  await sleep(800);
  await shot('tutorial');
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await sleep(150); }
  }
} catch (e) {
  notes.push(`run stopped: ${String(e).split('\n')[0]}`);
} finally {
  await browser.close().catch(() => {});
  vite.kill();
  if (errors.length) console.log('PAGE ERRORS', [...new Set(errors)].slice(0, 5));
  if (notes.length) console.log('NOTES', notes);
  console.log('done ->', out);
}
