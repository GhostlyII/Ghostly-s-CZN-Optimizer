import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';

/**
 * Real mouse input through the shipped Tauri app's registered scan commands (window.czno.scan.*), into
 * controlled test windows only (scripts/scan-spike/test-window.ps1 logs every press/release it gets).
 * Also checks window picking and that a scan lowers, and ending it restores, the priority of the app
 * and its real WebView2 processes. Opt-in, because it moves the mouse and clicks for a few seconds:
 *   CZNO_E2E_INPUT=1 CZNO_TAURI_EXE=<exe> npx vitest run tests/scanner/tauriInputEndToEnd.test.ts
 * Never targets the game; runs the app on an empty temporary data folder.
 */
const exe = process.env.CZNO_TAURI_EXE;
const enabled = !!(process.env.CZNO_E2E_INPUT && exe && existsSync(exe));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = (s.address() as net.AddressInfo).port; s.close(() => resolve(n)); }); });

interface TestWindow { hwnd: string; log: string; child: ChildProcess }

async function openWindow(work: string, name: string, x: number, y: number, w: number, h: number): Promise<TestWindow> {
  const handle = join(work, `${name}.hwnd`);
  const log = join(work, `${name}.log`);
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(process.cwd(), 'scripts', 'scan-spike', 'test-window.ps1'), '-Width', String(w), '-Height', String(h), '-X', String(x), '-Y', String(y), '-HandleFile', handle, '-LogFile', log, '-Seconds', '40'], { windowsHide: true, stdio: 'ignore' });
  const until = Date.now() + 20000;
  while (!existsSync(handle) || !readFileSync(handle, 'utf8').trim()) {
    if (Date.now() > until) throw new Error('test window did not open');
    await wait(100);
  }
  await wait(400);
  return { hwnd: readFileSync(handle, 'utf8').trim(), log, child };
}
async function events(w: TestWindow): Promise<string[]> {
  await wait(400);
  return existsSync(w.log) ? readFileSync(w.log, 'utf8').split(/\r?\n/).filter(Boolean) : [];
}

/** The window in front right now. */
function foregroundHwnd(): string {
  const ps = `Add-Type -Name F -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();'; [W.F]::GetForegroundWindow().ToInt64()`;
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' }).stdout.trim();
}

/** Priority classes of the app process and all its descendants (the WebView2 processes). */
function treePriorities(rootPid: number): Record<string, string> {
  const ps = `$all = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name; $tree=@(${rootPid}); $i=0; while ($i -lt $tree.Count) { $p=$tree[$i]; $tree += @($all | Where-Object { $_.ParentProcessId -eq $p -and $tree -notcontains $_.ProcessId } | ForEach-Object { $_.ProcessId }); $i++ }; $out=@{}; foreach ($id in $tree) { try { $g = Get-Process -Id $id -ErrorAction Stop; $out["$id $($g.ProcessName)"] = "$($g.PriorityClass)" } catch {} }; $out | ConvertTo-Json -Compress`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
  return JSON.parse(r.stdout || '{}');
}

const scan = (page: Page, method: string, ...args: unknown[]) =>
  page.evaluate(async ({ method, args }) => (window as unknown as { czno: { scan: Record<string, (...a: unknown[]) => Promise<unknown>> } }).czno.scan[method](...args), { method, args }) as Promise<{ ok: boolean; result?: { status?: string; hwnd?: string } | null; error?: string }>;

describe.skipIf(!enabled)('Tauri app: clicks and drags through the registered scan commands', () => {
  it('lands exactly, refuses when not allowed, picks windows and restores priority', async () => {
    const work = mkdtempSync(join(tmpdir(), 'czno-input-e2e-'));
    const port = await freePort();
    const app = spawn(exe!, [], { windowsHide: true, stdio: 'ignore', env: { ...process.env, CZNO_USER_DATA_DIR: join(work, 'data-root'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } });
    const windows: TestWindow[] = [];
    let browser;
    try {
      const deadline = Date.now() + 90000;
      while (!browser && Date.now() < deadline) {
        try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }); } catch { await wait(200); }
      }
      expect(browser, 'debug port').toBeTruthy();
      let page: Page | undefined;
      while (!page && Date.now() < deadline) {
        page = browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri'));
        if (!page) await wait(200);
      }
      await page!.waitForLoadState('load');
      await page!.waitForFunction(() => !!(window as unknown as { czno?: unknown }).czno);
      const p = page!;

      const a = await openWindow(work, 'a', 200, 150, 800, 600);
      windows.push(a);
      // No scan yet.
      expect((await scan(p, 'click', a.hwnd, 1600, 1200, 200, 100)).result?.status).toBe('no-scan');
      expect(await events(a)).toEqual([]);

      const before = treePriorities(app.pid!);
      expect(Object.keys(before).length, JSON.stringify(before)).toBeGreaterThan(1);
      expect((await scan(p, 'begin', a.hwnd)).ok).toBe(true);
      const lowered = treePriorities(app.pid!);
      for (const [proc, cls] of Object.entries(lowered)) expect(cls, `${proc} while scanning`).toBe('BelowNormal');

      // Exact landing: reference 1600x1200 on an 800x600 window = half scale.
      const c = await scan(p, 'click', a.hwnd, 1600, 1200, 200, 100);
      expect(c.result?.status, JSON.stringify(c)).toBe('ok');
      expect(await events(a)).toEqual(['down 100 50', 'up 100 50']);
      const d = await scan(p, 'drag', a.hwnd, 1600, 1200, 400, 800, 400, 300);
      expect(d.result?.status, JSON.stringify(d)).toBe('ok');
      expect((await events(a)).slice(2)).toEqual(['down 200 400', 'up 200 150']);

      // Refusals: outside, another window than the scan's, non-numbers. Nothing reaches the window.
      expect((await scan(p, 'click', a.hwnd, 1600, 1200, 1600, 10)).result?.status).toBe('outside');
      expect((await scan(p, 'click', a.hwnd, 1600, 1200, -1, 10)).result?.status).toBe('outside');
      expect((await scan(p, 'drag', a.hwnd, 1600, 1200, 10, 10, 10, 5000)).result?.status).toBe('outside');
      expect((await scan(p, 'click', '1', 1600, 1200, 10, 10)).result?.status).toBe('no-scan');
      const nan = await scan(p, 'click', a.hwnd, 1600, 1200, Number.NaN, 10);
      expect(nan.ok === false || nan.result?.status === 'outside', JSON.stringify(nan)).toBe(true);
      expect(await events(a)).toHaveLength(4);

      // Another window in front (the player switched away): refused, nothing reaches either window.
      const b = await openWindow(work, 'b', 300, 250, 400, 300);
      windows.push(b);
      expect((await scan(p, 'click', a.hwnd, 1600, 1200, 200, 100)).result?.status).toBe('not-foreground');
      expect(await events(a)).toHaveLength(4);
      expect(await events(b)).toEqual([]);

      // Ending the scan: refused again, priorities back.
      expect((await scan(p, 'end')).ok).toBe(true);
      expect((await scan(p, 'click', a.hwnd, 1600, 1200, 200, 100)).result?.status).toBe('no-scan');
      expect(await events(a)).toHaveLength(4);
      // Checked at the end, so the picking check below still runs if this fails.
      const after = treePriorities(app.pid!);
      const notRestored = Object.entries(after).filter(([proc, cls]) => cls !== (before[proc] ?? 'Normal'));

      // Picking, as the player does it: the app is in front, the player then clicks into another window.
      for (const w of windows) w.child.kill();
      await wait(500);
      await scan(p, 'focusApp');
      await wait(500);
      const own = await p.evaluate(() => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string): Promise<string[]> } }).__TAURI_INTERNALS__.invoke('app_own_windows'));
      const fg = foregroundHwnd();
      const appInFront = own.includes(fg);
      const picking = scan(p, 'pickWindow');
      let settled = false;
      void picking.then(() => (settled = true));
      await wait(900);
      // With the app in front the picker keeps waiting: it never picks the app itself.
      if (appInFront) expect(settled, 'picker returned while the app was in front').toBe(false);
      const cwin = await openWindow(work, 'c', 400, 300, 500, 400);
      windows.push(cwin);
      const picked = await picking;
      expect(picked.ok).toBe(true);
      if (appInFront) expect(picked.result?.hwnd).toBe(cwin.hwnd);
      else expect(own).not.toContain(picked.result?.hwnd);
      console.log(JSON.stringify({ appInFront, picked: picked.result?.hwnd, testWindow: cwin.hwnd }));
      console.log(JSON.stringify({ before, lowered, after }));
      expect(notRestored, 'processes still lowered after the scan ended').toEqual([]);
    } finally {
      for (const w of windows) w.child.kill();
      if (browser) await browser.close().catch(() => undefined);
      app.kill();
      await wait(800);
      // The app/test windows may still hold files for a moment; a leftover temp folder is harmless.
      try { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* left in %TEMP% */ }
    }
  }, 300000);
});
