// Headless recommendation preview/apply check. Reads an account into disposable browser storage only.
// Usage from app/: node scripts/bughunt/recommendation-preview.mjs <account.json>
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
const root = process.cwd();
if (!process.argv[2]) throw new Error('Supply a local account JSON file; it is never modified.');
const json = fs.readFileSync(process.argv[2], 'utf8');
const out = path.resolve(root, '../my-data/bughunt/recommendation-preview-2026-10-26');
fs.mkdirSync(out, { recursive: true });
const socket = net.createServer();
await new Promise(r => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port;
await new Promise(r => socket.close(r));
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
let browser;
const results = [];
try {
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise(r => setTimeout(r, 300)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const [width, height] of [[1920, 1080], [1600, 900], [1080, 680]]) for (const theme of ['dark', 'eye-saver']) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByTestId('nav-dashboard').waitFor();
    await page.evaluate(async ({ json, theme }) => {
      const a = JSON.parse(json); a.settings.theme = theme;
      a.characters.adelheid.activeProfileId = 'adelheid--prydwen-offensive';
      delete a.optimizerConfigs.adelheid;
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('czno-optimizer', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      await new Promise((resolve, reject) => { const tx = db.transaction('docs', 'readwrite'); tx.objectStore('docs').put(JSON.stringify(a), 'account'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      db.close();
    }, { json, theme });
    await page.reload(); await page.getByTestId('nav-dashboard').waitFor();
    await page.getByRole('button', { name: 'I understand', exact: true }).click({ timeout: 1000 }).catch(() => {});
    await page.getByTestId('nav-characters').click();
    await page.getByTestId('char-card-adelheid').click();
    await page.getByTestId('tab-recs').click();
    const snapshot = () => page.evaluate(async () => { const { useApp } = await import('/src/state/store.ts'); const a = useApp.getState().account; return { active: a.characters.adelheid.activeProfileId, config: JSON.stringify(a.optimizerConfigs.adelheid), inventory: JSON.stringify(a.inventory) }; });
    const before = await snapshot();
    const current = await page.getByTestId('recommendation-current-rank').innerText();
    await page.getByTestId('profile-item').filter({ hasText: 'Sproot' }).click();
    const preview = await page.getByTestId('recommendation-preview-rank').innerText();
    assert.deepEqual(await snapshot(), before, 'Browsing must not change active selection, settings or inventory');
    assert.equal(await page.getByTestId('recommendation-current-rank').innerText(), current);
    assert.match(preview, /100%/);
    const flags = await page.evaluate(`(${fs.readFileSync(path.join(root, 'scripts/bughunt/checks.js'), 'utf8')})()`);
    assert.deepEqual(flags, []);
    await page.screenshot({ path: path.join(out, `${width}-${theme}-preview.png`) });
    await page.getByTestId('set-active-profile').click();
    const after = await snapshot();
    assert.equal(after.active, 'adelheid--sproot');
    assert.equal(after.inventory, before.inventory);
    assert.equal((await page.getByTestId('recommendation-current-rank').innerText()).replace('Active build:', '').trim(), preview.replace('This recommendation:', '').trim());
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(out, `${width}-${theme}-applied.png`) });
    results.push({ width, height, theme, current, preview, flags, errors });
    await page.close();
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`${results.length} preview/apply cases passed; screenshots in ${out}`);
} finally { await browser?.close(); vite.kill(); }
