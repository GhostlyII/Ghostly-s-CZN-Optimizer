import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { Fragment, StatId } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { useApp } from '@/state/store';
import { readIsValid, setWatchDeps, useUpgradeWatch, type OverlayPayload } from '@/state/upgradeWatch';

/** Keep upgrading? Lane C, coder W: the hash-driven watcher loop, the Scan press logs, the "not recognised" diagnostic and a multi-level jump. */
const gd = bundledGameData();
const T = '2026-12-04T00:00:00.000Z';
const initial = useApp.getState();
type Sub = [StatId, number, number];
type Frame = ScreenReadReply & { ms: number };
const NAME: Partial<Record<StatId, string>> = { atkFlat: 'Attack', atkPct: 'Attack', critDmg: 'Critical Damage', hpFlat: 'Health', defPct: 'Defense' };
const PCT = new Set<StatId>(['atkPct', 'critDmg', 'defPct']);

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

function screen(d: FragmentDraft): Frame {
  const v = (stat: StatId, x: number) => (PCT.has(stat) ? `${stat === 'critDmg' ? '+' : ''}${x}%` : `+${x}`);
  const texts: Record<string, string> = { title: 'Prelude to a Hero Shock', numeral: 'I', level: d.level ? `+${d.level}` : '', phase: d.level < 5 ? 'Upgrade Phase' : 'Reached max upgrade level' };
  const rows: [string, string][] = [[NAME[d.mainStat.stat]!, v(d.mainStat.stat, d.mainStat.value)], ...d.substats.map((s): [string, string] => [`${NAME[s.stat]}${(s.rolls ?? 1) > 1 ? ` +${(s.rolls ?? 1) - 1}` : ''}`, v(s.stat, s.value)])];
  if (d.level === 0) rows.push(['Unlock upon upgrading', '1']);
  rows.forEach(([l, x], i) => Object.assign(texts, { [`label${i}`]: l, [`value${i}`]: x }));
  return { width: 2560, height: 1440, texts, colors: { rarity: [255, 150, 0], panel0: [223, 224, 224], panel1: [223, 224, 224] }, ms: 5 };
}
const OTHER: Frame = { width: 2560, height: 1440, texts: { phase: 'Something else', level: '+7', button: 'Close' }, colors: { panel0: [40, 40, 40], panel1: [40, 40, 40] }, ms: 5 };

class FakeGame {
  current: Frame = OTHER;
  open = true;
  /** Region hash returned by hashRegion; the test changes it to simulate the game drawing something new. */
  hash = 'a';
  withHash = true;
  /** Every poll returns a new hash (the game is animating). */
  animate = false;
  gate: Promise<void> | null = null;
  /** Replies of pickWindow (default: the game window at once). */
  pick: (() => ReturnType<CznoApi['scan']['pickWindow']>) | null = null;
  pickCalls = 0;
  /** Full reads return this instead of `current` (a misread that still looks valid). */
  fullCurrent: Frame | null = null;
  minimized = false;
  /** The next quick read finds the game minimized (the window was last looked at before that). */
  minimizeOnQuick = false;
  quickReads = 0;
  fullReads = 0;
  hashCalls = 0;
  hashReqs: unknown[] = [];
  readonly win: ScanWindow = { hwnd: '9', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', client: { x: 100, y: 50, width: 2560, height: 1440 }, elevated: 'no' };
  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    const never = () => Promise.reject(new Error('The overlay never clicks or drags.'));
    const api: CznoApi['scan'] = {
      selfElevated: () => ok('no'),
      pickWindow: () => ((this.pickCalls++, this.pick) ? this.pick() : ok(this.win)),
      window: () => ok({ ...this.win, exists: this.open, minimized: this.minimized }),
      begin: never,
      end: () => ok(undefined),
      read: async (req) => {
        const full = (req.bitmaps ?? []).length > 0;
        if (!full && this.minimizeOnQuick) this.minimized = true;
        if (this.minimized) return { ok: false as const, error: 'The game window is minimized.' };
        if (full) {
          this.fullReads++;
          if (this.gate) await this.gate;
        } else this.quickReads++;
        return { ok: true as const, result: full && this.fullCurrent ? this.fullCurrent : this.current };
      },
      input: () => ok({ lastInput: 0, now: 0, cursor: { x: 0, y: 0 } }),
      click: never,
      drag: never,
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
    if (this.withHash)
      api.hashRegion = (req) => {
        this.hashCalls++;
        this.hashReqs.push(req);
        return ok({ hash: this.animate ? `anim${this.hashCalls}` : this.hash, ms: 7 });
      };
    return api;
  }
}

let shown: OverlayPayload[];
let logs: { message: string; details: string }[];
const piece = (id: string, d: FragmentDraft): Fragment => ({ ...d, id, locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'manual', at: T }, createdAt: T, updatedAt: T });

beforeEach(() => {
  const account = emptyAccount();
  account.inventory = [piece('p', SEQ[0])];
  useApp.setState({ ...initial, gd, account, past: [], future: [], status: 'ready' }, true);
  shown = [];
  logs = [];
  useUpgradeWatch.setState({ autoUpdate: true, autoScan: true, updated: 0, last: null, status: 'idle', message: '', compact: false, hidden: false });
});

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(ok: () => boolean) {
  for (let i = 0; i < 800 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
const idle = async (n = 40) => {
  for (let i = 0; i < n; i++) await tick();
};
type Handlers = { hotkey(): void; hotkeyFailed(): void; moved(x: number, y: number): void; scan(): void };
async function session(game: FakeGame, steps: (g: FakeGame, on: Handlers) => Promise<void>, opts: { auto?: boolean } = {}) {
  let on: Handlers | null = null;
  setWatchDeps({
    api: game.api(),
    sleep: tick,
    overlay: {
      show: async (_r, p) => void (p.state === 'piece' && p.reading === undefined && shown.push(p)),
      hide: async () => undefined,
      hotkey: async () => undefined,
      events: async (h) => ((on = h), () => (on = null)),
    },
    log: async (e) => void (e.kind === 'upgrade-watch' && logs.push({ message: e.message, details: e.details ?? '' })),
  });
  const done = useUpgradeWatch.getState().start(gd, opts);
  await until(() => useUpgradeWatch.getState().status === 'running');
  await steps(game, on!);
  game.open = false;
  await done;
}

describe('Keep upgrading? hash-driven watching (Lane C, W2)', () => {
  it('the test frames are valid reads (one read is enough)', () => {
    for (const d of SEQ) expect(readIsValid(gd, d)).toBe(true);
    expect(readIsValid(gd, { ...SEQ[2], level: 3 })).toBe(false); // main stat 16 is +2, not +3
  });

  it('reads nothing while the hash is unchanged; a change plus one stable poll scans exactly once', async () => {
    const g = new FakeGame();
    await session(g, async () => {
      // The first poll counts as a change: one quick read after it settled, nothing to scan on another screen.
      await until(() => g.quickReads === 1);
      await idle();
      expect(g.quickReads).toBe(1);
      expect(g.fullReads).toBe(0);
      expect(g.hashCalls).toBeGreaterThan(10);
      expect(g.hashReqs[0]).toEqual({ hwnd: '9', refWidth: 2560, refHeight: 1440, rect: { left: 1925, top: 386, width: 175, height: 377 } });
      // The Upgrade screen appears: the hash changes, then stays: one scan, one full read (the read is valid).
      g.current = screen(SEQ[1]);
      g.hash = 'b';
      await until(() => shown.length === 1);
      await idle();
      expect(g.fullReads).toBe(1);
      expect(g.quickReads).toBe(2);
      expect(shown[0].title).toMatch(/\+1$/);
      // Still the same hash: nothing more is read.
      await idle();
      expect(g.fullReads).toBe(1);
      expect(g.quickReads).toBe(2);
      // A hash change that settles on the same values does not scan again.
      g.hash = 'c';
      await until(() => g.quickReads === 3);
      await idle();
      expect(g.fullReads).toBe(1);
    });
    const stopped = logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!;
    expect(stopped.details).toMatch(/Region hash: \d+ polls, 7 ms on average, slowest 7 ms; 3 changes settled, hash change to verdict \d+ ms on average, slowest \d+ ms\./);
  });

  it('a change that is still moving is not read until it has settled', async () => {
    const g = new FakeGame();
    g.current = screen(SEQ[1]);
    await session(g, async () => {
      await until(() => shown.length === 1);
      const quick = g.quickReads;
      // The hash keeps changing (animation): no read at all.
      g.animate = true;
      const calls = g.hashCalls;
      await until(() => g.hashCalls - calls >= 30);
      expect(g.quickReads - quick).toBe(0);
      g.animate = false;
      g.hash = 'settled';
      await until(() => g.quickReads - quick === 1);
      expect(g.fullReads).toBe(1);
    });
  });

  it('without hashRegion the old loop still scans after two agreeing quick reads', async () => {
    const g = new FakeGame();
    g.withHash = false;
    g.current = screen(SEQ[1]);
    await session(g, async () => {
      await until(() => shown.length === 1);
      expect(g.hashCalls).toBe(0);
    });
    const stopped = logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!;
    expect(stopped.details).toMatch(/Region hash: not used\./);
  });
});

describe('Keep upgrading? review fixes (fix round)', () => {
  const unreadable = () => Promise.resolve({ ok: false as const, error: 'Game window is minimized or too small. Restore or resize it and try again.' });

  it('auto-start keeps waiting while an unreadable window is in front, then starts on a readable game window', async () => {
    const g = new FakeGame();
    let n = 0;
    g.pick = () => (++n <= 6 ? unreadable() : Promise.resolve({ ok: true as const, result: g.win }));
    await session(g, async () => {
      expect(g.pickCalls).toBe(7);
    }, { auto: true });
  });

  it('a hand start reports an unreadable window instead of waiting', async () => {
    const g = new FakeGame();
    g.pick = unreadable;
    setWatchDeps({ api: g.api(), sleep: tick, overlay: { show: async () => undefined, hide: async () => undefined, hotkey: async () => undefined, events: async () => () => undefined }, log: async () => undefined });
    await useUpgradeWatch.getState().start(gd);
    expect(useUpgradeWatch.getState().status).toBe('stopped');
    expect(useUpgradeWatch.getState().message).toMatch(/minimized or too small/);
    expect(g.pickCalls).toBe(1);
  });

  it('minimizing the game between window checks pauses quietly and resumes when restored', async () => {
    const g = new FakeGame();
    await session(g, async () => {
      await until(() => g.quickReads === 1);
      g.minimizeOnQuick = true;
      g.hash = 'b';
      await until(() => g.minimized);
      await idle();
      expect(useUpgradeWatch.getState().status).toBe('running');
      g.minimizeOnQuick = false;
      g.minimized = false;
      g.current = screen(SEQ[1]);
      g.hash = 'c';
      await until(() => shown.length === 1);
      expect(useUpgradeWatch.getState().status).toBe('running');
    });
  });

  it('one full read is not enough when it differs from the quick read that triggered it, even if it looks valid', async () => {
    const g = new FakeGame();
    g.current = screen(SEQ[1]);
    g.fullCurrent = screen(SEQ[2]); // valid on its own, but not what the quick read saw
    await session(g, async () => {
      await until(() => shown.length === 1);
      expect(g.fullReads).toBe(2); // two agreeing full reads
      expect(shown[0].title).toMatch(/\+2$/);
    });
  });

  it('a Scan press needs two agreeing reads even when one is valid', async () => {
    useUpgradeWatch.setState({ autoScan: false });
    const g = new FakeGame();
    g.current = screen(SEQ[1]);
    await session(g, async () => {
      await useUpgradeWatch.getState().scan();
      expect(g.fullReads).toBe(2);
      expect(shown).toHaveLength(1);
    });
  });
});

describe('Keep upgrading? diagnostics and Scan presses (Lane C, W3 / W4)', () => {
  it('logs "Upgrade screen not recognised" once per session after 15 quick reads, with size, colours and texts', async () => {
    const g = new FakeGame();
    g.withHash = false;
    await session(g, async () => {
      await until(() => g.quickReads >= 40);
    });
    const hits = logs.filter((l) => l.message === 'Upgrade screen not recognised');
    expect(hits).toHaveLength(1);
    expect(hits[0].details).toMatch(/Window 2560x1440/);
    expect(hits[0].details).toMatch(/Probe colours: .*panel0/);
    // No raw screen text: a window covering the game would be read instead (no foreground check exists).
    expect(hits[0].details).toMatch(/phase: looks like "Upgrade Phase": no, 13 letters/);
    expect(hits[0].details).toMatch(/level: 2 characters/);
    expect(hits[0].details).toMatch(/button: looks like "Upgrade": no, 5 letters/);
    expect(hits[0].details).not.toMatch(/Something else|Close/);
  });

  it('logs a Scan press, and an ignored one while a scan is running', async () => {
    useUpgradeWatch.setState({ autoScan: false });
    const g = new FakeGame();
    g.current = screen(SEQ[1]);
    let release!: () => void;
    g.gate = new Promise<void>((r) => (release = r));
    await session(g, async (_g, on) => {
      on.scan();
      await until(() => g.fullReads === 1);
      on.scan();
      await until(() => logs.some((l) => l.message === 'Scan ignored: a scan is running'));
      release();
      await until(() => shown.length === 1);
      on.scan();
      await until(() => logs.filter((l) => l.message === 'Scan pressed').length === 2);
    });
    expect(logs.filter((l) => l.message === 'Scan pressed')).toHaveLength(2);
    expect(logs.filter((l) => l.message === 'Scan ignored: a scan is running')).toHaveLength(1);
  });
});

describe('Keep upgrading? several levels in one scan (Lane C, W5)', () => {
  it('shows "+0 -> +5: ..." with all changes, the verdict for the new state, and counts five levels', async () => {
    useUpgradeWatch.setState({ autoScan: false });
    const g = new FakeGame();
    await session(g, async () => {
      g.current = screen(SEQ[0]);
      await useUpgradeWatch.getState().scan();
      g.current = screen(SEQ[5]);
      await useUpgradeWatch.getState().scan();
    });
    expect(shown).toHaveLength(2);
    expect(shown[1].title).toMatch(/\+5$/);
    expect(shown[1].advice).toBe('max');
    expect(shown[1].change).toMatch(/^\+0 → \+5: /);
    expect(shown[1].change).toMatch(/new DEF%/);
    expect(shown[0].change).toBeNull();
    const stopped = logs.find((l) => l.message.startsWith('Keep upgrading? stopped'))!;
    expect(stopped.details).toMatch(/5 upgrades seen/);
    expect(stopped.details).toMatch(/\+0 → \+5/);
  });
});
