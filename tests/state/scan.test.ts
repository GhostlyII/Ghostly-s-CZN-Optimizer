import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { setScanDeps, useScan } from '@/state/scan';

const gd = bundledGameData();
const ORANGE: [number, number, number] = [255, 150, 0];
const BLUE: [number, number, number] = [51, 160, 243];
const LIGHT: [number, number, number] = [245, 245, 245];
const DARK: [number, number, number] = [130, 120, 115];

interface FakePiece {
  title: string;
  numeral: string;
  level: string;
  color: [number, number, number];
  rows: [string, string][];
}

const STORAGE: FakePiece[] = [
  { title: "Tetra's Authority Ideal", numeral: 'IV', level: '+5', color: ORANGE, rows: [['Critical Chance', '+27.0%'], ['Critical Damage +2', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+10'], ['Extra Damage +1', '+6%']] },
  { title: "Tetra's Authority Denial", numeral: 'III', level: '+5', color: ORANGE, rows: [['Health', '+37'], ['Health', '0.8%'], ['Defense +3', '4.2%'], ['Defense +1', '+8'], ['Attack', '+5']] },
  { title: "Seth's Scarab Imagination", numeral: 'VI', level: '+5', color: ORANGE, rows: [['Defense', '25%'], ['Health +2', '2.9%'], ['Extra Damage +1', '+5.8%'], ['Damage over time +1', '+6%'], ['Attack', '0.9%']] },
  { title: 'Bullet of Order Anomaly', numeral: 'IV', level: '+3', color: BLUE, rows: [['Attack', '14%'], ['Damage over time', '+2.2%'], ['Extra Damage', '+2.2%'], ['Defense +1', '1.5%'], ['Defense', '+4']] },
  { title: 'Starlight and Dreams Shock', numeral: 'I', level: '+0', color: ORANGE, rows: [['Attack', '+12'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['Set Effect', '']] },
];

/** A pretend game: shows STORAGE[index] in the pop-up; clicking the arrow moves to the next piece. */
class FakeGame {
  index = 0;
  foreground = true;
  popupOpen = true;
  elevated: 'yes' | 'no' | 'unknown' = 'no';
  lastInput = 1000;
  /** How long ago the player last touched the mouse or keyboard (what the input check reports as "now" minus last input). */
  idleMs = 0;
  /** Window lookups so far: the first is Start picking the game, later ones are waits for it to come back. */
  picks = 0;
  clicks = 0;
  /** Called on every sleep, so a test can act like the player between reads. */
  onSleep: (() => void) | null = null;
  readonly win: ScanWindow = { hwnd: '42', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', pid: 7, client: { x: 0, y: 0, width: 2560, height: 1440 }, elevated: 'no' };

  reply(): ScreenReadReply & { ms: number } {
    if (!this.popupOpen) return { width: 2560, height: 1440, texts: {}, colors: { panel0: DARK, panel1: DARK }, ms: 5 };
    const p = STORAGE[this.index];
    const texts: Record<string, string> = { title: p.title, numeral: p.numeral, level: p.level };
    p.rows.forEach(([l, v], i) => {
      texts[`label${i}`] = l;
      texts[`value${i}`] = v;
    });
    const last = this.index === STORAGE.length - 1;
    const arrow = last ? DARK : LIGHT;
    return { width: 2560, height: 1440, texts, colors: { rarity: p.color, panel0: LIGHT, panel1: LIGHT, arrow0: arrow, arrow1: arrow, arrow2: arrow, arrowInside: DARK }, ms: 5 };
  }

  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    return {
      drag: () => Promise.reject(new Error('The storage scan never drags.')),
      selfElevated: () => ok('no'),
      pickWindow: () => {
        this.picks++;
        return this.picks === 1 || this.foreground ? ok({ ...this.win, elevated: this.elevated }) : ok(null);
      },
      window: () => ok(this.win),
      begin: () => ok(undefined),
      end: () => ok(undefined),
      read: () => ok(this.reply()),
      input: () => ok({ lastInput: this.lastInput, now: this.lastInput + this.idleMs, cursor: { x: 0, y: 0 } }),
      click: () => {
        if (!this.foreground) return ok({ status: 'not-foreground', lastInput: this.lastInput });
        this.clicks++;
        this.lastInput += 10;
        if (this.index < STORAGE.length - 1) this.index++;
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
  }
}

let game: FakeGame;
const setup = () => {
  game = new FakeGame();
  setScanDeps({
    api: game.api(),
    sleep: async () => game.onSleep?.(),
    random: () => 0.5,
    now: () => '2026-10-13T00:00:00.000Z',
  });
  useScan.getState().clear();
};

describe('fragment scan', () => {
  beforeEach(setup);

  it('clicks through storage and stops at the last fragment', async () => {
    useScan.getState().setMode('auto');
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/last fragment/);
    expect(s.pieces.map((p) => p.draft?.slot)).toEqual(['ideal', 'denial', 'imagination', 'ideal', 'shock']);
    expect(s.pieces.every((p) => p.problems.length === 0)).toBe(true);
    expect(game.clicks).toBe(4);
  });

  it('stops when › wraps around to the first fragment', async () => {
    useScan.getState().setMode('auto');
    // A storage where the last piece still has an arrow and › goes back to the first one.
    const api = game.api();
    const realReply = game.reply.bind(game);
    game.reply = () => {
      const r = realReply();
      for (const k of ['arrow0', 'arrow1', 'arrow2']) r.colors[k] = LIGHT;
      return r;
    };
    setScanDeps({
      api: { ...api, click: (...a) => api.click(...a).then((res) => (game.index === STORAGE.length - 1 && res.ok && game.clicks === STORAGE.length ? ((game.index = 0), res) : res)) },
      sleep: async () => undefined,
      random: () => 0.5,
    });
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/back at the first/);
    expect(s.pieces).toHaveLength(STORAGE.length);
  });

  it('pauses when the player touches the mouse or keyboard, and resumes without reading a piece twice', async () => {
    useScan.getState().setMode('auto');
    let sleeps = 0;
    game.onSleep = () => {
      if (++sleeps === 3) game.lastInput += 5000; // the player moves the mouse during the scan
    };
    await useScan.getState().start(gd);
    expect(useScan.getState().status).toBe('paused');
    expect(useScan.getState().message).toMatch(/mouse or keyboard/);
    const readSoFar = useScan.getState().pieces.length;
    expect(readSoFar).toBeGreaterThan(0);
    expect(readSoFar).toBeLessThan(STORAGE.length);

    game.onSleep = null;
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('finished');
    expect(s.pieces).toHaveLength(STORAGE.length);
    expect(new Set(s.pieces.map((p) => p.signature)).size).toBe(STORAGE.length);
  });

  it('pauses instead of clicking when the game stays away from the front', async () => {
    useScan.getState().setMode('auto');
    game.foreground = false;
    await useScan.getState().start(gd);
    expect(useScan.getState().status).toBe('paused');
    expect(useScan.getState().message).toMatch(/did not come back to the front within 20 seconds/);
    expect(useScan.getState().message).toMatch(/pieces are kept/);
    expect(game.clicks).toBe(0);
  });

  it('waits for the game to come back to the front and carries on (2026-11-20)', async () => {
    useScan.getState().setMode('auto');
    game.foreground = false;
    game.idleMs = 5000;
    let sleeps = 0;
    game.onSleep = () => {
      if (++sleeps === 3) game.foreground = true;
    };
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('finished');
    expect(s.pieces).toHaveLength(STORAGE.length);
    expect(game.clicks).toBe(4);
  });

  it('stops for good when the game keeps losing focus (more than three times in one scan)', async () => {
    useScan.getState().setMode('auto');
    game.idleMs = 5000;
    // Every second click finds the game away; it comes back at once, so each loss is waited out.
    let toggles = 0;
    const realApi = game.api();
    const api = { ...realApi, click: async (...args: Parameters<typeof realApi.click>) => (toggles++ % 2 === 0 ? { ok: true as const, result: { status: 'not-foreground', lastInput: game.lastInput } } : realApi.click(...args)) };
    setScanDeps({ api, sleep: async () => undefined, random: () => 0.5, now: () => '2026-10-13T00:00:00.000Z' });
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/lost focus again \(more than 3 times/);
  });

  it('waits for the player to let go of the mouse and carries on (2026-11-20)', async () => {
    useScan.getState().setMode('auto');
    game.idleMs = 3000;
    let looks = 0;
    const api = game.api();
    const input: typeof api.input = async () => {
      if (++looks === 3) game.lastInput += 5000;
      return { ok: true as const, result: { lastInput: game.lastInput, now: game.lastInput + game.idleMs, cursor: { x: 0, y: 0 } } };
    };
    setScanDeps({ api: { ...api, input }, sleep: async () => undefined, random: () => 0.5, now: () => '2026-10-13T00:00:00.000Z' });
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('finished');
    expect(s.pieces).toHaveLength(STORAGE.length);
  });

  it('stops after more than three touches of the mouse in one scan (2026-11-20)', async () => {
    useScan.getState().setMode('auto');
    game.idleMs = 3000;
    let looks = 0;
    const api = game.api();
    const input: typeof api.input = async () => {
      if (++looks > 1) game.lastInput += 5000;
      return { ok: true as const, result: { lastInput: game.lastInput, now: game.lastInput + game.idleMs, cursor: { x: 0, y: 0 } } };
    };
    setScanDeps({ api: { ...api, input }, sleep: async () => undefined, random: () => 0.5, now: () => '2026-10-13T00:00:00.000Z' });
    await useScan.getState().start(gd);
    expect(useScan.getState().status).toBe('paused');
    expect(useScan.getState().message).toMatch(/touched the mouse or keyboard more than 3 times in this scan/);
  });

  it('never clicks into a game that runs as administrator', async () => {
    useScan.getState().setMode('auto');
    game.elevated = 'yes';
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(s.status).toBe('paused');
    expect(s.elevationBlocked).toBe(true);
    expect(s.message).toMatch(/administrator/);
    expect(game.clicks).toBe(0);
  });

  it('asks for the storage pop-up when it is not open', async () => {
    useScan.getState().setMode('auto');
    game.popupOpen = false;
    await useScan.getState().start(gd);
    expect(useScan.getState().status).toBe('paused');
    expect(useScan.getState().message).toMatch(/Storage/);
    expect(game.clicks).toBe(0);
  });

  it('in "read as I click" mode, never clicks and skips pieces seen again', async () => {
    useScan.getState().setMode('watch');
    // (The first sleep is the start-up pause.) The player goes forward twice, back once (already
    // read), forward again, then to the end, and stops the scan.
    const script = [0, 1, 2, 1, 2, 3, 4];
    let step = 0;
    game.onSleep = () => {
      if (step < script.length) game.index = script[step++];
      else useScan.getState().pause('Stopped.');
    };
    await useScan.getState().start(gd);
    const s = useScan.getState();
    expect(game.clicks).toBe(0);
    expect(s.status).toBe('paused');
    expect(s.pieces.map((p) => p.n)).toEqual([1, 2, 3, 4, 5]);
    expect(s.pieces.map((p) => p.draft?.setId)).toEqual(['tetras-authority', 'tetras-authority', 'seths-scarab', 'bullet-of-order', 'starlight-and-dreams']);
  });

  it('can exclude pieces and start over', async () => {
    useScan.getState().setMode('auto');
    await useScan.getState().start(gd);
    useScan.getState().toggleExcluded(2);
    expect(useScan.getState().pieces.find((p) => p.n === 2)?.excluded).toBe(true);
    useScan.getState().restart();
    expect(useScan.getState().pieces).toEqual([]);
    expect(useScan.getState().status).toBe('idle');
  });
});

describe('desktop bridge', () => {
  it('uses a bridge installed after the store loaded (the Tauri app installs window.czno at start-up)', async () => {
    const g = globalThis as { window?: unknown };
    const fake = new FakeGame();
    // No api passed: the store must look window.czno up when the scan starts, not when it was imported.
    setScanDeps({ sleep: async () => undefined, random: () => 0.5, now: () => '2026-10-13T00:00:00.000Z' });
    useScan.getState().clear();
    g.window = { czno: { scan: fake.api() } };
    try {
      useScan.getState().setMode('auto');
      await useScan.getState().start(gd);
      expect(useScan.getState().message).not.toMatch(/desktop app/);
      expect(useScan.getState().status).toBe('finished');
      expect(fake.clicks).toBe(STORAGE.length - 1);
    } finally {
      delete g.window;
    }
  });
});
