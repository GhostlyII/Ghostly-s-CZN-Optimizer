import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { linesRect } from '@/domain/calc/upgradeWatch';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { StatId } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { useApp } from '@/state/store';
import { setWatchDeps, useUpgradeWatch, type LinesPayload } from '@/state/upgradeWatch';

/** Keep upgrading? next-roll ranges: the lines window is shown after a confirmed read and hidden when the numbers change, on max, when the setting is off, on minimise and on stop. */
const gd = bundledGameData();
const initial = useApp.getState();
type Sub = [StatId, number, number];
const NAME: Partial<Record<StatId, string>> = { atkFlat: 'Attack', atkPct: 'Attack', critDmg: 'Critical Damage', hpFlat: 'Health', defPct: 'Defense' };
const PCT = new Set<StatId>(['atkPct', 'critDmg', 'defPct']);
const step = (level: number, main: number, subs: Sub[]): FragmentDraft => ({
  slot: 'shock', setId: 'prelude-to-a-hero', rarity: 'legendary', level, mainStat: { stat: 'atkFlat', value: main },
  substats: subs.map(([stat, value, rolls]) => ({ stat, value, rolls })),
});
const LV0 = step(0, 12, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1]]);
const LV2 = step(2, 16, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]);
const LV5 = step(5, 22, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 21, 2], ['defPct', 3, 3]]);
const LV3 = step(3, 18, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]);
const RANGES_LV3 = ['→ 2.8–3.3%', '→ 6.2–7.8%', '→ 20–22', '→ 2.7–3.2%'];
const RANGES_LV2 = ['→ 1.8–2.3%', '→ 6.2–7.8%', '→ 20–22', '→ 2.7–3.2%'];

function screen(d: FragmentDraft): ScreenReadReply & { ms: number } {
  const v = (stat: StatId, x: number) => (PCT.has(stat) ? `${stat === 'critDmg' ? '+' : ''}${x}%` : `+${x}`);
  const texts: Record<string, string> = { title: 'Prelude to a Hero Shock', numeral: 'I', level: d.level ? `+${d.level}` : '', phase: d.level < 5 ? 'Upgrade Phase' : 'Reached max upgrade level' };
  const rows: [string, string][] = [[NAME[d.mainStat.stat]!, v(d.mainStat.stat, d.mainStat.value)], ...d.substats.map((s): [string, string] => [`${NAME[s.stat]}${(s.rolls ?? 1) > 1 ? ` +${(s.rolls ?? 1) - 1}` : ''}`, v(s.stat, s.value)])];
  if (d.level === 0) rows.push(['Unlock upon upgrading', '1']);
  rows.forEach(([l, x], i) => Object.assign(texts, { [`label${i}`]: l, [`value${i}`]: x }));
  return { width: 2560, height: 1440, texts, colors: { rarity: [255, 150, 0], panel0: [223, 224, 224], panel1: [223, 224, 224] }, ms: 5 };
}

type Rect = { x: number; y: number; width: number; height: number };
type Call = { kind: 'show'; rect: Rect; ranges: LinesPayload['ranges'] } | { kind: 'hide' };
let calls: Call[];
let current: ReturnType<typeof screen>;
let hash: string;
let minimized: boolean;
let client: Rect;
let reads: number;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(ok: () => boolean) {
  for (let i = 0; i < 800 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
const idle = async (n = 40) => {
  for (let i = 0; i < n; i++) await tick();
};
const last = () => calls[calls.length - 1];
const visible = () => last()?.kind === 'show';

beforeEach(() => {
  useApp.setState({ ...initial, gd, account: emptyAccount(), past: [], future: [], status: 'ready' }, true);
  calls = [];
  current = screen(LV2);
  hash = 'a';
  minimized = false;
  reads = 0;
  client = { x: 100, y: 50, width: 2560, height: 1440 };
  useUpgradeWatch.setState({ autoUpdate: false, autoScan: true, showRollRanges: true, updated: 0, last: null, status: 'idle', message: '', compact: false, hidden: false });
});

async function session(steps: () => Promise<void>) {
  let open = true;
  const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
  const never = () => Promise.reject(new Error('never'));
  const win = (): ScanWindow => ({ hwnd: '9', exists: open, title: 'Chaos Zero Nightmare', process: 'CZN', client: { ...client }, elevated: 'no', minimized });
  const api = {
    selfElevated: () => ok('no'),
    pickWindow: () => ok(win()),
    window: () => ok(win()),
    begin: never,
    end: () => ok(undefined),
    read: async () => (reads++, minimized ? { ok: false as const, error: 'The game window is minimized.' } : { ok: true as const, result: current }),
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
      show: async () => undefined,
      hide: async () => undefined,
      lines: {
        show: async (rect, p) => void calls.push({ kind: 'show', rect, ranges: p.ranges }),
        hide: async () => void calls.push({ kind: 'hide' }),
      },
      hotkey: async () => undefined,
      events: async () => () => undefined,
    },
    log: async () => undefined,
  });
  const done = useUpgradeWatch.getState().start(gd);
  await until(() => useUpgradeWatch.getState().status === 'running');
  try {
    await steps();
  } finally {
    open = false;
    await done;
  }
}

describe('Keep upgrading? next-roll ranges window', () => {
  it('shows the ranges at the scaled rectangle once the read is confirmed, and hides on stop', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      expect(last()).toEqual({ kind: 'show', rect: linesRect(client), ranges: RANGES_LV2 });
      expect(linesRect(client)).toEqual({ x: 2265, y: 525, width: 380, height: 289 });
    });
    expect(last()).toEqual({ kind: 'hide' });
  });

  it('hides when the numbers change and comes back after the confirmed read', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      calls.length = 0;
      hash = 'c'; // the game starts drawing new numbers
      await until(() => calls.some((c) => c.kind === 'hide'));
      expect(calls[0]).toEqual({ kind: 'hide' });
      await until(() => visible()); // settled on the same values: shown again
      expect(last()).toMatchObject({ ranges: RANGES_LV2 });
    });
  });

  it('shows nothing at max level or with fewer than 4 lines, and hides when the pop-up closes', async () => {
    await session(async () => {
      current = screen(LV0);
      hash = 'b';
      await idle();
      expect(calls.some((c) => c.kind === 'show')).toBe(false);
      current = screen(LV2);
      hash = 'c';
      await until(() => visible());
      current = screen(LV5);
      hash = 'd';
      await until(() => !visible());
      await idle(); // let the scan of the max screen finish
      expect(calls.filter((c) => c.kind === 'show')).toHaveLength(1);
      current = screen(LV2);
      hash = 'e';
      await until(() => visible());
      current = { width: 2560, height: 1440, texts: { phase: 'Something else' }, colors: { panel0: [40, 40, 40], panel1: [40, 40, 40] }, ms: 5 };
      hash = 'f';
      await until(() => !visible());
    });
  });

  it('follows the setting', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      useUpgradeWatch.getState().setShowRollRanges(false);
      await until(() => !visible());
      useUpgradeWatch.getState().setShowRollRanges(true);
      await until(() => visible());
      expect(last()).toMatchObject({ ranges: RANGES_LV2 });
    });
  });

  it('moves with the game window and hides while it is minimised', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      client = { x: 0, y: 0, width: 1280, height: 720 };
      await until(() => visible() && (last() as Extract<Call, { kind: 'show' }>).rect.width === 190);
      expect((last() as Extract<Call, { kind: 'show' }>).rect).toEqual({ x: 1083, y: 238, width: 190, height: 145 });
      minimized = true;
      await until(() => !visible());
      minimized = false;
      await until(() => visible());
    });
  });

  it('hides with Ctrl+Shift+U (hidden) too', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      useUpgradeWatch.getState().toggleHidden();
      await until(() => !visible());
      useUpgradeWatch.getState().toggleHidden();
      await until(() => visible());
    });
  });

  it('with Scan by itself off: a manual scan shows, a hash change hides, and nothing is scanned', async () => {
    useUpgradeWatch.setState({ autoScan: false });
    await session(async () => {
      await useUpgradeWatch.getState().scan();
      await until(() => visible());
      expect(last()).toMatchObject({ ranges: RANGES_LV2 });
      await idle(); // the guard poll sets its baseline
      const before = reads;
      hash = 'b';
      await until(() => !visible());
      await idle();
      expect(reads).toBe(before);
      expect(calls.filter((c) => c.kind === 'show')).toHaveLength(1);
    });
  });

  it('reopening the same piece shows the ranges again', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      current = { width: 2560, height: 1440, texts: { phase: 'Something else' }, colors: { panel0: [40, 40, 40], panel1: [40, 40, 40] }, ms: 5 };
      hash = 'c';
      await until(() => !visible());
      await idle();
      current = screen(LV2);
      hash = 'd';
      await until(() => visible());
      expect(last()).toMatchObject({ ranges: RANGES_LV2 });
    });
  });

  it('an upgrade to new values never shows the old ranges again; the next show carries the new ones', async () => {
    await session(async () => {
      hash = 'b';
      await until(() => visible());
      calls.length = 0;
      current = screen(LV3);
      hash = 'c';
      await until(() => visible());
      expect(calls.some((c) => c.kind === 'show' && c.ranges.join() === RANGES_LV2.join())).toBe(false);
      expect(last()).toMatchObject({ ranges: RANGES_LV3 });
    });
  });
});
