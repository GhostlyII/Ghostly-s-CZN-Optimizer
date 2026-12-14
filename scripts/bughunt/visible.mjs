// Bug hunt, visible part (CZN - Bug Hunt Plan, 2026-10-24): drives the REAL exe through WebView2's remote
// debugging port, each scenario in its own throwaway copy (Documents\Ghostlys CZN Optimizer (Bug Hunt)\<name>),
// so no real or test data is touched. The app window appears on screen: run only when the owner says the PC is free.
//
// Usage (from the app folder):  node scripts/bughunt/visible.mjs <scenario|all> [--exe <path>]
// Scenarios: kill-mid-save, corrupt-file, two-instances, odd-folders, profiles, zoom-sweep, long-session
// Output: ..\my-data\bughunt\<date>\ (report.json, screenshots).
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecord } from '../artifact-record.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(app, 'package.json'));
const { chromium } = require('playwright-core');
const args = process.argv.slice(2);
const scenario = args[0] ?? 'all';
// The explicitly recorded latest build, never the highest version number.
const newest = readRecord(path.join(app, 'release-tauri'))?.latest.version;
const exe = args.includes('--exe') ? args[args.indexOf('--exe') + 1] : path.join(app, 'release-tauri', newest, `Ghostlys-CZN-Optimizer-${newest}.exe`);
const base = path.join(os.homedir(), 'Documents', 'Ghostlys CZN Optimizer (Bug Hunt)');
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '-' + scenario;
const out = path.join(app, '..', 'my-data', 'bughunt', stamp);
fs.mkdirSync(out, { recursive: true });
const report = [];
const note = (name, ok, detail = '') => {
  report.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = 9300;

/** A fresh copy of the exe in its own folder (portable: its data lives beside it). */
function workCopy(name, folder = path.join(base, name)) {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const copy = path.join(folder, path.basename(exe));
  fs.copyFileSync(exe, copy);
  return { folder, copy, data: path.join(folder, 'CZN-Optimizer-Data', 'data') };
}

/** Starts the copy with remote debugging and returns the app page. */
async function launch(copy) {
  const p = port++;
  const proc = spawn(copy, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${p}` }, detached: false, stdio: 'ignore' });
  let spawnError = null;
  proc.on('error', (e) => (spawnError = e));
  let browser = null;
  for (let i = 0; i < 60 && !browser; i++) {
    await sleep(500);
    if (spawnError) throw new Error(`The app did not start: ${spawnError.message}`);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${p}`).catch(() => null);
  }
  if (!browser) throw new Error('Could not connect to the app (remote debugging). Use the bug-hunt build fallback in the plan.');
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((pg) => pg.url().includes('tauri.localhost')) ?? null;
    if (!page) await sleep(250);
  }
  await page.getByTestId('nav-dashboard').waitFor({ timeout: 30000 });
  // First start: the disclaimer.
  await page.getByRole('button', { name: 'I understand' }).click({ timeout: 3000 }).catch(() => {});
  return { proc, browser, page };
}
const kill = (proc) => {
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
};
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});
const accountOk = (data) => {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(data, 'account.json'), 'utf8'));
    return { ok: true, fragments: doc.inventory?.length ?? 0 };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
};

const scenarios = {
  // 1. Kill the app at random moments while it saves; it must always come back with valid data.
  async 'kill-mid-save'() {
    const w = workCopy('kill-mid-save');
    let { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    await sleep(1500);
    for (let round = 0; round < 10; round++) {
      // Make a change that saves (favorite toggles on the first fragments), then kill after a random delay.
      await page.getByTestId('nav-inventory').click();
      await page.keyboard.press('Control+a').catch(() => {});
      await page.getByRole('button', { name: 'Toggle favorite' }).click().catch(() => {});
      await sleep(Math.floor(Math.random() * 900));
      kill(proc);
      const disk = accountOk(w.data);
      ({ proc, page } = await launch(w.copy));
      const loadError = await page.getByText('Your saved data could not be opened').count();
      note(`kill-mid-save round ${round + 1}`, disk.ok && loadError === 0, disk.ok ? `${disk.fragments} fragments on disk` : disk.error);
      if (loadError) await shot(page, `kill-mid-save-${round + 1}`);
    }
    kill(proc);
  },
  // 1. A damaged account file: the app keeps a copy and offers backups instead of losing everything.
  async 'corrupt-file'() {
    const w = workCopy('corrupt-file');
    let { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    await page.keyboard.press('Control+s');
    await sleep(1500);
    kill(proc);
    const file = path.join(w.data, 'account.json');
    const text = fs.readFileSync(file, 'utf8');
    for (const [name, damaged] of [['truncated', text.slice(0, text.length / 2)], ['empty', ''], ['not json', 'hello']]) {
      fs.writeFileSync(file, damaged);
      ({ proc, page } = await launch(w.copy));
      await sleep(1500);
      const recovery = (await page.getByText('Your saved data could not be opened').count()) + (await page.getByText('previous saved version was loaded').count());
      await shot(page, `corrupt-${name}`);
      note(`corrupt file (${name}) is recovered or offered for restore`, recovery > 0);
      kill(proc);
      fs.writeFileSync(file, text);
    }
  },
  // 1. Two copies of the same exe: the second must not open a second writer on the same data.
  async 'two-instances'() {
    const w = workCopy('two-instances');
    const first = await launch(w.copy);
    const second = spawn(w.copy, [], { stdio: 'ignore' });
    await sleep(6000);
    const exited = second.exitCode !== null;
    note('a second start of the same copy does not run alongside the first', exited, exited ? `exit ${second.exitCode}` : 'second process still running');
    kill(second);
    kill(first.proc);
  },
  // 1. Folders with spaces and other scripts in the name, and a very long path.
  async 'odd-folders'() {
    for (const [name, folder] of [
      ['unicode', path.join(base, 'Prüfung 日本語 & spaces')],
      // The exe stays under Windows' 260-character limit (Windows cannot start programs beyond it); the app's own
      // data and backup paths beside it go past 260.
      ['long path', (() => { const top = path.join(base, 'a-rather-long-folder-name-0', 'a-rather-long-folder-name-1', 'a-rather-long-folder-name-2'); return path.join(top, 'x'.repeat(Math.max(1, 235 - path.basename(exe).length - 1 - top.length - 1))); })()],
    ]) {
      try {
        const w = workCopy(name, folder);
        const { proc, page } = await launch(w.copy);
        await page.getByRole('button', { name: 'Load sample inventory' }).click();
        await page.keyboard.press('Control+s');
        await sleep(1500);
        const disk = accountOk(w.data);
        // A backup too (its path is the longest), from Settings.
        await page.getByTestId('nav-settings').click();
        await page.getByRole('button', { name: 'Create backup' }).click();
        await sleep(1500);
        const backups = fs.existsSync(path.join(w.data, 'backups')) ? fs.readdirSync(path.join(w.data, 'backups')).length : 0;
        note(`data folder: ${name}`, disk.ok && disk.fragments > 0 && backups > 0, `${disk.ok ? `${disk.fragments} fragments saved` : disk.error}; ${backups} backup(s); exe path ${w.copy.length} chars, backup folder ${path.join(w.data, 'backups').length}+ chars`);
        kill(proc);
      } catch (e) {
        note(`data folder: ${name}`, false, String(e));
      }
    }
  },
  // 2. Profiles in the real app: separate data, shared look, switching while the optimizer runs.
  async profiles() {
    const w = workCopy('profiles');
    let { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    await page.getByTestId('nav-settings').click();
    await page.getByRole('button', { name: 'Eye-saver', exact: true }).first().click();
    if ((await page.getByTestId('nav-profiles').count()) === 0) await page.getByTestId('nav-more').click(); // folded More group (5.0.135)
    await page.getByTestId('nav-profiles').click();
    await page.getByTestId('profile-add').click();
    await page.getByTestId('profile-name').fill('Alt');
    await page.getByTestId('profile-name-save').click();
    await page.getByRole('button', { name: 'Open it' }).click();
    // Opening a profile reloads the same window.
    await sleep(3000);
    await page.getByTestId('nav-dashboard').waitFor();
    const theme = await page.evaluate(() => document.documentElement.dataset.theme);
    const fragments = await page.getByTestId('statusbar').innerText();
    note('new profile starts empty', /\b0 fragments\b/.test(fragments), fragments);
    note('new profile shares the theme', theme === 'eye-saver', `theme ${theme}`);
    await shot(page, 'profiles-alt');
    // Back to Main while a search runs there: Main keeps its 240 fragments and the app stays usable.
    await page.getByTestId('nav-profiles').click();
    await page.getByTestId('profile-open-main').click();
    await sleep(3000);
    await page.getByTestId('nav-dashboard').waitFor();
    await page.getByTestId('nav-characters').click();
    await page.locator('.char-card').first().click();
    await page.getByRole('button', { name: 'Optimize', exact: true }).first().click();
    await page.getByTestId('opt-run').click();
    await sleep(300);
    await page.getByTestId('nav-profiles').click();
    const alt = await page.locator('[data-testid^="profile-open-p"]').first();
    await alt.click();
    await sleep(3000);
    await page.getByTestId('nav-dashboard').waitFor();
    note('switching profile during an optimizer search', /\b0 fragments\b|Nothing to save/.test(await page.getByTestId('statusbar').innerText()));
    await page.getByTestId('nav-profiles').click();
    await page.getByTestId('profile-open-main').click();
    await sleep(3000);
    await page.getByTestId('nav-dashboard').waitFor();
    const mainBar = await page.getByTestId('statusbar').innerText();
    note('Main keeps its data after the round trip', /240 fragments/.test(mainBar), mainBar.replace(/\s+/g, ' '));
    // Give Alt saved data (an empty profile has nothing to back up), then delete it from Main.
    await page.getByTestId('nav-profiles').click();
    await page.locator('[data-testid^="profile-open-p"]').first().click();
    await sleep(3000);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    await page.keyboard.press('Control+s');
    await sleep(1500);
    await page.getByTestId('nav-profiles').click();
    await page.getByTestId('profile-open-main').click();
    await sleep(3000);
    await page.getByTestId('nav-profiles').click();
    await page.getByRole('button', { name: /Delete/ }).first().click();
    await page.locator('.modal input').last().fill('Alt');
    await page.locator('.modal').getByRole('button', { name: 'Delete profile' }).click();
    await sleep(1500);
    const backups = fs.readdirSync(path.join(w.data, 'backups')).filter((f) => f.includes('deleted-profile-alt'));
    note('deleting a profile keeps a backup of it', backups.length === 1, backups.join(', '));
    note('the deleted profile folder is gone', !fs.existsSync(path.join(w.folder, 'CZN-Optimizer-Data', 'profiles')) || fs.readdirSync(path.join(w.folder, 'CZN-Optimizer-Data', 'profiles')).length === 0);
    await shot(page, 'profiles-after-delete');
    kill(proc);
  },
  // 7. The layout sweep inside the real app at zoom 50-200% (Ctrl+- / Ctrl+=).
  async 'zoom-sweep'() {
    const w = workCopy('zoom-sweep');
    const { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    const measure = fs.readFileSync(path.join(app, 'scripts', 'bughunt', 'measure.js'), 'utf8');
    const pages = ['dashboard', 'characters', 'partners', 'inventory', 'optimizer', 'compare', 'account', 'import', 'scan', 'data', 'profiles', 'settings'];
    for (const [label, keys] of [['50%', ['Control+0', 'Control+-', 'Control+-', 'Control+-', 'Control+-', 'Control+-']], ['100%', ['Control+0']], ['150%', ['Control+0', 'Control+=', 'Control+=', 'Control+=', 'Control+=', 'Control+=']], ['200%', ['Control+0', ...Array(10).fill('Control+=')]]]) {
      for (const k of keys) await page.keyboard.press(k);
      await sleep(500);
      const width = await page.evaluate(() => window.innerWidth);
      note(`zoom ${label}: page width ${width} CSS px`, true);
      if (label === '200%') await shot(page, 'zoom-200-proof');
      for (const id of pages) {
        if ((await page.getByTestId(`nav-${id}`).count()) === 0 && (await page.getByTestId('nav-more').count()) > 0) await page.getByTestId('nav-more').click(); // folded More group (5.0.135)
        await page.getByTestId(`nav-${id}`).click();
        await sleep(400);
        const problems = await page.evaluate(`(${measure})()`);
        if (problems.length) await shot(page, `zoom-${label}-${id}`);
        note(`zoom ${label}: ${id}`, problems.length === 0, problems.slice(0, 3).map((p) => p.kind + ': ' + p.detail).join(' | '));
      }
    }
    await page.keyboard.press('Control+0');
    kill(proc);
  },
  // 9. Leak probe: 40 optimizer searches; after every 10, a forced garbage collection, then the JS heap in use
  // and the number of worker threads. A real leak keeps growing after collection.
  async 'leak-probe'() {
    const w = workCopy('leak-probe');
    const { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    const cdp = await page.context().newCDPSession(page);
    await page.getByTestId('nav-characters').click();
    await page.locator('.char-card').first().click();
    await page.getByRole('button', { name: 'Optimize', exact: true }).first().click();
    const rows = [];
    for (let i = 1; i <= 40; i++) {
      await page.getByTestId('opt-run').click().catch(() => {});
      await page.locator('.result').first().waitFor({ timeout: 60000 }).catch(() => {});
      await sleep(500);
      if (i % 10 === 0) {
        await cdp.send('HeapProfiler.collectGarbage');
        await sleep(1000);
        const heap = await cdp.send('Runtime.getHeapUsage');
        const targets = (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'worker').length;
        const state = await page.evaluate(() => {
          const w = window;
          return { past: w.__czno_debug?.past ?? null };
        });
        rows.push({ runs: i, heapMB: Math.round(heap.usedSize / 1048576), workers: targets, ...state });
        console.log(`  after ${i} searches: heap ${rows.at(-1).heapMB} MB, workers ${targets}`);
      }
    }
    const grow = rows.at(-1).heapMB - rows[0].heapMB;
    note('JS heap after garbage collection stays flat over 40 searches', grow < 40, rows.map((r) => `${r.runs}:${r.heapMB}MB/${r.workers}w`).join(' '));
    kill(proc);
  },
  // 9. Where memory grows: the same loop as long-session for 8 minutes, memory per WebView2 process type.
  async 'memory-breakdown'() {
    const w = workCopy('memory-breakdown');
    const { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    const byType = () => {
      const json = execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${proc.pid} -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*memory-breakdown*') } | ForEach-Object { [pscustomobject]@{ t = $(if ($_.Name -ne 'msedgewebview2.exe') { 'app' } elseif ($_.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'browser' }); mb = [math]::Round($_.WorkingSetSize / 1MB) } } | ConvertTo-Json -Compress`], { encoding: 'utf8' });
      const sum = {};
      for (const r of [].concat(JSON.parse(json))) sum[r.t] = (sum[r.t] ?? 0) + r.mb;
      return sum;
    };
    const start = byType();
    console.log('  start', JSON.stringify(start));
    const until = Date.now() + 8 * 60000;
    while (Date.now() < until) {
      for (const id of ['characters', 'inventory', 'optimizer', 'account', 'dashboard']) {
        await page.getByTestId(`nav-${id}`).click();
        await sleep(800);
      }
      await page.getByTestId('nav-characters').click();
      await page.locator('.char-card').first().click();
      await page.getByRole('button', { name: 'Optimize', exact: true }).first().click();
      await page.getByTestId('opt-run').click().catch(() => {});
      await sleep(8000);
    }
    const end = byType();
    console.log('  end  ', JSON.stringify(end));
    note('memory per process type after 8 minutes', true, Object.keys(end).map((k) => `${k} ${start[k] ?? 0}->${end[k]} MB`).join(', '));
    kill(proc);
  },
  // 9. 5.0.51: after heavy use, 90 s idle must give the workers' memory back (renderer drops).
  async 'idle-release'() {
    const w = workCopy('idle-release');
    const { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    const renderer = () => {
      const t = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*idle-release*' -and $_.CommandLine -like '*--type=renderer*' } | Measure-Object -Property WorkingSetSize -Sum).Sum`], { encoding: 'utf8' });
      return Math.round(Number(t.trim()) / 1048576);
    };
    await page.getByTestId('nav-characters').click();
    await page.locator('.char-card').first().click();
    await page.getByRole('button', { name: 'Optimize', exact: true }).first().click();
    const until = Date.now() + 6 * 60000;
    while (Date.now() < until) {
      await page.getByTestId('opt-run').click().catch(() => {});
      await sleep(6000);
    }
    const busy = renderer();
    await sleep(90000);
    const idle = renderer();
    console.log(`  renderer after heavy use ${busy} MB, after 90 s idle ${idle} MB`);
    note('idle workers give memory back', idle < busy * 0.8, `${busy} MB -> ${idle} MB`);
    await page.getByTestId('opt-run').click();
    await page.locator('.result').first().waitFor({ timeout: 60000 });
    note('the next search still works after the workers were retired', (await page.locator('.result').count()) > 0);
    kill(proc);
  },
  // 9. 30 minutes of use: memory of the app and its WebView2 processes must not keep climbing.
  async 'long-session'() {
    const w = workCopy('long-session');
    const { proc, page } = await launch(w.copy);
    await page.getByRole('button', { name: 'Load sample inventory' }).click();
    const memory = () => {
      const csv = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${proc.pid} -or $_.ParentProcessId -eq ${proc.pid} -or $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*Bug Hunt*' } | Measure-Object -Property WorkingSetSize -Sum).Sum`], { encoding: 'utf8' });
      return Math.round(Number(csv.trim()) / 1048576);
    };
    const samples = [];
    const until = Date.now() + 30 * 60000;
    while (Date.now() < until) {
      for (const id of ['characters', 'inventory', 'optimizer', 'account', 'dashboard']) {
        await page.getByTestId(`nav-${id}`).click();
        await sleep(800);
      }
      await page.getByTestId('nav-characters').click();
      await page.locator('.char-card').first().click();
      await page.getByRole('button', { name: 'Optimize', exact: true }).first().click();
      await page.getByTestId('opt-run').click().catch(() => {});
      await sleep(8000);
      samples.push({ at: Math.round((Date.now() - until + 30 * 60000) / 60000), mb: memory() });
      console.log(`  minute ${samples.at(-1).at}: ${samples.at(-1).mb} MB`);
    }
    const first = samples.slice(1, 4).reduce((a, s) => a + s.mb, 0) / 3;
    const last = samples.slice(-3).reduce((a, s) => a + s.mb, 0) / 3;
    note('memory after 30 minutes', last < first * 1.5, `${Math.round(first)} MB -> ${Math.round(last)} MB`);
    fs.writeFileSync(path.join(out, 'memory.json'), JSON.stringify(samples, null, 1));
    kill(proc);
  },
};

const run = scenario === 'all' ? Object.keys(scenarios) : [scenario];
for (const name of run) {
  if (!scenarios[name]) throw new Error(`Unknown scenario ${name}. Known: ${Object.keys(scenarios).join(', ')}`);
  console.log(`\n=== ${name} ===`);
  try {
    await scenarios[name]();
  } catch (e) {
    note(name, false, String(e).split('\n')[0]);
  }
}
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log(`\n${report.filter((r) => r.ok).length}/${report.length} passed. Report: ${out}`);
