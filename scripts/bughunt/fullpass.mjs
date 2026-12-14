// Full bug pass (CZN - Full Bug Pass Plan, 2026-10-25): walks every page, tab, view switch and dialog at
// 1600×900, 1080×680 and 1920×1080 in dark and light, scrolls every scroll area, takes screenshots and flags
// what checks.js finds plus page errors. Nothing in the game is touched: helper Start buttons, file pickers,
// exports and destructive confirmations are never pressed (dialogs are opened, then cancelled).
//
//   node scripts/bughunt/fullpass.mjs --visible --exe <exe>   the real app, once, on a throwaway data copy
//   node scripts/bughunt/fullpass.mjs                          headless Edge on the dev server (re-checks)
// Options: --sizes 1600x900,1080x680  --themes dark  --only characters,optimizer  --account <account.json>
// --only scopes the main, empty and sample walks. --full keeps exhaustive empty/sample tours.
// --parallel runs the viewport/theme combinations in separate headless browsers.
// Output: ..\my-data\bughunt\<stamp>-fullpass\ (findings.json, <size>-<theme>\NNN-<state>.png).
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(app, 'package.json'));
const { chromium } = require('playwright-core');
const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : def);
const visibleRun = args.includes('--visible');
const testData = path.join(os.homedir(), 'Documents', 'Ghostlys CZN Optimizer (Test)', 'CZN-Optimizer-Data');
const sizes = opt('sizes', '1600x900,1080x680,1920x1080').split(',').map((s) => s.split('x').map(Number));
const themeLabels = new Map([['dark', 'Dark'], ['eye-saver', 'Eye-saver'], ['high-contrast', 'High contrast']]);
const themes = opt('themes', 'dark,eye-saver,high-contrast').split(',').map((theme) => ['light', 'paper'].includes(theme) ? 'eye-saver' : theme);
const only = opt('only', '') ? opt('only', '').split(',') : null;
const full = args.includes('--full');
const parallel = args.includes('--parallel');
if (parallel && visibleRun) throw new Error('--parallel is headless only');
const workerIndex = process.env.CZNO_RENDER_WORKER;
const runTours = process.env.CZNO_RENDER_SKIP_TOURS !== '1';
const inScope = (pageKey) => !only || only.includes(pageKey);
const tourInScope = (pageKey) => full || inScope(pageKey);
const actionTimeoutMs = 3000;
const navigationTimeoutMs = 45000;
const dashboardTimeoutMs = 30000;
const optimizerWaitMs = 10000;
if (sizes.some((size) => size.length !== 2 || size.some((n) => !Number.isSafeInteger(n) || n < 1)) ||
    themes.some((theme) => !themeLabels.has(theme)) ||
    new Set(sizes.map((size) => size.join('x'))).size !== sizes.length || new Set(themes).size !== themes.length) {
  throw new Error('Use distinct widthxheight sizes and dark/eye-saver/high-contrast themes');
}
const startedAt = performance.now();
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + (visibleRun ? '-fullpass-visible' : '-fullpass-headless');
const out = opt('out', path.join(app, '..', 'my-data', 'bughunt', stamp));
fs.mkdirSync(out, { recursive: true });
const checks = fs.readFileSync(path.join(app, 'scripts', 'bughunt', 'checks.js'), 'utf8');
/** Picks an option of a searchable dropdown by its value (the app's SearchSelect), not a native select. */
async function pickSearchOption(page, testId, value) {
  await page.getByTestId(testId).click();
  await page.locator(`[role=option][data-value="${value}"]`).first().click();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timings = { navigation: 0, waits: 0, captures: 0 };
const findings = { started: new Date().toISOString(), mode: visibleRun ? 'visible' : 'headless', window: null, notes: [], states: [], timings };
async function timed(phase, action) {
  const start = performance.now();
  try { return await action(); }
  finally { timings[phase] += performance.now() - start; }
}
const note = (text) => {
  findings.notes.push(text);
  console.log('NOTE ' + text);
};
const findingsName = (index) => index === undefined ? 'findings.json' : '.findings-worker-' + index + '.json';
const save = () => fs.writeFileSync(path.join(out, findingsName(workerIndex)), JSON.stringify(findings, null, 1));
function summarize() {
  findings.finished = new Date().toISOString();
  findings.wallMs = performance.now() - startedAt;
  save();
  const flagged = findings.states.filter((state) => state.problems.length || state.pageErrors.length).length;
  console.log('\n' + findings.states.length + ' states, ' + flagged + ' with flags. ' + out);
  const phases = Object.entries(timings).map(([name, ms]) => name + ' ' + (ms / 1000).toFixed(2) + 's');
  console.log('Timings' + (parallel ? ' (sum of workers)' : '') + ': ' + phases.join(', ') + '; wall ' + (findings.wallMs / 1000).toFixed(2) + 's');
}

// ---------------------------------------------------------------- start the app
let proc = null;
let vite = null;
let browser;
let page;
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); }); });

async function startVisible() {
  const exe = opt('exe', path.join(app, 'src-tauri', 'target', 'release', 'ghostly-czn-optimizer.exe'));
  const folder = path.join(os.homedir(), 'Documents', 'Ghostlys CZN Optimizer (Bug Pass)');
  fs.rmSync(folder, { recursive: true, force: true });
  const data = path.join(folder, 'CZN-Optimizer-Data');
  fs.mkdirSync(data, { recursive: true });
  const copy = path.join(folder, 'Ghostlys-CZN-Optimizer-bugpass.exe');
  fs.copyFileSync(exe, copy);
  // the owner's test data, without WebView cache, sync engine or the saved window (so the default size shows).
  for (const f of ['data', 'profiles', 'portraits', 'profiles.json', 'shared-settings.json'])
    if (fs.existsSync(path.join(testData, f))) fs.cpSync(path.join(testData, f), path.join(data, f), { recursive: true });
  const port = await freePort();
  proc = spawn(copy, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'ignore' });
  for (let i = 0; i < 80 && !browser; i++) {
    await sleep(500);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
  }
  if (!browser) throw new Error('Could not connect to the app.');
  for (let i = 0; i < 40 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((pg) => pg.url().includes('tauri.localhost')) ?? null;
    if (!page) await sleep(250);
  }
  await page.getByTestId('nav-dashboard').waitFor({ timeout: 60000 });
  findings.dataFolder = data;
}

async function startServer() {
  // Each browser gets the loopback listener owned by its worker. Listen readiness
  // comes from Vite and app readiness comes from Edge, with no shell HTTP probe.
  const { createServer } = await import('vite');
  const rootKey = createHash('sha256').update(app).digest('hex').slice(0, 12);
  const cacheKey = workerIndex === undefined ? 'serial' : sizes[0].join('x') + '-' + themes[0];
  vite = await createServer({
    root: app,
    cacheDir: path.join(app, 'node_modules', '.vite', 'render', rootKey, cacheKey),
    // The installed Vite merges away an inline watch:null. Ignore the entire
    // tree instead: opening Windows file watchers starves HTTP during a render.
    server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: { ignored: () => true } },
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Vite did not open a loopback listener');
  return 'http://127.0.0.1:' + address.port + '/';
}

async function startHeadless() {
  const url = await timed('waits', startServer);
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  page = await browser.newPage({ viewport: { width: sizes[0][0], height: sizes[0][1] } });
  page.setDefaultTimeout(actionTimeoutMs);
  await openPage(url);
  // 5.0.127: the old fixed profile folder is gone; use --account, else the first Test profile that has an account file, else the
  // Test data's own account file. Without any, the pass runs on the app's empty and sample states only (said in the notes).
  const profilesDir = path.join(testData, 'profiles');
  const firstProfile = fs.existsSync(profilesDir)
    ? fs.readdirSync(profilesDir).map((d) => path.join(profilesDir, d, 'data', 'account.json')).find((f) => fs.existsSync(f))
    : undefined;
  const fallback = [firstProfile, path.join(testData, 'data', 'account.json')].find((f) => f && fs.existsSync(f));
  const account = opt('account', fallback ?? '');
  if (account === 'none') note('account seeding disabled');
  else if (account && fs.existsSync(account)) await seed(fs.readFileSync(account, 'utf8'));
  else note('no Test account file found: rendered without seeding (pass --account <account.json>)');
}
/** Headless only: puts an account file into the browser storage and reloads. */
async function seed(json) {
  // The running app writes its (empty) state back on its way out, which overwrote a seed made while it was still open and
  // made the reload come up with no characters. So leave the app first, write the seed on a plain same-origin page, then reload.
  const home = page.url();
  await timed('navigation', () => page.goto(new URL('/package.json', home).href, { waitUntil: 'domcontentloaded', timeout: navigationTimeoutMs }));
  await page.evaluate(async (j) => {
    await new Promise((res, rej) => {
      const r = indexedDB.open('czno-optimizer', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('backups'); };
      r.onsuccess = () => {
        const t = r.result.transaction('docs', 'readwrite');
        if (j === null) t.objectStore('docs').delete('account'); else t.objectStore('docs').put(j, 'account');
        t.oncomplete = res; t.onerror = rej;
      };
    });
  }, json);
  await openPage(home);
}

async function openPage(url) {
  try {
    const response = await timed('navigation', () => page.goto(url, { waitUntil: 'domcontentloaded', timeout: navigationTimeoutMs }));
    if (!response?.ok()) throw new Error('HTTP ' + (response?.status() ?? 'no response'));
    await timed('waits', async () => {
      await page.getByTestId('nav-dashboard').waitFor({ timeout: dashboardTimeoutMs });
      await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
    });
  } catch (error) {
    throw new Error('Headless Edge could not load ' + url + ': ' + error.message, { cause: error });
  }
}

async function ready() {
  await timed('waits', async () => {
    try {
      const handle = await page.waitForFunction(() =>
        document.fonts.status === 'loaded' &&
        !document.getAnimations().some((animation) =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime)),
      undefined, { timeout: 2500 });
      await handle.dispose();
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
      note(combo + ': still settling after 2.5 s');
    }
  });
}
const waitVisible = (locator, timeout = actionTimeoutMs) =>
  timed('waits', () => locator.waitFor({ state: 'visible', timeout }));
async function waitForResults(label) {
  try { await waitVisible(page.getByTestId('result-row').first(), optimizerWaitMs); }
  catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    note(label + ': no results within ' + optimizerWaitMs / 1000 + ' s');
  }
}
const capture = (options) => timed('captures', () => page.screenshot(options));

async function runParallel() {
  const combos = sizes.flatMap((size) => themes.map((theme) => ({ size, theme })));
  const slots = Math.min(combos.length, Math.max(1, Math.floor(os.availableParallelism() / 2)));
  // Each child writes its own findings while screenshots use their final combo directories.
  // Only the last child runs the extra tours, matching the serial order and avoiding duplicate captures.
  const forwarded = ['--out', out];
  if (only) forwarded.push('--only', only.join(','));
  if (full) forwarded.push('--full');
  for (const key of ['account', 'optchar']) if (args.includes('--' + key)) forwarded.push('--' + key, opt(key));
  let next = 0;
  const reports = new Array(combos.length);
  const failures = [];
  await Promise.all(Array.from({ length: slots }, async () => {
    while (next < combos.length) {
      const i = next++;
      const { size, theme } = combos[i];
      const tag = size.join('x') + '-' + theme;
      const file = path.join(out, findingsName(i));
      try {
        fs.rmSync(file, { force: true });
        await new Promise((resolve, reject) => {
          const child = spawn(process.execPath, [
            fileURLToPath(import.meta.url), ...forwarded, '--sizes', size.join('x'), '--themes', theme,
          ], {
            cwd: app, stdio: 'inherit', windowsHide: true,
            env: { ...process.env, CZNO_RENDER_WORKER: String(i), CZNO_RENDER_SKIP_TOURS: i === combos.length - 1 ? '0' : '1' },
          });
          child.once('error', reject);
          child.once('close', (code, signal) => code === 0 ? resolve() : reject(new Error('worker exited ' + (signal || code))));
        });
      } catch (error) {
        failures.push(tag + ': ' + error.message);
      }
      try {
        reports[i] = JSON.parse(fs.readFileSync(file, 'utf8'));
        fs.unlinkSync(file);
      } catch (error) {
        failures.push(tag + ': missing or unreadable findings: ' + error.message);
      }
    }
  }));
  findings.workers = slots;
  for (const report of reports) {
    if (!report) continue;
    findings.window ??= report.window;
    findings.states.push(...report.states);
    findings.notes.push(...report.notes);
    for (const phase of Object.keys(timings)) timings[phase] += report.timings[phase];
  }
  for (const failure of failures) note(failure);
  if (failures.length) process.exitCode = 1;
}

// ---------------------------------------------------------------- one screen state
const errors = [];
let combo = '';
let n = 0;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/** Checks and screenshots the current state, then every scroll area at its bottom (and back). */
async function state(name) {
  await ready();
  const dir = path.join(out, combo);
  fs.mkdirSync(dir, { recursive: true });
  const file = `${String(++n).padStart(3, '0')}-${slug(name)}`;
  const problems = await page.evaluate(`(${checks})()`).catch((e) => [{ kind: 'check failed', detail: String(e) }]);
  await capture({ path: path.join(dir, file + '.png') }).catch(() => {});
  const shots = [`${combo}/${file}.png`];
  // Scroll areas: the page, dialogs and anything big enough to hide content.
  const areas = await page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 120 && r.height > 80 && getComputedStyle(el).visibility !== 'hidden'; };
    const list = [...document.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el);
      return ['auto', 'scroll'].includes(cs.overflowY) && el.scrollHeight > el.clientHeight + 40 && vis(el);
    });
    // Innermost first is noisy; keep the biggest few.
    list.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
    return list.slice(0, 4).map((el, i) => { el.dataset.bugpassScroll = String(i); return i; });
  });
  for (const i of areas) {
    await page.evaluate((k) => {
      const el = document.querySelector('[data-bugpass-scroll="' + k + '"]');
      if (el) el.scrollTop = el.scrollHeight;
    }, i);
    await ready();
    const more = await page.evaluate(`(${checks})()`).catch(() => []);
    for (const p of more) if (!problems.some((q) => q.kind === p.kind && q.detail === p.detail)) problems.push({ ...p, where: `scrolled area ${i} at the bottom` });
    await capture({ path: path.join(dir, `${file}-scroll${i}.png`) }).catch(() => {});
    shots.push(`${combo}/${file}-scroll${i}.png`);
    await page.evaluate((k) => { const el = document.querySelector(`[data-bugpass-scroll="${k}"]`); if (el) el.scrollTop = 0; }, i);
  }
  const pageErrors = errors.splice(0);
  findings.states.push({ combo, name, shots, problems, pageErrors });
  const flag = problems.length + pageErrors.length;
  console.log(`${flag ? 'FLAG' : ' ok '} ${combo} ${name}${flag ? ` (${problems.length} layout, ${pageErrors.length} errors)` : ''}`);
  save();
}

// ---------------------------------------------------------------- helpers to move around
const go = async (id) => {
  await timed('navigation', async () => {
    // Assessment and Compare builds have no sidebar row any more (tabs on Inventory / Optimizer): use the tab or the Alt+5 shortcut.
    // Game Reader, Game data and Profiles sit in the folded "More" group (5.0.135).
    if ((await page.getByTestId(`nav-${id}`).count()) === 0 && (await page.getByTestId('nav-more').count()) > 0) {
      await page.getByTestId('nav-more').click();
    }
    if ((await page.getByTestId(`nav-${id}`).count()) === 0) {
      if (id === 'assessment') {
        await page.getByTestId('nav-inventory').click();
        await page.getByTestId('tab-assessment').click({ timeout: 3000 });
      } else if (id === 'compare') await page.keyboard.press('Alt+5');
      else throw new Error(`no nav row for ${id}`);
    } else await page.getByTestId(`nav-${id}`).click();
    await page.evaluate(() => document.querySelector('main.main')?.scrollTo(0, 0));
  });
  await ready();
};
const closeDialogs = async () => {
  for (let i = 0; i < 3 && (await page.locator('.modal, .drawer').count()) > 0; i++) {
    await page.keyboard.press('Escape');
    await ready();
  }
  // Escape not handled: the dialog's own Close / Cancel.
  for (let i = 0; i < 3 && (await page.locator('.modal, .drawer').count()) > 0; i++) {
    const b = page.locator('.modal, .drawer').last().getByRole('button', { name: /^(Cancel|Close|No|Not now|Done)$/ }).first();
    if (await b.count()) await b.click().catch(() => {});
    else await page.locator('.modal-head button, .drawer .modal-head button').last().click().catch(() => {});
    await ready();
  }
};
/** Clicks a control if it is there; otherwise records that it was not found (a lead for the review). */
async function tap(locator, what) {
  const l = locator.filter({ visible: true }).first();
  if (!(await l.count()) || !(await l.isVisible().catch(() => false))) {
    note(`${combo}: not found: ${what}`);
    return false;
  }
  try {
    await timed('waits', () => l.click({ timeout: actionTimeoutMs }));
    return true;
  } catch (error) {
    note(combo + ': could not click ' + what + ': ' + String(error).split('\n')[0]);
    return false;
  }
}
async function relicDetails(trigger, label) {
  if (!await tap(trigger, label)) return;
  const overlay = page.getByTestId('relic-overlay');
  await waitVisible(overlay);
  await state(label);
  await tap(overlay.getByTestId('relic-details-close'), 'Close relic Details');
  await overlay.waitFor({ state: 'hidden', timeout: actionTimeoutMs });
}

async function relicChoices(label) {
  const choices = page.locator('[data-testid^="advisor-slot-choices-"]');
  if (!await choices.count()) {
    note(`${combo}: no Suggested relic choices to open`);
    return;
  }
  for (const summary of await page.locator('[data-testid^="advisor-slot-choices-"][open] > summary').all()) await summary.evaluate((el) => el.click());
  const summary = choices.first().locator('summary');
  if (!await tap(summary, label)) return;
  await waitVisible(choices.first().locator('[data-testid^="advisor-slot-why-"]'));
  if (await page.locator('[data-testid^="advisor-slot-choices-"][open]').count() !== 1) {
    throw new Error('Expected one open Suggested relic choices panel');
  }
  await state(label);
  await summary.evaluate((el) => el.click());
}

/** Opens a dialog, records it, closes it. */
async function dialog(locator, name) {
  if (await tap(locator, name)) {
    await waitVisible(page.locator('.modal, .drawer, .popover, .menu, [role=menu], [role=dialog]').first()).catch(() => note(`${combo}: ${name}: no dialog opened`));
    await state(name);
    await closeDialogs();
  }
}
// Never pressed by the walk: they start helpers, write files, open pickers or change data for real.
const NEVER = /^(My picture|Start|Start over|Start sync|Mark in game|Equip for me|Restart as administrator|Erase all data|Delete|Withdraw|Apply|I accept|Remove|Choose file|Full backup|Inventory \(|Profiles & character|Build types & character|Saved builds$|Read text|Scan|Create backup|Restore)/;
/** Every view switch (segmented control, tab list) inside `scope`: each option once, then back to the first state. */
async function everySwitch(prefix, scope = page.locator('main.main')) {
  const groups = await scope.locator('.seg, .tabs, .section-nav, [role=tablist]').all();
  for (const g of groups) {
    if (!(await g.isVisible().catch(() => false))) continue;
    const tid = await g.getAttribute('data-testid');
    if (tid === 'theme-seg') continue;
    const buttons = await g.locator('button, a').all();
    let active = -1;
    for (let i = 0; i < buttons.length; i++) if (/\bon\b|active/.test((await buttons[i].getAttribute('class')) ?? '') || (await buttons[i].getAttribute('aria-selected')) === 'true') active = i;
    for (let i = 0; i < buttons.length; i++) {
      if (i === active) continue;
      const label = ((await buttons[i].innerText().catch(() => '')) || (await buttons[i].getAttribute('title')) || `option ${i + 1}`).trim().replace(/\s+/g, ' ');
      if (NEVER.test(label)) continue;
      if (!(await buttons[i].isVisible().catch(() => false))) continue;
      await buttons[i].click().catch(() => {});
      await state(`${prefix}: ${tid ? tid + ' ' : ''}${label}`);
    }
    if (active >= 0) await buttons[active].click().catch(() => {});
    await ready();
  }
}

// ---------------------------------------------------------------- the walk
const firstOwned = async () => {
  const card = page.locator('.char-card:not(.unowned)').first();
  return (await card.count()) ? card : page.locator('.char-card').first();
};
const PAGES = {
  async dashboard() {
    await go('dashboard');
    await state('Dashboard');
  },
  // 5.0.134 first-run tutorial: started from Settings, every step.
  async tour() {
    await go('settings');
    await tap(page.getByTestId('settings-restart-tour'), 'Restart Tutorial');
    for (let i = 0; i < 8; i++) {
      await ready();
      await state(`Tour step ${i + 1}`);
      if (i < 7) await tap(page.getByTestId('tour-next'), 'Tour: Next');
    }
    await tap(page.getByTestId('tour-next'), 'Tour: Finish');
  },
  async relics() {
    await go('relics');
    await state('Relics');
    await relicDetails(page.getByTestId('relic-details'), 'Relics: Details box open');
    // The compare tray: three pieces of the first slot group.
    const group = page.locator('[data-testid^="relic-group-"]').first();
    for (let i = 0; i < 2; i++) await tap(group.locator('[data-testid^="relic-compare-eq_"]').nth(i), `Compare relic ${i + 1}`);
    await state('Relics: compare with the Add area');
    for (let i = 2; i < 4; i++) await tap(group.locator('[data-testid^="relic-compare-eq_"]').nth(i), `Compare relic ${i + 1}`);
    await state('Relics: compare tray');
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
    // 5.0.127 kit-aware estimate: the owner's screenshot set (the three Branches + Rune Lance) for Adelheid (Defense-Based, heals with her
    // Ego card), Rossweisse with Flicker Blade (Unbound) (X-cost), Olga (DoT) and Nia (Extra Attack).
    const pick = async (testId, value, label) => {
      const el = page.getByTestId(testId);
      if (!(await el.count())) {
        note(`${combo}: ${label}: no ${testId}`);
      } else if (!(await el.evaluate((node, id) => node instanceof HTMLSelectElement && Array.from(node.options).some((option) => option.value === id), value))) {
        await pickSearchOption(page, testId, value).catch(() => note(`${combo}: ${label}: option ${value} missing`));
        await ready();
      } else {
        await timed('waits', () => el.selectOption(value)).catch(() => note(`${combo}: ${label}: option ${value} missing`));
        await ready();
      }
    };
    if (await page.getByTestId('relic-this-season').count()) await tap(page.getByTestId('relic-this-season'), 'New to Chaos off');
    const search = page.getByTestId('relic-search');
    for (const name of ['Branch of', 'Rune Lance']) {
      await search.fill(name);
      await ready();
      const buttons = page.locator('[data-testid^="relic-compare-eq_"]');
      const n = Math.min(await buttons.count(), name === 'Rune Lance' ? 1 : 3);
      for (let i = 0; i < n; i++) await tap(buttons.nth(i), `Compare ${name} ${i + 1}`);
    }
    await search.fill('');
    await pick('relic-damage-who', 'adelheid', 'character');
    await state('Relics: kit estimate, Adelheid');
    // 5.0.128: the card is picked from the card picker and the epiphany from chips.
    const pickCard = async (cardId) => {
      await tap(page.getByTestId('relic-damage-change-card'), 'Change card');
      await tap(page.getByTestId(`relic-card-option-${cardId}`), `card ${cardId}`);
    };
    await pick('relic-damage-who', 'rossweisse', 'character');
    await pickCard('c_30134_srt4');
    await tap(page.getByTestId('relic-damage-epiphany-5'), 'epiphany 5');
    await state('Relics: kit estimate, Rossweisse Unbound (X-cost)');
    await tap(page.getByTestId('relic-damage-epiphany-0'), 'epiphany back to base');
    await pick('relic-damage-who', 'olga', 'character');
    await state('Relics: kit estimate, Olga (DoT)');
    await pick('relic-damage-who', 'nia', 'character');
    await state('Relics: kit estimate, Nia (Extra Attack, heals)');
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
    // 5.0.128 (the owner's 5.0.127 screenshot): Amorphous Cube, Madman's Masterpiece, The Famished One's Belly, Flower of Dead Souls for Arabella's
    // Pathetic End; the Applies row and +0; then Veronica's card picker with the Ballistas, and Expand.
    for (const [id, name] of [['eq_pub_031', 'Amorphous Cube'], ['eq_chr_002', 'Madman'], ['eq_nih_003', 'Famished'], ['eq_nih_001', 'Flower of Dead Souls']]) {
      await search.fill(name);
      await ready();
      await tap(page.getByTestId(`relic-compare-${id}`), `Compare ${name}`);
    }
    await search.fill('');
    await pick('relic-damage-who', 'arabella', 'character');
    await pickCard('c_30115_eps');
    await state('Relics: Arabella, Pathetic End, Applies row');
    await pick('relic-damage-who', 'veronica', 'character');
    await tap(page.getByTestId('relic-damage-change-card'), 'Change card');
    await state('Relics: Veronica card picker');
    await page.keyboard.press('Escape');
    await ready();
    await tap(page.getByTestId('relic-compare-expand'), 'Expand');
    await state('Relics: compare expanded');
    await page.keyboard.press('Escape');
    await ready();
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
    // 5.0.129: statuses (Punishment, Agony, Vulnerable, Mark) for Adelheid (Exhaust) and Arabella (no Exhaust), keyword hover underline.
    for (const [id, name] of [['eq_dll_003', 'Flame of Purification'], ['eq_pub_002', 'Gastronomicon'], ['eq_pub_007', 'Sneering Dagger'], ['eq_pub_012', 'Torch of Wrath']]) {
      await search.fill(name);
      await ready();
      await tap(page.getByTestId(`relic-compare-${id}`), `Compare ${name}`);
    }
    await search.fill('Flame of Purification');
    await ready();
    await pick('relic-damage-who', 'adelheid', 'character');
    await state('Relics: status effects, Adelheid');
    // 5.0.130: every card in the picker (the owner's Adelheid screenshot), then a Shield card picked.
    await tap(page.getByTestId('relic-damage-change-card'), 'Change card');
    await state('Relics: Adelheid card picker, all cards');
    await tap(page.getByTestId('relic-card-option-c_1055_srt2'), "card Fairy's Protection");
    await state('Relics: Adelheid with a Shield card');
    await pickCard('c_1055_uni3');
    await pick('relic-damage-who', 'arabella', 'character');
    await state('Relics: status effects, Arabella');
    await search.fill('');
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
    // 5.0.131: the owner's Beryl screenshot (Bloodstone of the Void showed only its stat) plus Max HP and a draw-only piece.
    for (const [id, name] of [['eq_dll_007', 'Rune Code'], ['eq_chr_005', 'Chaos Scripture'], ['eq_chr_006', 'Bloodstone of the Void'], ['eq_pub_042', 'Sphere of Randomness']]) {
      await search.fill(name);
      await ready();
      const btn = page.getByTestId(`relic-compare-${id}`);
      if (await btn.count()) await tap(btn, `Compare ${name}`);
      else note(`${combo}: ${name} (${id}) not found`);
    }
    await search.fill('');
    await pick('relic-damage-who', 'beryl', 'character');
    await state('Relics: Beryl, Bloodstone of the Void');
    // 5.0.132: enemy level 135 and the worked-out Hit.
    await page.getByTestId('relic-enemy-level').fill('135');
    await ready();
    await tap(page.getByTestId('relic-damage-math-toggle'), 'Show the math');
    await state('Relics: Beryl, enemy level 135, Show the math');
    await tap(page.getByTestId('relic-damage-math-toggle'), 'Hide the math');
    await page.getByTestId('relic-enemy-level').fill('0');
    await ready();
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
    // 5.0.141: a stacking piece (Overloaded Power Engine, Bind) against Heart of the Jewel for Rossweisse: stack counter, Applies text, break-even line.
    for (const [id, name] of [['eq_ds05_007', 'Overloaded Power Engine'], ['eq_pub_036', 'Heart of the Jewel']]) {
      await search.fill(name);
      await ready();
      const btn = page.getByTestId(`relic-compare-${id}`);
      if (await btn.count()) await tap(btn.first(), `Compare ${name}`);
      else note(`${combo}: ${name} (${id}) not found`);
    }
    await search.fill('');
    await pick('relic-damage-who', 'rossweisse', 'character');
    await tap(page.getByTestId('relic-damage-epiphany-5'), 'epiphany 5');
    await state('Relics: Rossweisse, stack counter and break-even (max stacks)');
    const fewer = page.getByTestId('relic-stack-counter').first().getByRole('button', { name: /^Fewer/ });
    for (let i = 0; i < 6 && await fewer.isVisible() && await fewer.isEnabled(); i++) await fewer.click();
    await ready();
    await state('Relics: Rossweisse, stack counter lowered by 6');
    await tap(page.getByTestId('relic-damage-epiphany-0'), 'epiphany back to base');
    await tap(page.getByTestId('relic-compare-clear'), 'Clear the comparison');
  },
  async characters() {
    await go('characters');
    await state('Characters: Grid');
    await everySwitch('Characters');
    await tap(page.locator('main.main .chip', { hasText: /^\s*Passion\s*$/ }), 'element filter Passion');
    await tap(page.locator('main.main .chip', { hasText: /^\s*Striker\s*$/ }), 'class filter Striker');
    await state('Characters: filtered Passion + Striker');
    await tap(page.getByTestId('clear-char-filters'), 'Clear filters');
    const search = page.locator('main.main input[type=search], main.main input[placeholder*="earch"]').first();
    if (await search.count()) {
      await search.fill('ri');
      await state('Characters: search "ri"');
      await search.fill('zzzz');
      await state('Characters: search with no match');
      await search.fill('');
    } else note(`${combo}: Characters: no search box`);
    await dialog(page.getByTestId('clear-all-builds'), 'Characters: Reset all builds, first confirmation');
    await tap(page.getByRole('button', { name: 'Goals', exact: true }), 'Goals view');
    await dialog(page.locator('main.main').getByRole('button', { name: /Optimize roster/ }), 'Characters → Goals: Optimize roster');
    await tap(page.getByRole('button', { name: 'Grid', exact: true }), 'Grid view');
  },
  async character() {
    await go('characters');
    // --char <id> opens that character (5.0.142: a new character the test data does not own yet); else the first owned one.
    const pick = opt('char', '') ? page.locator(`main.main [data-char-id="${opt('char', '')}"]`).first() : null;
    await (pick && (await pick.count()) ? pick : await firstOwned()).click();
    await ready();
    await state('Character page');
    const tabs = await page.locator('main.main [role=tab]').all();
    for (const t of tabs) {
      const label = (await t.innerText()).trim();
      await t.click();
      await ready();
      await state(`Character page: ${label} tab`);
      if (/Settings/.test(label)) await dialog(page.locator('main.main').getByRole('button', { name: /New custom profile|Edit custom profile|New custom build type|Edit custom build type/ }), 'Character page: custom profile editor');
    }
    if (tabs.length) await tabs[0].click();
    await ready();
    // 5.0.136: Suggested relics open, with the shared Chaos picker (it stays open for the Optimizer page too).
    const advisor = page.getByTestId('relic-advisor-toggle').first();
    if (await advisor.count()) {
      await tap(advisor, 'Suggested relics');
      await ready();
      await state('Character page: Suggested relics open');
      // 5.0.138: a damage dealer (renoa, else the next known one) so the "Not a damage pick" marker on armor is rendered.
      await go('characters');
      let dd = null;
      for (const id of ['renoa', 'luke', 'tressa', 'veronica', 'rin']) {
        if ((await page.getByTestId(`char-card-${id}`).count()) > 0) { dd = id; break; }
      }
      if (dd && await tap(page.getByTestId(`char-card-${dd}`), `damage dealer ${dd}`)) {
        note(`${combo}: damage dealer used: ${dd}`);
        await ready();
        const t = page.getByTestId('relic-advisor-toggle').first();
        if ((await t.count()) && (await t.getAttribute('aria-expanded')) !== 'true') { await tap(t, 'Suggested relics (damage dealer)'); await ready(); }
        await state('Character page (damage dealer): suggested relics open');
      } else note(`${combo}: no damage dealer card found`);
    }
    await dialog(page.locator('main.main [data-testid^="slot-card-"]'), 'Character page: slot picker');
    await dialog(page.getByTestId('partner-select'), 'Character page: partner gallery');
    await dialog(page.getByTestId('partner-edit-stats'), 'Character page: partner Edit stats');
    // The showcase holds the portrait picker's buttons (they open a file picker, so they are not pressed).
    await dialog(page.getByTestId('char-showcase'), 'Character page: showcase');
    await dialog(page.locator('main.main').getByRole('button', { name: 'Save build', exact: true }), 'Character page: Save build');
    // An unowned character too (different empty states).
    await go('characters');
    const unowned = page.locator('.char-card.unowned').first();
    if (await unowned.count()) {
      await unowned.click();
      await state('Character page: a character you do not own');
    }
  },
  async partners() {
    await go('partners');
    await state('Partners');
    await everySwitch('Partners');
    await tap(page.getByTestId('partner-sort-dir'), 'sort direction');
    await state('Partners: sorted the other way');
    await tap(page.getByTestId('partner-sort-dir'), 'sort direction back');
    await dialog(page.locator('main.main').getByRole('button', { name: 'Edit progression' }), 'Partners: Edit progression');
  },
  async inventory() {
    await go('inventory');
    await state('Inventory: Grid');
    await everySwitch('Inventory');
    for (const f of ['I', 'Sets', 'Quality', 'Main stat', 'Sub-Stat', 'More']) {
      if (await tap(page.locator('main.main').getByRole('button', { name: f, exact: true }), `filter ${f}`)) {
        await state(`Inventory: filter menu ${f}`);
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 5);
        await ready();
      }
    }
    await dialog(page.getByTestId('inv-presets'), 'Inventory: Presets');
    await dialog(page.getByTestId('inv-add'), 'Inventory: Add Fragment (new)');
    await dialog(page.locator('main.main .frag').first(), 'Inventory: edit a fragment');
    // Everything selected: the bulk actions bar and the Tag dialog (Delete is never pressed).
    if (await tap(page.locator('main.main').getByRole('button', { name: 'Select all shown' }), 'Select all shown')) {
      await state('Inventory: all selected (bulk actions)');
      await dialog(page.locator('main.main').getByRole('button', { name: 'Tag', exact: true }), 'Inventory: Tag dialog');
      await tap(page.locator('main.main').getByRole('button', { name: 'Clear selection' }), 'Clear selection');
    }
    await dialog(page.locator('main.main .frag').first().getByRole('button', { name: /^Compare/ }), 'Inventory: Compare fragments');
    const search = page.locator('main.main input[type=search], main.main input[placeholder*="earch"]').first();
    if (await search.count()) {
      await search.fill('zzzz');
      await state('Inventory: search with no match');
      await search.fill('');
    }
    await tap(page.locator('main.main').getByRole('button', { name: 'Table', exact: true }), 'Table view');
    await dialog(page.locator('main.main [class^="rarity-"], main.main [class*=" rarity-"]').filter({ hasNot: page.locator('.frag') }), 'Inventory → Table: edit a fragment');
    await tap(page.locator('main.main').getByRole('button', { name: 'Grid', exact: true }), 'Grid view');
  },
  async assessment() {
    await go('assessment');
    await state('Assessment');
    for (const v of ['discard', 'spare', 'enhance', 'keep']) {
      await tap(page.getByTestId(`assess-${v}`).first(), `verdict ${v}`);
      await state(`Assessment: ${v}`);
    }
    // 5.0.136: the Options fold is closed by default; open it so its screen is captured.
    if (await tap(page.getByTestId('assess-watch-options').locator('summary').first(), 'Assessment: Options')) await state('Assessment: Options');
    await everySwitch('Assessment');
  },
  async optimizer() {
    await go('optimizer');
    await state('Optimizer: character picker');
    // --optchar <id> picks that character (5.0.143: Olga for the DoT / Fracture / Agony split); else the first one.
    const want = opt('optchar', '');
    const pick = want && (await page.getByTestId(`opt-pick-${want}`).count()) ? page.getByTestId(`opt-pick-${want}`) : page.locator('[data-testid^="opt-pick-"]').first();
    await tap(pick, want || 'first character');
    await ready();
    await state('Optimizer: settings');
    // Open every folded section.
    for (const d of await page.locator('main.main details:not([open]) > summary').all()) await d.click().catch(() => {});
    await state('Optimizer: every section open');
    await everySwitch('Optimizer');
    if (await tap(page.getByTestId('opt-run'), 'Run')) {
      await waitForResults(`${combo}: Optimizer`);
      await ready();
      await state('Optimizer: results');
      // 5.0.137: the results are a grid with the selected build pinned on top; pick the second row and sort one column.
      if (await tap(page.getByTestId('result-row').nth(1), 'results grid: second row')) await state('Optimizer: second result pinned');
      if (await tap(page.getByTestId('result-col-stat-critDmg'), 'results grid: sort by Crit DMG')) await state('Optimizer: results sorted by Crit DMG');
      // 5.0.137: Details start open below the grid; scroll to them instead of toggling (a tap would close them).
      if (await page.getByTestId('build-details').count()) { await page.getByTestId('build-details').scrollIntoViewIfNeeded().catch(() => {}); await state('Optimizer: result Details'); } else note(`${combo}: Optimizer: Details not shown`);
      await dialog(page.getByTestId('result-guided'), 'Optimizer: Equip in game dialog');
      await tap(page.getByTestId('result-more').first(), 'More actions'); // 5.0.136: Save build and Compare in detail live in the More menu
      await dialog(page.getByTestId('result-save'), 'Optimizer: Save build');
      await dialog(page.getByTestId('result-equip'), 'Optimizer: Equip on <character> confirmation');
      await tap(page.getByTestId('result-more').first(), 'More actions');
      if (await tap(page.getByRole('button', { name: 'Compare in detail' }), 'Compare in detail')) await state('Optimizer: Compare in detail');
    }
  },
  async compare() {
    await go('compare');
    await state('Compare builds');
    if (await page.getByTestId('cmp-right').count()) {
      await page.getByTestId('cmp-right').click().catch(() => {});
      const opts = page.locator('[role=option]');
      const n = await opts.count();
      if (n > 1) await opts.nth(n - 1).click().catch(() => {});
      await state('Compare builds: two different builds');
    } else note(`${combo}: Compare builds: no build pickers`);
  },
  async teams() {
    await go('account');
    await state('Teams');
    await tap(page.getByTestId('weak-all'), 'All attributes');
    await tap(page.getByTestId('find-teams'), 'Find recommended teams');
    await ready();
    await state('Teams: recommended teams');
    const who = page.getByTestId('teams-for-select');
    if ((await who.locator('option').count()) > 1) await who.selectOption({ index: 1 });
    await tap(page.getByTestId('teams-for-find'), 'Find teams for');
    await ready();
    await state('Teams: teams for one character');
    // 5.0.125: right-click > Open in Teams for a damage dealer and a support (the redesigned ranked rows), and both planners.
    for (const id of ['hilde', 'tiphera']) {
      await go('characters');
      const portrait = page.locator(`main.main [data-char-id="${id}"]`).first();
      if (await portrait.count()) {
        await portrait.click({ button: 'right' }).catch(() => note(`${combo}: could not right-click ${id}`));
        await tap(page.getByTestId('char-menu-teams'), 'Open in Teams');
        await ready();
        await state(`Teams: Open in Teams ${id}`);
      } else note(`${combo}: no portrait for ${id}`);
    }
    await go('account');
    for (const label of ['Full-Scale Offensive', 'The Great Rift']) {
      await tap(page.getByTestId('teams-mode').getByText(label, { exact: true }), label);
      await state(`Teams: ${label}`);
    }
    await tap(page.getByTestId('teams-mode').getByText('Chaos', { exact: true }), 'Chaos');
  },
  async import() {
    await go('import');
    await state('Import / Export');
    await everySwitch('Import');
  },
  async scan() {
    await go('scan');
    await state('Game Reader');
    await everySwitch('Game Reader');
  },
  async data() {
    await go('data');
    await state('Game data: Overview');
    await everySwitch('Game data');
  },
  async profiles() {
    await go('profiles');
    await state('Profiles');
    if (!visibleRun) return; // Profiles need the desktop app.
    await dialog(page.getByTestId('profile-add'), 'Profiles: Add an account');
    await dialog(page.locator('main.main').getByRole('button', { name: /^Rename/ }), 'Profiles: Rename');
  },
  async settings() {
    await go('settings');
    await state('Settings');
    await everySwitch('Settings');
  },
  // Pre-1.0 UI round (2026-12-03): every shared navigation row, one explicit entry each. A click that does not change the
  // selected destination is reported as a page error on that state (so it shows as a FLAG), not just a screenshot.
  async navigation() {
    const isOn = async (el) =>
      (await el.getAttribute('aria-selected')) === 'true' || !!(await el.getAttribute('aria-current')) || /\bon\b/.test((await el.getAttribute('class')) ?? '');
    const fail = (msg) => errors.push(`navigation: ${msg}`);
    /** Clicks every tab / link of one row, asserts it became the selected one (and, for tab lists, that the panel now belongs to it). */
    const visitAll = async (list, name, { panel = true, skip = null } = {}) => {
      if (!(await list.count())) return note(`${combo}: not found: ${name}`);
      const items = await list.first().locator('[role=tab], a, button').all();
      if (items.length < 2) note(`${combo}: ${name}: only ${items.length} option(s)`);
      for (let i = 0; i < items.length; i++) {
        const label = ((await items[i].innerText().catch(() => '')) || `option ${i + 1}`).trim().replace(/\s+/g, ' ');
        if (NEVER.test(label) || (skip && skip.test(label))) continue;
        if (!(await items[i].isVisible().catch(() => false))) continue;
        await items[i].scrollIntoViewIfNeeded().catch(() => {});
        await items[i].click({ timeout: 4000 }).catch((e) => fail(`${name}: could not click ${label}: ${String(e).split('\n')[0]}`));
        await ready();
        if (!(await isOn(items[i]))) fail(`${name}: "${label}" was clicked but is not the selected option`);
        if (panel && (await items[i].getAttribute('role')) === 'tab') {
          // Check the panel this tab controls (not the first panel on the page) is shown and labelled by it.
          const controls = await items[i].getAttribute('id');
          const panelId = await items[i].getAttribute('aria-controls');
          const target = panelId ? page.locator(`[id="${panelId}"]`) : null;
          const owner = target && (await target.count()) ? await target.getAttribute('aria-labelledby') : null;
          if (owner !== controls) fail(`${name}: "${label}" selected but the panel still belongs to another tab`);
        }
        await state(`${name}: ${label}`);
      }
    };
    // Settings: every section link (the page scrolls to the section and the link becomes the current location).
    await go('settings');
    await visitAll(page.getByTestId('settings-tabs'), 'Settings sections', { panel: false });
    // Inventory <-> Fragment Analysis.
    await go('inventory');
    await tap(page.getByTestId('tab-assessment'), 'tab Fragment Analysis');
    if (!(await page.getByTestId('page-assessment').count())) fail('Inventory -> Fragment Analysis: the Fragment Analysis page did not open');
    await state('Navigation: Fragment Analysis tab');
    await tap(page.getByTestId('tab-inventory'), 'tab Inventory');
    if (!(await page.getByTestId('page-inventory').count())) fail('Fragment Analysis -> Inventory: the Inventory page did not open');
    await state('Navigation: Inventory tab');
    // Fragment editor open (Add Fragment), with the Stat / Value / Rolls header, then closed again.
    if (await tap(page.getByTestId('inv-add'), 'Add Fragment')) {
      await page.getByTestId('fragment-editor').waitFor({ timeout: 4000 }).catch(() => fail('Add Fragment: the Fragment editor did not open'));
      if (!(await page.getByTestId('sub-line-head').count())) fail('Fragment editor: the Stat / Value / Rolls header row is missing');
      await state('Navigation: Fragment editor open');
      await closeDialogs();
      if (await page.getByTestId('fragment-editor').count()) fail('Fragment editor: did not close');
    }
    // Optimizer <-> Compare builds: needs a comparison, made with Run then More > Compare in detail.
    await go('optimizer');
    await tap(page.locator('[data-testid^="opt-pick-"]').first(), 'first character');
    await ready();
    if (await tap(page.getByTestId('opt-run'), 'Run')) {
      await waitForResults(`${combo}: navigation`);
      await tap(page.getByTestId('result-more').first(), 'More actions');
      if (await tap(page.getByRole('button', { name: 'Compare in detail' }), 'Compare in detail')) {
        await ready();
        if (!(await page.getByTestId('page-compare').count())) fail('Compare in detail: the Compare builds page did not open');
        await state('Navigation: Compare builds tab');
        await tap(page.getByTestId('tab-optimizer'), 'tab Optimizer');
        if (!(await page.getByTestId('page-optimizer').count())) fail('Compare builds -> Optimizer: the Optimizer page did not open');
        await state('Navigation: back on the Optimizer tab');
        await tap(page.getByTestId('tab-compare'), 'tab Compare builds');
        if (!(await page.getByTestId('page-compare').count())) fail('Optimizer -> Compare builds: the Compare builds page did not open');
        await state('Navigation: Compare builds tab again');
      } else note(`${combo}: navigation: no comparison could be made (Compare in detail missing)`);
    }
    // Relics: all four sections.
    await go('relics');
    await visitAll(page.getByTestId('relic-section'), 'Relics sections');
    // Game Data: all nine sections.
    await go('data');
    await visitAll(page.locator('[role=tablist][aria-label="Game data sections"]'), 'Game data sections');
    // Character page: every section.
    await go('characters');
    await (await firstOwned()).click();
    await ready();
    await visitAll(page.locator('[role=tablist][aria-label="Character sections"]'), 'Character sections');
    // Game Reader: both modes (never Start).
    await go('scan');
    await visitAll(page.getByTestId('reader-tabs'), 'Game Reader tasks');
    // Teams: three modes.
    await go('account');
    await visitAll(page.getByTestId('teams-mode'), 'Teams modes');
    await tap(page.getByTestId('teams-mode').getByRole('tab').first(), 'Teams: back to the first mode');
  },
  async everywhere() {
    await go('dashboard');
    await page.keyboard.press('Control+k');
    await ready();
    await state('Quick search (Ctrl+K)');
    await page.keyboard.type('ol');
    await state('Quick search: "ol"');
    await page.keyboard.press('Escape');
    await closeDialogs();
    const collapse = page.locator('[data-testid="sidebar-collapse"], .sidebar button[title*="ollapse"], .sidebar button[aria-label*="ollapse"]').first();
    if (await tap(collapse, 'sidebar collapse')) {
      await state('Sidebar collapsed');
      await tap(page.locator('[data-testid="sidebar-collapse"], .sidebar button[title*="xpand"], .sidebar button[aria-label*="xpand"], .sidebar button[title*="ollapse"]'), 'sidebar expand');
    }
    for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
    await state('Keyboard: focus after 6 Tabs');
  },
};

async function walk() {
  for (const [name, fn] of Object.entries(PAGES)) {
    if (!inScope(name)) continue;
    try {
      await closeDialogs();
      await fn();
    } catch (e) {
      note(`${combo}: ${name} stopped: ${String(e).split('\n')[0]}`);
      await capture({ path: path.join(out, combo, `stopped-${name}.png`) }).catch(() => {});
    }
  }
}

async function setTheme(theme) {
  await go('settings');
  await page.getByTestId('theme-seg').getByRole('button', { name: themeLabels.get(theme), exact: true }).click();
  await waitVisible(page.locator(`html[data-theme="${theme}"]`));
  await ready();
}

// ---------------------------------------------------------------- run
async function runSerial() {
  if (visibleRun) await startVisible();
  else await startHeadless();
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
  await page.getByRole('button', { name: 'I understand' }).click({ timeout: 3000 }).catch(() => {});

  // Step 0: the window's first-start size, and Reset window size.
  findings.window = await page.evaluate(() => ({ inner: [innerWidth, innerHeight], outer: [outerWidth, outerHeight], dpr: devicePixelRatio, screen: [screen.availWidth, screen.availHeight] }));
  note(`window at start: ${JSON.stringify(findings.window)}`);
  if (visibleRun) {
    await go('settings');
    await tap(page.getByTestId('reset-window-size'), 'Reset window size');
    await ready();
    const after = await page.evaluate(() => [innerWidth, innerHeight]);
    note(`after Reset window size: inner ${after.join('×')}`);
    const saved = path.join(findings.dataFolder, 'window.json');
    note(`window.json after reset: ${fs.existsSync(saved) ? fs.readFileSync(saved, 'utf8') : 'missing'}`);
  }

  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    for (const theme of themes) {
      combo = `${w}x${h}-${theme}`;
      n = 0;
      await setTheme(theme);
      console.log(`\n=== ${combo}`);
      await walk();
    }
  }

  if (runTours) await walkTours();
}

const emptyPages = [
  ['dashboard'], ['characters'], ['partners'], ['inventory'], ['assessment'],
  ['optimizer'], ['compare'], ['account', 'teams'], ['scan'],
];
const sampleLandingPages = ['dashboard', 'characters', 'inventory', 'assessment'];
const sampleDetailPages = ['optimizer', 'character', 'inventory', 'teams'];

async function walkTours() {
  const empty = emptyPages.filter(([nav, owner = nav]) => tourInScope(owner));
  const sampleLanding = sampleLandingPages.filter(tourInScope);
  const sample = sampleLanding.length || sampleDetailPages.some(tourInScope);
  if (!empty.length && !sample) return;

  // Empty states and the sample inventory use a separate context at the main size in dark.
  combo = 'empty-1600x900-dark';
  n = 0;
  await page.setViewportSize({ width: 1600, height: 900 });
  await setTheme('dark');
  if (visibleRun) {
    await go('profiles');
    await tap(page.getByTestId('profile-add'), 'Add an account');
    await page.getByTestId('profile-name').fill('Empty bug pass');
    await page.getByTestId('profile-name-save').click();
    await ready();
    await tap(page.getByRole('button', { name: 'Open it' }), 'Open it');
    await ready();
    await page.getByTestId('nav-dashboard').waitFor();
  } else {
    const fresh = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const url = page.url();
    page = await fresh.newPage();
    page.setDefaultTimeout(actionTimeoutMs);
    page.on('pageerror', (e) => errors.push('page error: ' + e.message));
    await openPage(url);
    await page.getByRole('button', { name: 'I understand' }).click({ timeout: 3000 }).catch(() => {});
  }
  for (const [id] of empty)
    try { await go(id); await state(`No data: ${id}`); } catch (e) { note(`empty ${id}: ${e}`); }
  if (!sample) return;
  await go('dashboard');
  if (await tap(page.getByTestId('load-sample'), 'Load sample inventory')) {
    combo = 'sample-1600x900-dark';
    n = 0;
    await ready();
    for (const id of sampleLanding)
      try { await go(id); await state(`Sample inventory: ${id}`); } catch (e) { note(`sample ${id}: ${e}`); }
    // 5.0.137: the Test data owns no characters, so the results grid is only reachable with the sample (every character owned).
    if (tourInScope('optimizer')) try {
      await go('optimizer');
      await tap(page.locator('[data-testid^="opt-pick-"]').first(), 'sample: first character');
      await ready();
      if (await tap(page.getByTestId('opt-run'), 'sample: Run')) {
        await waitForResults('sample: Optimizer');
        await ready();
        await state('Sample inventory: Optimizer results grid');
        if (await tap(page.getByTestId('result-row').nth(1), 'sample: second row')) await state('Sample inventory: second result pinned');
        if (await tap(page.getByTestId('result-col-stat-critDmg'), 'sample: sort by Crit DMG')) await state('Sample inventory: results sorted by Crit DMG');
        if (await tap(page.getByTestId('result-row-details').nth(1), 'sample: row i (Details)')) { await ready(); await state('Sample inventory: result Details'); } else note('sample: Details not shown');
      }
    } catch (e) { note(`sample optimizer: ${e}`); }
    // 5.0.138: the first character above is a support (guide goal); a second run for a damage-goal character shows the Build CV column,
    // the Crit balance tile and the two-column Details. Renoa (dps, kit basis), else the first tile that is not the support.
    if (tourInScope('optimizer')) try {
      await go('optimizer');
      // "Choose a character..." in the character select brings the portrait picker back.
      await pickSearchOption(page, 'opt-character', '').catch(() => note('sample: damage goal: could not open the character picker'));
      await ready();
      // Known damage dealers, in order; the first one with a tile is used (and logged).
      let tile = null;
      // --optchar <id> first (5.0.143: Olga for the DoT / Fracture / Agony split).
      for (const id of [...(opt('optchar', '') ? [opt('optchar', '')] : []), 'renoa', 'luke', 'tressa', 'veronica', 'rin']) {
        if ((await page.getByTestId(`opt-pick-${id}`).count()) > 0) { tile = page.getByTestId(`opt-pick-${id}`); note(`sample: damage-goal character: ${id}`); break; }
      }
      if (!tile) note('sample: no known damage dealer tile found');
      if (tile && await tap(tile, 'sample: damage-goal character')) {
        await ready();
        if (await tap(page.getByTestId('opt-run'), 'sample: Run (damage goal)')) {
          await waitForResults('sample: Optimizer (damage goal)');
          await ready();
          await state('Sample inventory: Optimizer grid (damage goal)');
          if (await tap(page.getByTestId('result-row-details').first(), 'sample: row 1 i (Details, damage goal)')) {
            await ready();
            // With Show advanced details off only the summary tiles, the note and "Now ➤ this build" show; capture that first, then open "More details".
            await state('Sample inventory: Details (damage goal, collapsed)');
            if (await page.getByTestId('details-more').count()) { await tap(page.getByTestId('details-more'), 'sample: More details'); await ready(); }
            await state('Sample inventory: Details (damage goal)');
            // 5.0.143: the damage split card (DoT row with Fracture and Agony under it) scrolled into view.
            if (await page.getByTestId('details-parts').count()) { await page.getByTestId('details-parts').scrollIntoViewIfNeeded().catch(() => {}); await ready(); await state('Sample inventory: damage split'); }
          } else note('sample: Details (damage goal) not shown');
          if (await tap(page.getByTestId('result-col-cv'), 'sample: sort by Build CV')) await state('Sample inventory: Optimizer sorted by Build CV');
          else note('sample: no Build CV column (not a kit damage goal?)');
        }
      }
    } catch (e) { note(`sample optimizer (damage goal): ${e}`); }
    // 5.0.141: relics entered by hand for Rossweisse (Crown of Corruption = card-limited line, Overloaded Power Engine = stack counter), the
    // Combat-only bonuses Relics rows, Fully buffed, the Stats view switch and the Suggestions note; then the character page with the same relics.
    if (tourInScope('optimizer') || tourInScope('character')) try {
      await go('optimizer');
      await pickSearchOption(page, 'opt-character', '').catch(() => note('sample: relics: could not open the character picker'));
      await ready();
      if (await tap(page.getByTestId('opt-pick-rossweisse'), 'sample: Rossweisse')) {
        await ready();
        for (const [slot, id, name] of [
          ['armor', 'eq_ds05_005', 'Crown of Corruption'],
          ['accessory', 'eq_ds05_007', 'Overloaded Power Engine'],
        ]) {
          if (!await tap(page.getByTestId(`savedata-change-${slot}`), `sample: choose ${slot} relic`)) continue;
          const input = page.getByTestId(`savedata-manual-${slot}`);
          await input.fill(name);
          await page.locator(`[role=option][data-value="${id}"]`).click({ timeout: actionTimeoutMs });
          await tap(page.getByTestId(`savedata-change-${slot}`), `sample: close ${slot} editor`);
        }
        await ready();
        await page.getByTestId('savedata-card').scrollIntoViewIfNeeded().catch(() => {});
        if (tourInScope('optimizer')) {
          await state('Sample inventory: Optimizer, relics entered by hand');
          await relicDetails(page.getByTestId('savedata-open-armor').locator('.rtile-face'),
            'Optimizer: Save Data relic Details box open');
          const advice = page.getByTestId('relic-advisor-toggle').first();
          if (await advice.count() && await advice.getAttribute('aria-expanded') !== 'true') await tap(advice, 'Suggested relics');
          await relicChoices('Optimizer: Suggested relic Choices and conditions open');
          const pick = page.getByTestId('advisor-pick-open-weapon');
          if (await pick.isVisible()) await pick.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          if (await tap(pick, 'Suggested weapon pop-up') && await tap(page.getByTestId('relic-pop-math-toggle'), 'Suggested Show the math')) {
            await state('Optimizer: Suggested relic pop-up with math open');
          }
          await page.keyboard.press('Escape');
          // The header row also holds the Fully buffed label, so click its chevron (a text click can land on the label and tick the switch).
          await page.locator('div.card.tight > div.row', { hasText: 'Combat-only bonuses' }).first().locator('svg').first().click().catch(() => note('sample: Combat-only bonuses header not found'));
          await ready();
          const lines = page.getByTestId('relic-lines');
          if (await lines.count()) await lines.scrollIntoViewIfNeeded();
          else note('sample: no Relics rows in Combat-only bonuses');
          await state('Sample inventory: Combat-only bonuses with relic lines');
          if (await tap(page.getByTestId('fully-buffed-switch'), 'sample: Fully buffed on')) {
            await ready();
            await state('Sample inventory: Combat-only bonuses, Fully buffed');
            await tap(page.getByTestId('fully-buffed-switch'), 'sample: Fully buffed off');
          }
          if (await tap(page.getByTestId('opt-run'), 'sample: Run (Rossweisse with relics)')) {
            await waitForResults('sample: Rossweisse');
            await ready();
            await page.getByTestId('opt-stat-view').scrollIntoViewIfNeeded().catch(() => {});
            await state('Sample inventory: Optimizer grid, In combat view, Suggestions note');
            await page.getByTestId('opt-stat-view').getByText('Before combat', { exact: true }).click().catch(() => note('sample: Before combat segment not found'));
            await ready();
            await state('Sample inventory: Optimizer grid, Before combat view');
            await page.getByTestId('opt-stat-view').getByText('In combat', { exact: true }).click().catch(() => {});
          }
        }
      }
      if (tourInScope('character')) {
        await go('characters');
        await tap(page.getByTestId('char-view').getByRole('button', { name: 'Grid', exact: true }), 'sample: character grid');
        const tile = page.getByTestId('char-card-rossweisse');
        if (await tile.count()) {
          await tile.click();
          await ready();
          await state('Sample inventory: Rossweisse character page (stats with relic lines, Suggested relics bar)');
          const relics = page.getByRole('button', { name: 'Relics & set effects', exact: true });
          if (await relics.count() && await relics.getAttribute('aria-expanded') !== 'true') await tap(relics, 'Relics & set effects');
          await relicDetails(page.getByTestId('savedata-open-armor').locator('.rtile-face'),
            'Character page: Save Data relic Details box open');
          await relicChoices('Character page: Suggested relic Choices and conditions open');
        } else note('sample: Rossweisse tile not found on Characters');
      }
    } catch (e) { note(`sample relics (5.0.141): ${e}`); }
    if (tourInScope('inventory')) try {
      await go('inventory');
      await page.getByTestId('inv-sort').first().selectOption('cv').catch(() => note('sample: no Crit Value sort option'));
      await ready();
      await state('Sample inventory: inventory sorted by Crit Value');
    } catch (e) { note(`sample inventory by Crit Value: ${e}`); }
    if (tourInScope('teams')) try {
      // 5.0.143: every character owned, Justice: the game's suggested boss teams (Rossweisse, Blazebell, Dahlia) among the guide teams.
      await go('account');
      await tap(page.getByTestId('weak-justice'), 'Justice');
      await tap(page.getByTestId('find-teams'), 'Find recommended teams');
      await ready();
      await state('Sample teams: Justice');
    } catch (e) { note(`sample teams: ${e}`); }
  }
}

try {
  const unknown = only?.filter((name) => !Object.hasOwn(PAGES, name));
  if (unknown?.length) throw new Error('Unknown page key: ' + unknown.join(', '));
  if (parallel) await runParallel();
  else await runSerial();
} catch (error) {
  note('run stopped: ' + String(error).split('\n')[0]);
  process.exitCode = 1;
} finally {
  if (visibleRun && proc) {
    try { execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch { /* gone */ }
  } else await browser?.close().catch(() => {});
  await vite?.close().catch((error) => note('Vite shutdown: ' + error.message));
  summarize();
}
