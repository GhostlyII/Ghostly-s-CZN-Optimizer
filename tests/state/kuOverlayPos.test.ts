import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { resetOverlayPosition, setWatchDeps, useUpgradeWatch } from '@/state/upgradeWatch';

/** Keep upgrading? overlay placement: always inside the game window, reset, instant un-hide, and the diagnosis log lines. */
const gd = bundledGameData();
const KEY = 'czno.upgradeWatch.offset';
type Handlers = { hotkey(): void; hotkeyFailed(): void; moved(x: number, y: number, offset?: { dx: number; dy: number; clamped: boolean }): void; scan(): void };
type Rect = { x: number; y: number; width: number; height: number };

let rects: Rect[];
let logs: { message: string; details: string }[];
let client: Rect;
let open: boolean;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(ok: () => boolean) {
  for (let i = 0; i < 800 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
const idle = async (n = 20) => {
  for (let i = 0; i < n; i++) await tick();
};
const last = () => rects[rects.length - 1];

beforeEach(() => {
  rects = [];
  logs = [];
  open = true;
  client = { x: 100, y: 50, width: 2560, height: 1440 };
  const prefs = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => prefs.get(key) ?? null,
    setItem: (key: string, value: string) => prefs.set(key, value),
    removeItem: (key: string) => prefs.delete(key),
  });
  useUpgradeWatch.setState({ autoUpdate: false, autoScan: false, updated: 0, last: null, status: 'idle', message: '', compact: false, hidden: false });
});
afterEach(() => vi.unstubAllGlobals());

async function session(steps: (on: Handlers) => Promise<void>, hooks: { beforeHide?: () => Promise<void>; finishLog?: () => Promise<void> } = {}) {
  let on: Handlers | null = null;
  const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
  const never = () => Promise.reject(new Error('never'));
  const win = (): ScanWindow => ({ hwnd: '9', exists: open, title: 'Chaos Zero Nightmare', process: 'CZN', client: { ...client }, elevated: 'no' });
  const api = {
    selfElevated: () => ok('no'),
    pickWindow: () => ok(win()),
    window: () => ok(win()),
    begin: never,
    end: () => ok(undefined),
    read: never,
    input: () => ok({ lastInput: 0, now: 0, cursor: { x: 0, y: 0 } }),
    click: never,
    drag: never,
    selfTest: () => ok(''),
    focusApp: () => Promise.resolve(),
    restartAsAdmin: () => ok(undefined),
  } as unknown as CznoApi['scan'];
  setWatchDeps({
    api,
    sleep: tick,
    overlay: {
      show: async ({ x, y, width, height }) => void rects.push({ x, y, width, height }),
      hide: async () => hooks.beforeHide?.(),
      hotkey: async () => undefined,
      events: async (h) => ((on = h), () => (on = null)),
    },
    log: async (e) => {
      if (e.kind !== 'upgrade-watch') return;
      logs.push({ message: e.message, details: e.details ?? '' });
      if (e.message.startsWith('Keep upgrading? stopped')) await hooks.finishLog?.();
    },
  });
  const done = useUpgradeWatch.getState().start(gd);
  try {
    await until(() => rects.length > 0);
    await steps(on!);
  } finally {
    open = false;
    await done;
  }
}

describe('Keep upgrading? overlay placement', () => {
  it('no saved offset: the default spot, and the first show is logged once', async () => {
    await session(async () => {
      await idle();
    });
    expect(rects[0]).toEqual({ x: 114, y: 64, width: 380, height: 170 });
    const lines = logs.filter((l) => l.message.startsWith('Overlay at'));
    expect(lines).toHaveLength(1);
    expect(lines[0].message).toBe('Overlay at 114,64 (380x170); game client at 100,50 2560x1440; saved offset none (default spot)');
  });

  it('a saved offset inside the game is used', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dx: 200, dy: 300 }));
    await session(async () => undefined);
    expect(rects[0]).toMatchObject({ x: 300, y: 350 });
    expect(logs.find((l) => l.message.startsWith('Overlay at'))!.message).toMatch(/saved offset 200,300 \(used\)/);
  });

  it('a saved offset outside the game is clamped to the nearest inside spot, and kept', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dx: 5000, dy: -400 }));
    await session(async () => undefined);
    expect(rects[0]).toMatchObject({ x: 100 + 2560 - 380, y: 50 });
    expect(logs.find((l) => l.message.startsWith('Overlay at'))!.message).toMatch(/saved offset 5000,-400 \(clamped: outside the game\)/);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ dx: 5000, dy: -400 });
  });

  it('an absurd saved offset is ignored and deleted; broken JSON too', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dx: 30000, dy: 5 }));
    await session(async () => undefined);
    expect(rects[0]).toMatchObject({ x: 114, y: 64 });
    expect(localStorage.getItem(KEY)).toBeNull();
    localStorage.setItem(KEY, '{nope');
    rects = [];
    await session(async () => undefined);
    expect(rects[0]).toMatchObject({ x: 114, y: 64 });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('fits a client smaller than the overlay instead of hanging off its edge', async () => {
    client = { x: 10, y: 20, width: 200, height: 100 };
    localStorage.setItem(KEY, JSON.stringify({ dx: 50, dy: 50 }));
    await session(async () => undefined);
    expect(rects[0]).toEqual({ x: 10, y: 20, width: 200, height: 100 });
  });

  it('a drag dropped outside is clamped, saved clamped, and the overlay snaps back', async () => {
    await session(async (on) => {
      const n = rects.length;
      on.moved(-500, 99999);
      await until(() => rects.length > n);
      expect(last()).toMatchObject({ x: 100, y: 50 + 1440 - 170 });
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ dx: 0, dy: 1270 });
      // A drop inside is saved as is and does not move the window again.
      const m = rects.length;
      on.moved(400, 300);
      await idle();
      expect(rects.length).toBe(m);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ dx: 300, dy: 250 });
    });
    expect(logs.some((l) => /dropped outside the game/.test(l.message))).toBe(true);
  });

  it('the overlay follows the game window when it moves or shrinks, staying inside', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dx: 2000, dy: 1000 }));
    await session(async () => {
      expect(last()).toMatchObject({ x: 2100, y: 1050 });
      const n = rects.length;
      client = { x: 500, y: 300, width: 1280, height: 720 };
      await until(() => rects.length > n);
      expect(last()).toMatchObject({ x: 500 + 1280 - 380, y: 300 + 720 - 170 });
    });
  });

  it('stores the native clamped drag offset without moving the window a second time', async () => {
    await session(async (on) => {
      const count = rects.length;
      on.moved(2180, 1265, { dx: 2080, dy: 1215, clamped: true });
      await idle();
      expect(rects).toHaveLength(count);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ dx: 2080, dy: 1215 });
    });
    expect(logs.some((l) => /moved back inside the game/.test(l.message))).toBe(true);
  });

  it('reset clears the saved spot and moves the overlay to the default spot at once', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dx: 200, dy: 300 }));
    await session(async () => {
      expect(last()).toMatchObject({ x: 300, y: 350 });
      const n = rects.length;
      resetOverlayPosition();
      await until(() => rects.length > n);
      expect(last()).toMatchObject({ x: 114, y: 64 });
      expect(localStorage.getItem(KEY)).toBeNull();
    });
  });

  it('Ctrl+Shift+U hides at once and un-hides at once with the last payload, logging each press', async () => {
    await session(async (on) => {
      const n = rects.length;
      const payload = useUpgradeWatch.getState().last;
      expect(payload).not.toBeNull();
      on.hotkey();
      await idle();
      expect(useUpgradeWatch.getState().hidden).toBe(true);
      expect(rects.length).toBe(n);
      on.hotkey();
      await until(() => rects.length > n);
      expect(useUpgradeWatch.getState().hidden).toBe(false);
      expect(useUpgradeWatch.getState().last).toBe(payload);
      on.hotkey();
      await idle();
    });
    const msgs = logs.map((l) => l.message);
    expect(msgs.filter((m) => m === 'Overlay hidden (Ctrl+Shift+U)')).toHaveLength(2);
    expect(msgs.filter((m) => m === 'Overlay shown (Ctrl+Shift+U)')).toHaveLength(1);
    expect(logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!.details).toMatch(/Overlay ended hidden/);
  });

  it('orders a show after a hide that is still in flight', async () => {
    let beginHide!: () => void;
    let finishHide!: () => void;
    const hiding = new Promise<void>((resolve) => { beginHide = resolve; });
    const hidden = new Promise<void>((resolve) => { finishHide = resolve; });
    await session(async (on) => {
      const n = rects.length;
      on.hotkey();
      await hiding;
      on.hotkey();
      try {
        await idle(2);
        expect(rects).toHaveLength(n);
      } finally {
        finishHide();
      }
      await until(() => rects.length > n);
    }, { beforeHide: () => { beginHide(); return hidden; } });
    expect(logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!.details).toMatch(/Overlay ended shown/);
  });

  it('keeps the close acknowledgement waiting for the hidden session log', async () => {
    let finish!: () => void;
    const writing = new Promise<void>((resolve) => { finish = resolve; });
    await session(async (on) => {
      on.hotkey();
      let stopped = false;
      const stop = useUpgradeWatch.getState().stop('Closing app.', true).then(() => { stopped = true; });
      try {
        await idle(2);
        expect(stopped).toBe(false);
        expect(logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!.details).toContain('Overlay ended hidden');
      } finally {
        finish();
      }
      await stop;
      expect(stopped).toBe(true);
    }, { finishLog: () => writing });
  });
});
