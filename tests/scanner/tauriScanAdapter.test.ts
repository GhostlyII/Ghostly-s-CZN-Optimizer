import { describe, expect, it } from 'vitest';
import { createTauriScan, type Invoke } from '@/scanner/tauri/scan';

/** The Tauri `scan.*` adapter's own logic, with a fake native side (no Tauri, no windows, no input). */
function fake(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const calls: [string, Record<string, unknown>][] = [];
  const invoke: Invoke = async <T>(cmd: string, args: Record<string, unknown> = {}) => {
    calls.push([cmd, args]);
    const h = handlers[cmd];
    if (!h) throw `unknown command ${cmd}`;
    return (await h(args)) as T;
  };
  return { invoke, calls };
}
const desktop = { ownWindowHandles: async () => ['111'], focusApp: async () => undefined, restartAsAdmin: async () => ({ ok: true as const, result: undefined }) };

describe('Tauri scan adapter', () => {
  it('turns native errors into { ok: false, error } like the Electron handlers', async () => {
    const { invoke } = fake({ scan_window: () => { throw 'Invalid window.'; } });
    const scan = createTauriScan(invoke, desktop);
    expect(await scan.window('x')).toEqual({ ok: false, error: 'Invalid window.' });
  });

  it('passes click and drag arguments through as numbers and returns the native status', async () => {
    const { invoke, calls } = fake({ scan_click: () => ({ status: 'no-scan', lastInput: 0 }), scan_drag: () => ({ status: 'outside', lastInput: 0 }) });
    const scan = createTauriScan(invoke, desktop);
    expect(await scan.click('42', 2560, 1440, 10, 20)).toEqual({ ok: true, result: { status: 'no-scan', lastInput: 0 } });
    expect(await scan.drag('42', 2560, 1440, 1, 2, 3, 4)).toEqual({ ok: true, result: { status: 'outside', lastInput: 0 } });
    expect(calls).toEqual([
      ['scan_click', { hwnd: '42', refWidth: 2560, refHeight: 1440, x: 10, y: 20 }],
      ['scan_drag', { hwnd: '42', refWidth: 2560, refHeight: 1440, x1: 1, y1: 2, x2: 3, y2: 4 }],
    ]);
  });

  it('picks the first other window with a client area, skipping this app, or gives up with null', async () => {
    const seq = [
      { hwnd: '111', exists: true, client: { x: 0, y: 0, width: 800, height: 600 } },
      { hwnd: '222', exists: true, client: { x: 0, y: 0, width: 0, height: 0 } },
      { hwnd: '333', exists: true, client: { x: 0, y: 0, width: 1920, height: 1080 } },
    ];
    let i = 0;
    const { invoke } = fake({ scan_foreground: () => seq[Math.min(i++, seq.length - 1)] });
    const scan = createTauriScan(invoke, desktop, { pickPollMs: 1 });
    expect(await scan.pickWindow()).toMatchObject({ ok: true, result: { hwnd: '333' } });
    const none = createTauriScan(fake({ scan_foreground: () => seq[0] }).invoke, desktop, { pickPollMs: 1, pickTimeoutMs: 30 });
    expect(await none.pickWindow()).toEqual({ ok: true, result: null });
  });

  it('refuses to read a missing, small or minimized window before capturing', async () => {
    for (const [info, error] of [
      [{ hwnd: '9', exists: false }, 'The game window is gone or too small.'],
      [{ hwnd: '9', exists: true, client: { x: 0, y: 0, width: 300, height: 200 } }, 'The game window is gone or too small.'],
      [{ hwnd: '9', exists: true, minimized: true, client: { x: 0, y: 0, width: 1920, height: 1080 } }, 'The game window is minimized.'],
    ] as const) {
      const { invoke, calls } = fake({ scan_window: () => info });
      const scan = createTauriScan(invoke, desktop);
      expect(await scan.read({ hwnd: '9', refWidth: 2560, refHeight: 1440, regions: [], probes: [] })).toEqual({ ok: false, error });
      expect(calls.map((c) => c[0])).toEqual(['scan_window']);
    }
  });

  it('dispose ends the scan and stops the helper; afterwards nothing reaches the native side but end', async () => {
    const { invoke, calls } = fake({ scan_end: () => undefined, scan_shutdown: () => undefined, scan_click: () => ({ status: 'ok', lastInput: 1 }) });
    const scan = createTauriScan(invoke, desktop);
    await scan.dispose();
    expect(calls.map((c) => c[0])).toEqual(['scan_end', 'scan_shutdown']);
    expect(await scan.click('1', 10, 10, 1, 1)).toEqual({ ok: false, error: 'The screen reader has stopped.' });
    expect(calls).toHaveLength(2);
  });
});
