import { beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { fragmentReadFromReply, parseFragmentScreen, STORAGE_LAYOUT, STORAGE_TRASH, type ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { Fragment } from '@/domain/types';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { NAV } from '@/domain/ocr/screenNav';
import { setMarkDeps, useMarkPass } from '@/state/markPass';

const gd = bundledGameData();
const ORANGE: [number, number, number] = [255, 150, 0];
const LIGHT: [number, number, number] = [245, 245, 245];
const DARK: [number, number, number] = [130, 120, 115];
const GREY: [number, number, number] = [212, 212, 212];
const RED: [number, number, number] = [193, 72, 95];

interface FakePiece {
  title: string;
  numeral: string;
  level: string;
  rows: [string, string][];
  trash: boolean;
}

const pieces = (): FakePiece[] => [
  { title: "Tetra's Authority Ideal", numeral: 'IV', level: '+5', trash: false, rows: [['Critical Chance', '+27.0%'], ['Critical Damage +2', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+10'], ['Extra Damage +1', '+6%']] },
  { title: "Tetra's Authority Denial", numeral: 'III', level: '+5', trash: false, rows: [['Health', '+37'], ['Health', '0.8%'], ['Defense +3', '4.2%'], ['Defense +1', '+8'], ['Attack', '+5']] },
  { title: "Seth's Scarab Imagination", numeral: 'VI', level: '+5', trash: true, rows: [['Defense', '25%'], ['Health +2', '2.9%'], ['Extra Damage +1', '+5.8%'], ['Damage over time +1', '+6%'], ['Attack', '0.9%']] },
  { title: 'Starlight and Dreams Shock', numeral: 'I', level: '+0', trash: false, rows: [['Attack', '+12'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['Set Effect', '']] },
];

/** A pretend Storage: the pop-up shows STORAGE[index]; › moves on; the trash button toggles the mark. */
class FakeStorage {
  storage = pieces();
  index = 0;
  lastInput = 1000;
  clicks: string[] = [];
  /** The game ignores trash clicks (to test the stop). */
  trashIgnored = false;
  /** Pieces whose pop-up is still half drawn (no stat rows) on the first read only (run 2). */
  halfDrawn = new Set<number>();
  /** After a › click the pop-up still shows the old piece for this many reads. */
  staleReads = 0;
  private stale = 0;
  /** Where the pretend game is: 'popup' (a fragment pop-up is open, the default) or a screen on the way to Storage. */
  screen: 'popup' | 'lobby' | 'main-menu' | 'storage-fragments' | 'unknown' = 'popup';
  navClicks: string[] = [];
  readonly win: ScanWindow = { hwnd: '42', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', pid: 7, client: { x: 0, y: 0, width: 2560, height: 1440 }, elevated: 'no' };

  reply(): ScreenReadReply & { ms: number } {
    const shown = this.stale > 0 ? Math.max(0, this.index - 1) : this.index;
    if (this.stale > 0) this.stale--;
    const p = this.storage[shown];
    const texts: Record<string, string> = { title: p.title, numeral: p.numeral, level: p.level };
    if (this.halfDrawn.delete(shown)) texts.title = '';
    else p.rows.forEach(([l, v], i) => Object.assign(texts, { [`label${i}`]: l, [`value${i}`]: v }));
    const arrow = this.index === this.storage.length - 1 ? DARK : LIGHT;
    const colors: Record<string, [number, number, number]> = { rarity: ORANGE, panel0: LIGHT, panel1: LIGHT, arrow0: arrow, arrow1: arrow, arrow2: arrow, arrowInside: DARK };
    STORAGE_TRASH.probes.forEach((_, i) => (colors[`trash${i}`] = p.trash ? RED : GREY));
    return { width: 2560, height: 1440, texts, colors, ms: 5 };
  }

  /** The piece as the app knows it (what the pop-up reads as). */
  target(i: number): Fragment {
    const keep = this.index;
    this.index = i;
    const draft = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, this.reply())).draft!;
    this.index = keep;
    return { ...draft, id: `t${i}` } as unknown as Fragment;
  }

  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    return {
      drag: () => Promise.reject(new Error('never drags')),
      selfElevated: () => ok('no'),
      pickWindow: () => ok(this.win),
      window: () => ok(this.win),
      begin: () => ok(undefined),
      end: () => ok(undefined),
      read: (req) => {
        if (this.screen === 'popup') return ok(this.reply());
        const texts: Record<string, string> = this.screen === 'lobby' ? { carousel: 'Combatants' } : this.screen === 'main-menu' ? { menuitem: 'Arkhianon Supply' } : this.screen === 'storage-fragments' ? { title: 'Storage', bottom: 'Memory Fragments' } : { title: '°' };
        const wantsTotal = req.regions.some((r) => r.key === 'total');
        return ok({ width: 2560, height: 1440, texts: wantsTotal ? { total: `Total quantity ${this.storage.length} / 1000` } : req.regions.some((r) => r.key === 'carousel') ? texts : {}, colors: {}, ms: 5 });
      },
      input: () => ok({ lastInput: this.lastInput, now: this.lastInput, cursor: { x: 0, y: 0 } }),
      click: (_h, _w, _hh, x, y) => {
        this.lastInput += 10;
        if (this.screen !== 'popup') {
          const at = (q: { x: number; y: number }) => Math.abs(q.x - x) < 40 && Math.abs(q.y - y) < 40;
          this.navClicks.push(`${x},${y}`);
          if (this.screen === 'lobby' && at(NAV.menu)) this.screen = 'main-menu';
          else if (this.screen === 'main-menu' && at(NAV.menuStorage)) this.screen = 'storage-fragments';
          else if (this.screen === 'storage-fragments' && at(NAV.firstFragmentCard)) this.screen = 'popup';
          else throw new Error(`Unexpected navigation click at ${x},${y} on ${this.screen}`);
          return ok({ status: 'ok', lastInput: this.lastInput });
        }
        const near = (p: { x: number; y: number }) => Math.abs(p.x - x) < 40 && Math.abs(p.y - y) < 40;
        if (near(STORAGE_TRASH.button)) {
          this.clicks.push(`trash ${this.index}`);
          if (!this.trashIgnored) this.storage[this.index].trash = !this.storage[this.index].trash;
        } else if (near(STORAGE_LAYOUT.nextArrow)) {
          this.clicks.push('next');
          if (this.index < this.storage.length - 1) {
            this.index++;
            this.stale = this.staleReads;
          }
        } else throw new Error(`Unexpected click at ${x},${y}`);
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
  }
}

let game: FakeStorage;
let logs: string[];
beforeEach(() => {
  game = new FakeStorage();
  logs = [];
  setMarkDeps({ api: game.api(), sleep: async () => undefined, random: () => 0.5, log: async (e) => void logs.push(`${e.message} | ${e.details}`) });
});

describe('Storage marking (Storage Assessment, phase 2)', () => {
  it('marks only the Discard pieces, skips one already marked, and stops when all are done', async () => {
    await useMarkPass.getState().start(gd, [game.target(1), game.target(2)]);
    const s = useMarkPass.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/every Discard piece is marked/);
    expect(s.marked).toBe(1);
    expect(s.already).toBe(1);
    expect(game.clicks).toEqual(['next', 'trash 1', 'next']);
    expect(game.storage.map((p) => p.trash)).toEqual([false, true, true, false]);
    expect(logs[0]).toMatch(/1 marked, 1 already marked/);
  });

  it('reads a half-drawn pop-up a second time instead of giving up on the piece (run 2, 2026-11-22)', async () => {
    game.halfDrawn.add(1);
    game.halfDrawn.add(3);
    await useMarkPass.getState().start(gd, []);
    const s = useMarkPass.getState();
    expect(s.seen).toBe(4);
    expect(s.unreadable).toBe(0);
    expect(s.message).toMatch(/0 pieces could not be read for certain/);
  });

  it('still counts a piece unreadable when the second look is no better (nothing is guessed)', async () => {
    game.storage[1].rows = [['Health', '+99'], ['Health', '0.8%'], ['Defense +3', '4.2%'], ['Defense +1', '+8'], ['Attack', '+5']]; // a value no roll gives
    await useMarkPass.getState().start(gd, []);
    expect(useMarkPass.getState().unreadable).toBeGreaterThanOrEqual(1);
  });

  it('waits while the pop-up still shows the old piece after the › click and then reads the new one (run 2)', async () => {
    game.staleReads = 2;
    await useMarkPass.getState().start(gd, []);
    const s = useMarkPass.getState();
    expect(s.seen).toBe(4);
    expect(s.unreadable).toBe(0);
  });

  it('keeps every piece it read, and calls the sweep complete only when it walked to the grid, read the whole list and nothing was unreadable (run 2, inventory sync)', async () => {
    game.screen = 'lobby';
    await useMarkPass.getState().start(gd, []);
    const s = useMarkPass.getState();
    expect(s.expected).toBe(4);
    expect(s.reads).toHaveLength(4);
    expect(s.complete).toBe(true);
    expect(s.reads.map((d) => d.slot)).toEqual(['ideal', 'denial', 'imagination', 'shock']);
  });

  it('is not complete when it started from an open pop-up (the game own count was not read)', async () => {
    await useMarkPass.getState().start(gd, []);
    const s = useMarkPass.getState();
    expect(s.reads).toHaveLength(4);
    expect(s.complete).toBe(false);
  });

  it('is not complete when a piece could not be read', async () => {
    game.screen = 'lobby';
    game.storage[1].rows = [['Health', '+99'], ['Health', '0.8%'], ['Defense +3', '4.2%'], ['Defense +1', '+8'], ['Attack', '+5']];
    await useMarkPass.getState().start(gd, []);
    const s = useMarkPass.getState();
    expect(s.unreadable).toBe(1);
    expect(s.reads).toHaveLength(3);
    expect(s.complete).toBe(false);
  });

  it('walks from the lobby to Storage > Memory Fragments by itself and opens the first piece (2026-11-22)', async () => {
    game.screen = 'lobby';
    await useMarkPass.getState().start(gd, [game.target(1)]);
    expect(game.navClicks).toHaveLength(3); // menu, Storage, first fragment
    expect(useMarkPass.getState().status).toBe('finished');
    expect(useMarkPass.getState().marked).toBe(1);
    expect(game.clicks.filter((c) => c.startsWith('trash'))).toEqual(['trash 1']);
    // the summary says how many pieces the game lists and how many could not be read for certain (2026-11-22)
    expect(useMarkPass.getState().expected).toBe(4);
    expect(useMarkPass.getState().message).toMatch(/0 pieces could not be read for certain; the game lists 4 in Storage and 2 were read./);
  });

  it('stops without clicking when the screen is not one it knows (2026-11-22)', async () => {
    game.screen = 'unknown';
    await useMarkPass.getState().start(gd, [game.target(1)]);
    expect(useMarkPass.getState().status).toBe('paused');
    expect(useMarkPass.getState().message).toMatch(/could not get to Storage/);
    expect(game.navClicks).toEqual([]);
    expect(game.clicks).toEqual([]);
  });

  it('a light panel without a rarity badge (a dialog) is not taken for a fragment pop-up (2026-11-22 live finding)', async () => {
    const target = game.target(1);
    const real = game.reply.bind(game);
    game.reply = () => {
      const r = real();
      r.colors.rarity = [210, 210, 210];
      return r;
    };
        await useMarkPass.getState().start(gd, [target]);
    expect(useMarkPass.getState().status).toBe('paused');
    expect(useMarkPass.getState().seen).toBe(0);
    expect(game.clicks).toEqual([]);
  });

  it('dismiss closes the result message of a finished run (Assessment page X and Esc, 2026-11-22)', async () => {
    await useMarkPass.getState().start(gd, [game.target(1)]);
    expect(useMarkPass.getState().message).not.toBe('');
    useMarkPass.getState().dismiss();
    expect(useMarkPass.getState()).toMatchObject({ status: 'idle', message: '' });
  });

  it('goes to the end when a Discard piece is not in Storage, and never clicks anything else', async () => {
    const gone = { ...game.target(0), level: 3 } as Fragment;
    await useMarkPass.getState().start(gd, [gone, game.target(3)]);
    const s = useMarkPass.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/last fragment.*1 marked.*1 not reached/);
    expect(game.clicks.filter((c) => c.startsWith('trash'))).toEqual(['trash 3']);
    const none = new FakeStorage();
    setMarkDeps({ api: none.api(), sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [gone]);
    expect(useMarkPass.getState().message).toMatch(/last fragment/);
    expect(none.clicks.every((c) => c === 'next')).toBe(true);
  });

  it('stops when the trash button does not turn red, without clicking anything else', async () => {
    game.trashIgnored = true;
    await useMarkPass.getState().start(gd, [game.target(0)]);
    const s = useMarkPass.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/did not turn red/);
    expect(game.clicks).toEqual(['trash 0']);
  });

  it('waits for the game to come back and carries on when the pop-up is unchanged (2026-11-20)', async () => {
    const api = game.api();
    let away = 0;
    const click: typeof api.click = async (...args) => {
      if (away++ === 0) return { ok: true as const, result: { status: 'not-foreground', lastInput: game.lastInput } };
      return api.click(...args);
    };
    const input: typeof api.input = async () => ({ ok: true as const, result: { lastInput: game.lastInput, now: game.lastInput + 5000, cursor: { x: 0, y: 0 } } });
    setMarkDeps({ api: { ...api, click, input }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [game.target(1)]);
    const s = useMarkPass.getState();
    expect(s.marked).toBe(1);
    expect(game.clicks).toContain('trash 1');
  });

  it('stops without clicking when the game stays away', async () => {
    const api = game.api();
    const click: typeof api.click = async () => ({ ok: true as const, result: { status: 'not-foreground', lastInput: game.lastInput } });
    let picks = 0;
    const pickWindow: typeof api.pickWindow = async () => (picks++ === 0 ? { ok: true as const, result: game.win } : { ok: true as const, result: null });
    setMarkDeps({ api: { ...api, click, pickWindow }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [game.target(1)]);
    expect(useMarkPass.getState().status).toBe('paused');
    expect(useMarkPass.getState().message).toMatch(/did not come back to the front within 20 seconds/);
    expect(game.clicks).toEqual([]);
  });

  it('says how many pieces the earlier part of an interrupted run marked when it is started again (2026-11-20)', async () => {
    const api = game.api();
    let trashClicks = 0;
    // The game goes away right before the second trash click and does not come back.
    const click: typeof api.click = async (hwnd, w, h, x, y) => {
      const nearTrash = Math.abs(x - STORAGE_TRASH.button.x) < 40 && Math.abs(y - STORAGE_TRASH.button.y) < 40;
      if (nearTrash && ++trashClicks === 2) return { ok: true as const, result: { status: 'not-foreground', lastInput: game.lastInput } };
      return api.click(hwnd, w, h, x, y);
    };
    let picks = 0;
    const pickWindow: typeof api.pickWindow = async () => (picks++ === 0 ? { ok: true as const, result: game.win } : { ok: true as const, result: null });
    setMarkDeps({ api: { ...api, click, pickWindow }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    const targets = [game.target(0), game.target(1)];
    await useMarkPass.getState().start(gd, targets);
    expect(useMarkPass.getState().status).toBe('paused');
    expect(useMarkPass.getState().marked).toBe(1);
    // Start again from the open piece with the game in front: the new summary mentions the earlier one.
    game.index = 1;
    setMarkDeps({ api: game.api(), sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, targets);
    expect(useMarkPass.getState().message).toMatch(/1 marked \(and 1 before the pause\)/);
  });

  it('waits until the player lets go of the mouse, checks the pop-up and carries on (2026-11-20)', async () => {
    const api = game.api();
    let touched = 0;
    // The player touches the mouse once, after the run's starting look; then lets go (3 s of quiet).
    let calls = 0;
    const input: typeof api.input = async () => {
      calls++;
      if (calls === 2 && touched++ === 0) game.lastInput += 5000;
      return { ok: true as const, result: { lastInput: game.lastInput, now: game.lastInput + 3000, cursor: { x: 0, y: 0 } } };
    };
    setMarkDeps({ api: { ...api, input }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [game.target(1), game.target(2)]);
    const s = useMarkPass.getState();
    expect(touched).toBe(1);
    // Piece 2 was already marked in the game; piece 1 is marked by this run.
    expect(s.marked).toBe(1);
    expect(s.already).toBe(1);
    expect(game.clicks).toContain('trash 1');
  });

  it('stops after the player touched the mouse more than three times in one run (2026-11-20)', async () => {
    const api = game.api();
    let calls = 0;
    const input: typeof api.input = async () => {
      // From the second look on, the player has touched it again every time, then let go.
      if (++calls > 1) game.lastInput += 5000;
      return { ok: true as const, result: { lastInput: game.lastInput, now: game.lastInput + 3000, cursor: { x: 0, y: 0 } } };
    };
    setMarkDeps({ api: { ...api, input }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [game.target(3)]);
    expect(useMarkPass.getState().status).toBe('paused');
    expect(useMarkPass.getState().message).toMatch(/touched the mouse or keyboard more than 3 times/);
  });

  it('pauses when the player uses the mouse', async () => {
    const api = game.api();
    let calls = 0;
    // The first look at the input is the run's starting point; the player moves the mouse after it.
    const input = () => Promise.resolve({ ok: true as const, result: { lastInput: game.lastInput + (calls++ > 0 ? 5000 : 0), now: 0, cursor: { x: 0, y: 0 } } });
    setMarkDeps({ api: { ...api, input }, sleep: async () => undefined, random: () => 0.5, log: async () => undefined });
    await useMarkPass.getState().start(gd, [game.target(2)]);
    expect(useMarkPass.getState().message).toMatch(/mouse or keyboard/);
    expect(game.clicks).toEqual([]);
  });
});
