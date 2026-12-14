import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { Fragment, StatId } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { useApp } from '@/state/store';
import { setWatchDeps, useUpgradeWatch, type OverlayPayload } from '@/state/upgradeWatch';

const gd = bundledGameData();
const T = '2026-10-25T00:00:00.000Z';
const initial = useApp.getState();
type Sub = [StatId, number, number];
const NAME: Partial<Record<StatId, string>> = { atkFlat: 'Attack', atkPct: 'Attack', critDmg: 'Critical Damage', hpFlat: 'Health', defPct: 'Defense' };
const PCT = new Set<StatId>(['atkPct', 'critDmg', 'defPct']);

/** the owner's Prelude to a Hero Shock from +0 to +5 (screenshots 174-180). */
const step = (level: number, main: number, subs: Sub[]): FragmentDraft => ({
  slot: 'shock',
  setId: 'prelude-to-a-hero',
  rarity: 'legendary',
  level,
  mainStat: { stat: 'atkFlat', value: main },
  substats: subs.map(([stat, value, rolls]) => ({ stat, value, rolls })),
});
const SEQ: FragmentDraft[] = [
  step(0, 12, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1]]),
  step(1, 14, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.1, 1]]),
  step(2, 16, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]),
  step(3, 18, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]),
  step(4, 20, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 21, 2], ['defPct', 1.9, 2]]),
  step(5, 22, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 21, 2], ['defPct', 3, 3]]),
];

/** The Upgrade screen as the reader returns it for a piece. */
function screen(d: FragmentDraft): ScreenReadReply & { ms: number } {
  const v = (stat: StatId, x: number) => (PCT.has(stat) ? `${stat === 'critDmg' ? '+' : ''}${x}%` : `+${x}`);
  const texts: Record<string, string> = { title: 'Prelude to a Hero Shock', numeral: 'I', level: d.level ? `+${d.level}` : '', phase: d.level < 5 ? 'Upgrade Phase' : 'Reached max upgrade level' };
  const rows: [string, string][] = [[NAME[d.mainStat.stat]!, v(d.mainStat.stat, d.mainStat.value)], ...d.substats.map((s): [string, string] => [`${NAME[s.stat]}${(s.rolls ?? 1) > 1 ? ` +${(s.rolls ?? 1) - 1}` : ''}`, v(s.stat, s.value)])];
  if (d.level === 0) rows.push(['Unlock upon upgrading', '1']);
  rows.forEach(([l, x], i) => Object.assign(texts, { [`label${i}`]: l, [`value${i}`]: x }));
  return { width: 2560, height: 1440, texts, colors: { rarity: [255, 150, 0], panel0: [223, 224, 224], panel1: [223, 224, 224] }, ms: 5 };
}
const OTHER: ScreenReadReply & { ms: number } = { width: 2560, height: 1440, texts: {}, colors: { panel0: [40, 40, 40], panel1: [40, 40, 40] }, ms: 5 };
const HALF: ScreenReadReply & { ms: number } = { ...screen(SEQ[2]), texts: { ...screen(SEQ[2]).texts, title: '' } };

/** A pretend game: shows `current` (or, first, the frames queued in `next`); its window closes when `open` is false. */
class FakeGame {
  current: ScreenReadReply & { ms: number } = OTHER;
  next: (ScreenReadReply & { ms: number })[] = [];
  open = true;
  reads = 0;
  readonly win: ScanWindow = { hwnd: '9', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', client: { x: 100, y: 50, width: 2560, height: 1440 }, elevated: 'no' };
  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    const never = () => Promise.reject(new Error('The overlay never clicks or drags.'));
    return {
      selfElevated: () => ok('no'),
      pickWindow: () => ok(this.win),
      window: () => ok({ ...this.win, exists: this.open }),
      begin: never,
      end: () => ok(undefined),
      read: () => (this.reads++, ok(this.next.shift() ?? this.current)),
      input: () => ok({ lastInput: 0, now: 0, cursor: { x: 0, y: 0 } }),
      click: never,
      drag: never,
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
  }
}

let shown: OverlayPayload[];
let all: OverlayPayload[];
let logged: string[];
let unreadableLogs: string[];
const piece = (id: string, d: FragmentDraft): Fragment => ({ ...d, id, locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'manual', at: T }, createdAt: T, updatedAt: T });

beforeEach(() => {
  const account = emptyAccount();
  account.inventory = [piece('p', SEQ[0])];
  useApp.setState({ ...initial, gd, account, past: [], future: [], status: 'ready' }, true);
  shown = [];
  all = [];
  logged = [];
  unreadableLogs = [];
  useUpgradeWatch.setState({ autoUpdate: true, autoScan: false, updated: 0, last: null, status: 'idle', message: '', compact: false, hidden: false });
});

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(ok: () => boolean) {
  for (let i = 0; i < 500 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
type Handlers = { hotkey(): void; hotkeyFailed(): void; moved(x: number, y: number): void; scan(): void };
/** Starts the overlay against a fake game, lets `steps` drive it, then closes the game window. */
async function session(steps: (g: FakeGame, on: Handlers) => Promise<void>, extra: { hotkey?: (v: boolean) => void; at?: (r: { x: number; y: number; height: number }) => void } = {}) {
  const game = new FakeGame();
  let on: Handlers | null = null;
  setWatchDeps({
    api: game.api(),
    sleep: tick,
    overlay: {
      show: async (r, p) => {
        all.push(p);
        extra.at?.(r);
        if (p.state === 'piece' && p.reading === undefined) shown.push(p);
      },
      hide: async () => void all.push({ ...all.at(-1)!, line: '(hidden)' }),
      hotkey: async (v) => extra.hotkey?.(v),
      events: async (h) => ((on = h), () => (on = null)),
    },
    log: async (e) => {
      if (e.kind === 'dev-roll') logged.push(e.details ?? '');
      if (e.kind === 'upgrade-watch' && e.message.startsWith('Scan could not read')) unreadableLogs.push(`${e.message}
${e.details ?? ''}`);
    },
  });
  const done = useUpgradeWatch.getState().start(gd);
  await until(() => useUpgradeWatch.getState().status === 'running');
  await steps(game, on!);
  game.open = false;
  await done;
  return game;
}
const scanOn = async (g: FakeGame, frame: ScreenReadReply & { ms: number }) => {
  g.current = frame;
  await useUpgradeWatch.getState().scan();
};

describe('"Keep upgrading?" overlay: Scan on request (5.0.67)', () => {
  it('follows a piece from +0 to MAX scan by scan, updates it once per upgrade, and says what rolled', async () => {
    const game = await session(async (g) => {
      await scanOn(g, screen(SEQ[0]));
      // A click during the game's animation: a half-drawn frame first, then the real one (two reads must agree).
      g.next = [HALF];
      await scanOn(g, screen(SEQ[1]));
      for (const d of SEQ.slice(2, 5)) await scanOn(g, screen(d));
      await scanOn(g, screen(SEQ[4])); // the same screen again (screenshots 178/179): no upgrade
      await scanOn(g, screen(SEQ[5]));
    });
    const s = useUpgradeWatch.getState();
    expect(s.status).toBe('stopped');
    expect(shown.map((p) => p.title)).toEqual(SEQ.map((d) => `Prelude to a Hero · I Shock · +${d.level}`));
    expect(s.updated).toBe(5);
    expect(useApp.getState().account.inventory[0]).toMatchObject({ id: 'p', level: 5, mainStat: { value: 22 }, substats: SEQ[5].substats });
    expect(useApp.getState().past).toHaveLength(5);
    expect(shown[1].change).toMatch(/^new DEF% \+1\.1%/);
    expect(shown[2].change).toMatch(/^DEF% \+0\.8%/);
    expect(shown[5].advice).toBe('max');
    expect(shown.every((p) => !p.unknownPiece)).toBe(true);
    expect(all.some((p) => p.reading === true)).toBe(true);
    // Recording is opt-in in every build (off by default), so nothing is written to the roll log; a neutral summary at the end.
    expect(logged).toHaveLength(0);
    expect(s.summary).toMatch(/^1 piece upgraded · \d reached A or better/);
    // Only scans read the screen: about two reads per scan, nothing in between.
    expect(game.reads).toBeLessThan(7 * 2 * 2 + 4);
  });

  it('leaves the app data alone when updating is off, and judges a piece the app does not have', async () => {
    useUpgradeWatch.setState({ autoUpdate: false });
    await session(async (g) => {
      await scanOn(g, screen(SEQ[0]));
      await scanOn(g, screen(SEQ[1]));
    });
    expect(useApp.getState().account.inventory[0].level).toBe(0);
    expect(useApp.getState().past).toHaveLength(0);
    useApp.setState({ account: { ...useApp.getState().account, inventory: [] } });
    shown = [];
    await session(async (g) => scanOn(g, screen(SEQ[2])));
    expect(shown).toHaveLength(1);
    expect(shown[0].unknownPiece).toBe(true);
    expect(shown[0].advice).not.toBeNull();
  });

  it('says so when no piece is on screen, and reads nothing between scans', async () => {
    const game = await session(async (g) => {
      await scanOn(g, OTHER);
      for (let i = 0; i < 20; i++) await tick();
    });
    expect(all.at(-2)?.line ?? all.at(-1)?.line).toMatch(/No piece on screen/);
    expect(game.reads).toBeLessThanOrEqual(2 * 5);
  });

  it('writes what it could not read (problems and the raw texts) to the error log, so a misread can be traced (run 3, 2026-11-22)', async () => {
    await session(async (g) => {
      await scanOn(g, HALF);
    });
    expect(all.some((p) => /Could not read the piece cleanly/.test(p.line))).toBe(true);
    expect(unreadableLogs.length).toBeGreaterThanOrEqual(1);
    expect(unreadableLogs[0]).toMatch(/Scan could not read the piece on the upgrade screen/);
    expect(unreadableLogs[0]).toMatch(/Problem: /);
    expect(unreadableLogs[0]).toMatch(/Texts: .*"label0"/);
  });

  it('shows the grade of whoever wears the matched piece, and says whose it is (run 3)', async () => {
    const account = useApp.getState().account;
    useApp.setState({ account: { ...account, inventory: account.inventory.map((f) => ({ ...f, equippedBy: 'adelheid' })) } });
    await session(async (g) => {
      await scanOn(g, screen(SEQ[0]));
    });
    const last = shown.at(-1)!;
    expect(last.gradeNote ?? '').toMatch(/^for Adelheid/);
    expect(last.grade).toBeTruthy();
  });

  it("the overlay's own Scan button scans", async () => {
    await session(async (g, on) => {
      g.current = screen(SEQ[0]);
      on.scan();
      await until(() => shown.length === 1);
    });
    expect(shown[0].title).toBe('Prelude to a Hero · I Shock · +0');
  });
});

describe('automatic scan per upgrade (the owner, 2026-11-23)', () => {
  it('scans by itself when the Upgrade screen shows a piece and after every upgrade, without the Scan button', async () => {
    useUpgradeWatch.setState({ autoScan: true });
    await session(async (g) => {
      g.current = screen(SEQ[0]);
      await until(() => shown.some((p) => p.title.endsWith('+0')));
      for (const d of SEQ.slice(1)) {
        g.current = screen(d);
        await until(() => shown.some((p) => p.title.endsWith(`+${d.level}`)));
      }
    });
    expect(useUpgradeWatch.getState().updated).toBe(5);
    expect(shown.map((p) => p.title)).toEqual(SEQ.map((d) => `Prelude to a Hero · I Shock · +${d.level}`));
    expect(shown[5].advice).toBe('max');
    expect(useApp.getState().past).toHaveLength(5);
  });

  it('does not scan the same screen twice, and does not scan while another screen is showing', async () => {
    useUpgradeWatch.setState({ autoScan: true });
    const game = await session(async (g) => {
      for (let i = 0; i < 40; i++) await tick(); // another screen: nothing to scan
      expect(shown).toHaveLength(0);
      g.current = screen(SEQ[0]);
      await until(() => shown.length === 1);
      for (let i = 0; i < 60; i++) await tick(); // the same screen stays: no new scan
    });
    expect(shown).toHaveLength(1);
    expect(game.reads).toBeLessThan(200);
  });

  it('when a read fails it does not loop: it says to press Scan, and the Scan button still works', async () => {
    useUpgradeWatch.setState({ autoScan: true });
    await session(async (g) => {
      g.current = HALF; // the title is unreadable
      await until(() => all.some((p) => /Press Scan again/.test(p.line)));
      const before = all.length;
      for (let i = 0; i < 60; i++) await tick();
      expect(all.length - before).toBeLessThan(3); // no scan loop
      await scanOn(g, screen(SEQ[0]));
    });
    expect(shown.some((p) => p.title.endsWith('+0'))).toBe(true);
  });

  it('can be switched off: then nothing is read between scans', async () => {
    const game = await session(async (g) => {
      g.current = screen(SEQ[0]);
      for (let i = 0; i < 60; i++) await tick();
    });
    expect(shown).toHaveLength(0);
    expect(game.reads).toBe(0);
  });
});

describe("the character's Memory Fragments screen", () => {
  /** The fragment list's side panel showing a piece (as Equip for me's reader returns it). */
  function panel(d: FragmentDraft): ScreenReadReply & { ms: number } {
    const up = screen(d).texts;
    const texts: Record<string, string> = { title: 'Memory Fragments', ptitle: up.title, plevel: up.level, pbutton: 'Change' };
    for (let i = 0; i < 5; i++) if (up[`label${i}`] !== undefined) Object.assign(texts, { [`plabel${i}`]: up[`label${i}`], [`pvalue${i}`]: up[`value${i}`] });
    return { width: 2560, height: 1440, texts, colors: { prarity: [255, 150, 0] }, ms: 5 };
  }
  it('advises on the selected piece, and only the Upgrade screen records an upgrade', async () => {
    await session(async (g) => {
      await scanOn(g, panel(SEQ[2]));
      await scanOn(g, screen(SEQ[2]));
    });
    expect(shown.map((p) => p.title)).toEqual(['Prelude to a Hero · I Shock · +2', 'Prelude to a Hero · I Shock · +2']);
    expect(shown[0].grade).not.toBeNull();
    expect(useUpgradeWatch.getState().updated).toBe(1);
    expect(useApp.getState().account.inventory[0].level).toBe(2);
  });
});

describe('overlay comforts', () => {
  it('Ctrl+Shift+U hides and shows it, compact mode, a dragged spot follows the game, and the hotkey is released at the end', async () => {
    const prefs = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => prefs.get(k) ?? null, setItem: (k: string, v: string) => void prefs.set(k, v), removeItem: (k: string) => void prefs.delete(k) };
    try {
      const at: { x: number; y: number; height: number }[] = [];
      const hotkey: boolean[] = [];
      await session(
        async (g, on) => {
          await scanOn(g, screen(SEQ[0]));
          on.moved(100 + 600, 50 + 300);
          on.hotkey();
          await tick();
          const hiddenBefore = all.filter((p) => p.line === '(hidden)').length;
          expect(hiddenBefore).toBeGreaterThan(0);
          on.hotkey();
          useUpgradeWatch.getState().setCompact(true);
          await until(() => at.at(-1)?.height === 42);
        },
        { hotkey: (v) => hotkey.push(v), at: (r) => at.push(r) },
      );
      expect(at[0]).toMatchObject({ x: 100 + 14, y: 50 + 14, height: 170 });
      expect(JSON.parse(prefs.get('czno.upgradeWatch.offset')!)).toEqual({ dx: 600, dy: 300 });
      expect(at.at(-1)).toMatchObject({ x: 700, y: 350, height: 42 });
      expect(hotkey).toEqual([true, false]);
      // The game closed (not stopped by the player): it starts again with the app.
      expect(prefs.get('czno.upgradeWatch.on')).toBe('on');
      expect(prefs.get('czno.upgradeWatch.gameProcess.v2')).toBe('CZN');
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
      useUpgradeWatch.setState({ compact: false, hidden: false });
    }
  });
});
