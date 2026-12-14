import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { StatId } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { createTauriScan } from '@/scanner/tauri/scan';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { pickOnlyGame } from '@/state/gamePick';
import { isGameWindow } from '@/shared/launcherWindows';
import { useApp } from '@/state/store';
import { setWatchDeps, useUpgradeWatch } from '@/state/upgradeWatch';

/** Keep upgrading? foreground rules: launcher windows are never picked, the overlays hide while the game is not in front and hook back in, and the watcher can move to a new game window. */
const gd = bundledGameData();
const initial = useApp.getState();
const PROCESS_KEY = 'czno.upgradeWatch.gameProcess.v2';
const OLD_PROCESS_KEY = 'czno.upgradeWatch.process';
const NAME: Partial<Record<StatId, string>> = { atkFlat: 'Attack', atkPct: 'Attack', critDmg: 'Critical Damage', hpFlat: 'Health', defPct: 'Defense' };
const PCT = new Set<StatId>(['atkPct', 'critDmg', 'defPct']);
const LV2: FragmentDraft = {
  slot: 'shock', setId: 'prelude-to-a-hero', rarity: 'legendary', level: 2, mainStat: { stat: 'atkFlat', value: 16 },
  substats: [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]].map(([stat, value, rolls]) => ({ stat: stat as StatId, value: value as number, rolls: rolls as number })),
};
function screen(d: FragmentDraft): ScreenReadReply & { ms: number } {
  const v = (stat: StatId, x: number) => (PCT.has(stat) ? `${stat === 'critDmg' ? '+' : ''}${x}%` : `+${x}`);
  const texts: Record<string, string> = { title: 'Prelude to a Hero Shock', numeral: 'I', level: `+${d.level}`, phase: 'Upgrade Phase' };
  const rows: [string, string][] = [[NAME[d.mainStat.stat]!, v(d.mainStat.stat, d.mainStat.value)], ...d.substats.map((s): [string, string] => [`${NAME[s.stat]}${(s.rolls ?? 1) > 1 ? ` +${(s.rolls ?? 1) - 1}` : ''}`, v(s.stat, s.value)])];
  rows.forEach(([l, x], i) => Object.assign(texts, { [`label${i}`]: l, [`value${i}`]: x }));
  return { width: 2560, height: 1440, texts, colors: { rarity: [255, 150, 0], panel0: [223, 224, 224], panel1: [223, 224, 224] }, ms: 5 };
}
const idleScreen = { width: 2560, height: 1440, texts: { phase: 'Something else' }, colors: { panel0: [40, 40, 40], panel1: [40, 40, 40] }, ms: 5 };

type Rect = { x: number; y: number; width: number; height: number };
const game = (over: Partial<ScanWindow> = {}): ScanWindow => ({ hwnd: '9', exists: true, title: 'Chaos Zero Nightmare', pid: 5, process: 'ssr-stove-shield', client: { x: 100, y: 50, width: 2560, height: 1440 }, elevated: 'no', ...over });
const launcher = (): ScanWindow => ({ hwnd: '7', exists: true, title: 'STOVE', pid: 3, process: 'STOVE', client: { x: 0, y: 0, width: 2560, height: 1392 }, elevated: 'no' });

let windows: Record<string, ScanWindow>;
let fg: ScanWindow;
let current: ReturnType<typeof screen>;
let hash: string;
let verdict: ('hide' | Rect)[];
let lines: ('hide' | Rect)[];
let logs: string[];
let prefs: Map<string, string>;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(ok: () => boolean) {
  for (let i = 0; i < 800 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
const idle = async (n = 40) => {
  for (let i = 0; i < n; i++) await tick();
};
const vShown = () => verdict.length > 0 && verdict[verdict.length - 1] !== 'hide';
const lShown = () => lines.length > 0 && lines[lines.length - 1] !== 'hide';

beforeEach(() => {
  useApp.setState({ ...initial, gd, account: emptyAccount(), past: [], future: [], status: 'ready' }, true);
  windows = { '9': game() };
  fg = windows['9'];
  current = screen(LV2);
  hash = 'a';
  verdict = [];
  lines = [];
  logs = [];
  prefs = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => prefs.get(k) ?? null,
    setItem: (k: string, v: string) => void prefs.set(k, v),
    removeItem: (k: string) => void prefs.delete(k),
  };
  useUpgradeWatch.setState({ autoUpdate: false, autoScan: true, showRollRanges: true, updated: 0, last: null, status: 'idle', message: '', compact: false, hidden: false });
});

async function session(steps: () => Promise<void>, opts: { auto?: boolean; picks?: ScanWindow[] } = {}) {
  const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
  const never = () => Promise.reject(new Error('never'));
  const picks = opts.picks ?? [];
  const api = {
    selfElevated: () => ok('no'),
    pickWindow: () => ok(picks.length ? picks.shift()! : windows['9']),
    window: (h: string) => ok(windows[h] ?? { hwnd: h, exists: false }),
    foreground: () => ok(fg),
    begin: never,
    end: () => ok(undefined),
    read: async () => ({ ok: true as const, result: current }),
    hashRegion: () => ok({ hash, ms: 7 }),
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
      show: async ({ x, y, width, height }) => void verdict.push({ x, y, width, height }),
      hide: async () => void verdict.push('hide'),
      lines: {
        show: async (rect) => void lines.push(rect),
        hide: async () => void lines.push('hide'),
      },
      hotkey: async () => undefined,
      events: async () => () => undefined,
    },
    log: async (e) => void (e.kind === 'upgrade-watch' && logs.push(e.message)),
  });
  const done = useUpgradeWatch.getState().start(gd, { auto: opts.auto });
  await until(() => useUpgradeWatch.getState().status === 'running');
  try {
    await steps();
  } finally {
    for (const k of Object.keys(windows)) windows[k] = { ...windows[k], exists: false };
    fg = { hwnd: 'x', exists: true, process: 'other' };
    await done;
  }
}

describe('launcher windows and the saved process', () => {
  it('pickWindow skips the STOVE launcher (any case, with or without .exe) and keeps polling', async () => {
    const seq = [launcher(), { ...launcher(), process: 'stove.EXE' }, { ...launcher(), process: 'StoveCefHelper' }, { ...launcher(), process: 'stove_watchdog' }, game()];
    let i = 0;
    const invoke = (async (cmd: string) => (cmd === 'scan_foreground' ? seq[Math.min(i++, seq.length - 1)] : undefined)) as never;
    const scan = createTauriScan(invoke, { ownWindowHandles: async () => [], focusApp: async () => undefined, restartAsAdmin: async () => ({ ok: true, result: undefined }) }, { pickPollMs: 1 });
    expect(await scan.pickWindow()).toMatchObject({ ok: true, result: { hwnd: '9', process: 'ssr-stove-shield' } });
    expect(i).toBe(5);
  });

  it('an old saved process (a browser) is never trusted, and the old key is removed', async () => {
    prefs.set(OLD_PROCESS_KEY, 'chrome');
    expect(isGameWindow({ title: 'Some page', process: 'chrome' }, null)).toBe(false);
    await session(async () => {
      expect(prefs.has(OLD_PROCESS_KEY)).toBe(false);
      expect(prefs.has(PROCESS_KEY)).toBe(false);
    }, { auto: true, picks: [{ hwnd: '3', exists: true, title: 'Some page', process: 'chrome', client: { x: 0, y: 0, width: 1600, height: 900 } }] });
  });

  it('a saved launcher process is ignored (and removed), so the auto start takes the game', async () => {
    prefs.set(PROCESS_KEY, 'STOVE');
    await session(async () => {
      expect(prefs.has(PROCESS_KEY)).toBe(false);
    }, { auto: true });
  });

  it('the process is saved only after a recognised screen', async () => {
    current = idleScreen as never;
    await session(async () => {
      await idle();
      expect(prefs.has(PROCESS_KEY)).toBe(false);
      current = screen(LV2);
      hash = 'b';
      await until(() => prefs.get(PROCESS_KEY) === 'ssr-stove-shield');
    });
  });
});

describe('only the game window is ever picked', () => {
  const pickFrom = (w: ScanWindow, verified: string | null = null, titleOk = true, limitMs = 40) =>
    pickOnlyGame({ pickWindow: async () => ({ ok: true as const, result: w }) }, { verifiedProcess: verified, titleOk, limitMs, sleep: async () => undefined });
  it('another app in front is never picked, and the STOVE launcher never either', async () => {
    expect(await pickFrom({ hwnd: '1', exists: true, title: 'Notepad', process: 'notepad', client: { x: 0, y: 0, width: 2158, height: 1895 } })).toEqual({ ok: true, result: null });
    expect(await pickFrom(launcher())).toEqual({ ok: true, result: null });
    expect(await pickFrom({ ...launcher(), title: 'Chaos Zero Nightmare' })).toEqual({ ok: true, result: null });
  });
  it('the game is picked by its title, by its process, or by the verified process', async () => {
    expect(await pickFrom(game({ process: 'whatever' }))).toMatchObject({ result: { hwnd: '9' } });
    expect(await pickFrom(game({ title: 'x', process: 'SSR-Stove-Shield.exe' }))).toMatchObject({ result: { hwnd: '9' } });
    expect(await pickFrom(game({ title: 'x', process: 'CZN' }))).toMatchObject({ result: { hwnd: '9' } }); // the shared process list
    expect(await pickFrom(game({ title: 'x', process: 'chrome' }))).toEqual({ ok: true, result: null });
    expect(await pickFrom(game({ title: 'x', process: 'chrome' }), 'chrome.exe')).toMatchObject({ result: { hwnd: '9' } });
    // Helpers that click never accept a title alone.
    expect(await pickFrom(game({ process: 'unknown' }), null, false)).toEqual({ ok: true, result: null });
    expect(await pickFrom(game({ process: 'czn' }), null, false)).toMatchObject({ result: { hwnd: '9' } });
    expect(isGameWindow({ title: ' chaos zero nightmare ' })).toBe(true);
  });
  it('keeps waiting while another window is in front and takes the game when it arrives', async () => {
    const seq = [{ hwnd: '1', exists: true, title: 'Notepad', process: 'notepad' }, launcher(), game()];
    let i = 0;
    const r = await pickOnlyGame({ pickWindow: async () => ({ ok: true as const, result: seq[Math.min(i++, 2)] }) }, { titleOk: true, limitMs: 5000, sleep: async () => undefined });
    expect(r).toMatchObject({ result: { hwnd: '9' } });
    expect(i).toBe(3);
  });
});

describe('overlays follow the game being in front', () => {
  it('hides both when the game loses the front, and shows them again (hooked back into the current client) when it returns', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => vShown() && lShown());
      fg = { hwnd: '50', exists: true, title: 'Notepad', pid: 99, process: 'notepad' };
      await until(() => !vShown() && !lShown());
      expect(logs.filter((l) => l === 'Overlay hidden: game not in front')).toHaveLength(1);
      // The game window moved meanwhile; back in front the verdict box is placed again from the saved offset into the new client.
      windows['9'] = { ...windows['9'], client: { x: 300, y: 80, width: 2560, height: 1440 } };
      fg = windows['9'];
      await until(() => vShown() && lShown());
      expect(verdict[verdict.length - 1]).toMatchObject({ x: 314, y: 94 });
      expect(lines[lines.length - 1]).toMatchObject({ x: 300 + 2165, y: 80 + 475 });
      expect(logs.filter((l) => l === 'Overlay shown: game in front')).toHaveLength(1);
    });
  });

  it('a foreground window of the same process id (a game pop-up) counts as in front', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => vShown() && lShown());
      const before = verdict.length;
      fg = { hwnd: '60', exists: true, title: 'Popup', pid: 5, process: 'ssr-stove-shield', client: { x: 500, y: 500, width: 600, height: 400 } };
      await idle(80);
      expect(verdict.length).toBe(before);
      expect(vShown() && lShown()).toBe(true);
    });
  });

  it('does nothing (no overlay calls, no store updates) while the game is not in front', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => vShown() && lShown());
      fg = { hwnd: '50', exists: true, pid: 99, process: 'notepad' };
      await until(() => !vShown() && !lShown());
      await idle(20);
      const before = verdict.length;
      let sets = 0;
      const off = useUpgradeWatch.subscribe(() => void sets++);
      await idle(120);
      off();
      expect(verdict.length).toBe(before);
      expect(sets).toBe(0);
    });
  });

  it('Ctrl+Shift+U hidden stays hidden when the game comes back to the front', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => vShown() && lShown());
      useUpgradeWatch.getState().toggleHidden();
      await until(() => !vShown() && !lShown());
      fg = { hwnd: '50', exists: true, pid: 99, process: 'notepad' };
      await idle(40);
      fg = windows['9'];
      await idle(40);
      expect(vShown() || lShown()).toBe(false);
      useUpgradeWatch.getState().toggleHidden();
      await until(() => vShown() && lShown());
    });
  });
});

describe('hooking back to the game window', () => {
  it('moves to the new game window when the watched one is gone, and logs it', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => vShown() && lShown()); // a recognised screen: the process is verified
      windows['9'] = { ...windows['9'], exists: false };
      windows['10'] = game({ hwnd: '10', pid: 6, client: { x: 0, y: 0, width: 1280, height: 720 } });
      fg = windows['10'];
      await until(() => logs.includes('Watching the game window again: 1280x720'));
      // The old ranges are never shown on the new window: the first show there comes from a fresh read, at the new rectangle.
      await until(() => lShown() && (lines[lines.length - 1] as Rect).width === 190);
      expect(lines.slice(lines.indexOf('hide', 1)).every((l) => l === 'hide' || (l as Rect).width === 190)).toBe(true);
      expect(lines[lines.length - 1]).toEqual({ x: 1083, y: 238, width: 190, height: 145 });
    });
  });

  it('moves to the game window in front when the watched one is minimised', async () => {
    await session(async () => {
      windows['9'] = { ...windows['9'], minimized: true };
      fg = game({ hwnd: '11', pid: 7, client: { x: 0, y: 0, width: 1920, height: 1080 } });
      windows['11'] = fg;
      await until(() => logs.includes('Watching the game window again: 1920x1080'));
    });
  });

  it('never moves to a launcher or an unrelated window', async () => {
    await session(async () => {
      windows['9'] = { ...windows['9'], minimized: true };
      fg = launcher();
      windows['7'] = fg;
      await idle(60);
      fg = { hwnd: '70', exists: true, title: 'Something', pid: 8, process: 'other', client: { x: 0, y: 0, width: 800, height: 600 } };
      await idle(60);
      expect(logs.some((l) => l.startsWith('Watching the game window again'))).toBe(false);
    });
  });
});
