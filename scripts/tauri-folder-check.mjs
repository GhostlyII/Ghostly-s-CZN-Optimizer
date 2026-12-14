// Opens only this preview's folders. Run after claiming the physical screen in Foam.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const exe = path.resolve(process.argv[2]);
const output = path.resolve(process.argv[3]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czno folder check '));
const docs = path.join(path.dirname(exe), 'docs');
const expected = {
  'app.openDataFolder': path.join(root, 'data'),
  'app.openLogsFolder': path.join(root, 'data', 'logs'),
  'backups.openFolder': path.join(root, 'data', 'backups'),
  'app.openDocs': docs,
};
// Enumerate and close only these exact preview/test folders, preserving preexisting windows.
function explorerWindows(close = false, preserve = []) {
  const script = `
    $targets = @(($env:CZNO_FOLDER_CHECK_ROOT + '\\data'), ($env:CZNO_FOLDER_CHECK_ROOT + '\\data\\logs'), ($env:CZNO_FOLDER_CHECK_ROOT + '\\data\\backups'), $env:CZNO_FOLDER_CHECK_DOCS)
    $keep = @($env:CZNO_FOLDER_CHECK_KEEP -split ',')
    @((New-Object -ComObject Shell.Application).Windows() | ForEach-Object {
      try {
        $folderPath = $_.Document.Folder.Self.Path
        if ($targets -contains $folderPath) {
          [pscustomobject]@{ hwnd = [string]$_.HWND; path = $folderPath }
          if ($env:CZNO_FOLDER_CHECK_CLOSE -eq '1' -and $keep -notcontains [string]$_.HWND) { $_.Quit() }
        }
      } catch {}
    }) | ConvertTo-Json -Compress
  `;
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, CZNO_FOLDER_CHECK_ROOT: root, CZNO_FOLDER_CHECK_DOCS: docs,
      CZNO_FOLDER_CHECK_CLOSE: close ? '1' : '0', CZNO_FOLDER_CHECK_KEEP: preserve.join(',') },
  }).trim();
  const result = JSON.parse(text || '[]');
  return Array.isArray(result) ? result : [result];
}
const port = await new Promise(resolve => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});
const preexisting = explorerWindows().map(window => window.hwnd);
const child = spawn(exe, [], {
  windowsHide: true,
  stdio: 'ignore',
  env: {
    ...process.env,
    CZNO_USER_DATA_DIR: root,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
  },
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { exe, root, checks: [], gameInput: false };
let browser;
let page;
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 750 });
      page = browser.contexts().flatMap(context => context.pages()).find(page => page.url().includes('tauri'));
      if (page) break;
      await browser.close();
      browser = undefined;
    } catch {}
    if (child.exitCode !== null) throw new Error(`Preview exited: ${child.exitCode}`);
    await sleep(150);
  }
  if (!page) throw new Error('Preview WebView not ready');
  await page.locator('#boot').waitFor({ state: 'hidden', timeout: 30000 });
  report.info = await page.evaluate(() => window.czno.app.info());
  for (const action of ['app.openDataFolder', 'app.openLogsFolder', 'backups.openFolder', 'app.openDocs']) {
    try {
      await page.evaluate(action => window.__TAURI_INTERNALS__.invoke('desktop_request', { action }), action);
      const deadline = Date.now() + 8000;
      let opened;
      while (!opened && Date.now() < deadline) {
        opened = explorerWindows().find(window => window.path.toLowerCase() === expected[action].toLowerCase());
        if (!opened) await sleep(200);
      }
      if (!opened) throw new Error('Explorer did not show the expected folder');
      report.checks.push({ action, ok: true, expected: expected[action], actual: opened.path });
    } catch (error) {
      report.checks.push({ action, ok: false, error: String(error) });
    }
  }
  report.ok = report.checks.every(check => check.ok);
} catch (error) {
  report.ok = false;
  report.error = String(error);
} finally {
  try { explorerWindows(true, preexisting); }
  catch (error) { report.cleanupError = String(error); }
  if (page) {
    await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' })).catch(() => {});
    const deadline = Date.now() + 6000;
    while (child.exitCode === null && Date.now() < deadline) await sleep(100);
  }
  if (browser) await browser.close();
  if (child.exitCode === null) child.kill();
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
