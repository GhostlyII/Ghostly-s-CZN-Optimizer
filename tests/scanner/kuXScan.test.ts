import { expect, it, vi } from 'vitest';
import { createTauriScan, type Invoke } from '@/scanner/tauri/scan';

const desktop = {
  ownWindowHandles: async () => [],
  focusApp: async () => {},
  restartAsAdmin: async () => ({ ok: true as const, result: undefined }),
};

const windowInfo = (hwnd: string, width: number, height: number, minimized = false) => ({
  hwnd, exists: true, minimized, client: { x: 0, y: 0, width, height },
});

it('waits past a title strip for the game client and refuses to OCR a title strip', async () => {
  const strip = windowInfo('1', 2560, 48);
  const game = windowInfo('2', 1851, 1041);
  const invoke = vi.fn().mockResolvedValueOnce(strip).mockResolvedValueOnce(game).mockResolvedValueOnce(strip);
  const scan = createTauriScan(invoke as Invoke, desktop, { pickPollMs: 1 });
  expect(await scan.pickWindow()).toEqual({ ok: true, result: game });
  expect(await scan.read({ hwnd: '1', refWidth: 2560, refHeight: 1440, regions: [], probes: [] }))
    .toMatchObject({ ok: false, error: expect.stringContaining('minimized or too small') });
  expect(invoke.mock.calls.map(([name]) => name)).toEqual(['scan_foreground', 'scan_foreground', 'scan_window']);
});

it('gives a window-size message when the only candidate remains minimized', async () => {
  vi.useFakeTimers();
  try {
    const invoke = vi.fn().mockResolvedValue(windowInfo('1', 1920, 1080, true));
    const scan = createTauriScan(invoke as Invoke, desktop, { pickPollMs: 10 });
    const picked = scan.pickWindow(30);
    await vi.advanceTimersByTimeAsync(30);
    expect(await picked).toMatchObject({ ok: false, error: expect.stringContaining('minimized or too small') });
  } finally {
    vi.useRealTimers();
  }
});

it('asks native code for a region hash without taking an OCR read', async () => {
  const req = { hwnd: '2', refWidth: 2560, refHeight: 1440, rect: { left: 1925, top: 386, width: 175, height: 377 } };
  const native = { hash: 'aabbccddeeff0011', ms: 3.42 };
  const invoke = vi.fn().mockResolvedValueOnce(native).mockRejectedValueOnce('The game window is minimized.');
  const scan = createTauriScan(invoke as Invoke, desktop);
  expect(await scan.hashRegion(req)).toEqual({ ok: true, result: native });
  expect(await scan.hashRegion(req)).toEqual({ ok: false, error: 'The game window is minimized.' });
  expect(invoke.mock.calls).toEqual([['scan_hash_region', req], ['scan_hash_region', req]]);
});

it('reads a 32:9 or tall client (read only: odd shapes are not refused) and still refuses the title strip', async () => {
  const wide = windowInfo('3', 5120, 1440);
  const tall = windowInfo('4', 900, 1600);
  const strip = windowInfo('5', 2560, 48);
  const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'scan_window') return args?.hwnd === '3' ? wide : args?.hwnd === '4' ? tall : strip;
    throw new Error('stop after the shape check');
  });
  const scan = createTauriScan(invoke as unknown as Invoke, desktop, { pickPollMs: 1 });
  const refused = (hwnd: string) => scan.read({ hwnd, refWidth: 2560, refHeight: 1440, regions: [], probes: [] });
  expect(await refused('3')).toMatchObject({ ok: false, error: expect.stringContaining('stop after the shape check') });
  expect(await refused('4')).toMatchObject({ ok: false, error: expect.stringContaining('stop after the shape check') });
  expect(await refused('5')).toMatchObject({ ok: false, error: expect.stringContaining('minimized or too small') });
  invoke.mockClear();
  const picked = createTauriScan((async () => wide) as unknown as Invoke, desktop, { pickPollMs: 1 });
  expect(await picked.pickWindow(20)).toEqual({ ok: true, result: wide });
});
