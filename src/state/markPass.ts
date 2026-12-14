import { create } from 'zustand';
import type { GameData } from '../domain/gameData';
import { displayKey } from '../domain/io/importer';
import { windowShapeProblem } from '../domain/ocr/windowShape';
import { SoftPauseBudget, describeDiffs, matchAfterPause, pickGameWindow, waitForGameInFront, waitForIdle } from './helperPause';
import { Pace, gapAfterRead, patienceUsed } from './pace';
import {
  fragmentReadFromReply,
  hasNextArrow,
  looksLikePopup,
  parseFragmentScreen,
  rarityFromColor,
  readSignature,
  STORAGE_LAYOUT,
  STORAGE_TRASH,
  storageMarkRequest,
  trashMarked,
  trashUnmarked,
  type Point,
  type ScreenReadReply,
  type ScreenReadRequest,
} from '../domain/ocr/fragmentScreen';
import { classifyScreen, NAV, readStorageTotal, SCREEN_LABEL, screenRequest, storageTotalRequest } from '../domain/ocr/screenNav';
import type { Fragment } from '../domain/types';
import type { FragmentDraft } from '../domain/calc/rolls';
import { navigate } from './navigate';
import type { CznoApi } from '../shared/czno-api';

/**
 * Fragment Analysis, phase 2 (the owner, 2026-10-25): marks the pieces the assessment calls Discard with the
 * game's trash icon. The player opens Storage → Memory Fragments and clicks the first fragment; the app
 * reads each pop-up, and when the piece matches a Discard piece (same stats, as Equip for me matches pieces)
 * and its trash button is grey, clicks the button and checks it turned red. Then › to the next piece, until
 * every Discard piece is marked, the list ends or wraps around.
 *
 * It only ever clicks the trash button (which only marks a piece; it never dismantles) and ›. It pauses when
 * the player uses the mouse or keyboard, or the game is not in front; every run goes to the error log.
 */

export type MarkStatus = 'idle' | 'waiting-window' | 'running' | 'paused' | 'finished';

export interface MarkStore {
  status: MarkStatus;
  message: string;
  /** Pieces read so far, marked by this run, and already marked before. */
  seen: number;
  /** Pieces whose pop-up could not be read with certainty (skipped, never guessed), and the game's own count when the Storage grid was seen. */
  unreadable: number;
  expected: number | null;
  /** Every piece the run read with certainty, in the game's order (for keeping the saved inventory in step), and whether that is the whole Storage list. */
  reads: FragmentDraft[];
  complete: boolean;
  marked: number;
  already: number;
  /** Discard pieces this run looks for. */
  targets: number;
  elevationBlocked: boolean;
  start(gd: GameData, targets: Fragment[]): Promise<void>;
  pause(reason?: string): void;
  /** Closes the result message (a finished or stopped run); does nothing while a run is going. */
  dismiss(): void;
}

export interface MarkDeps {
  api: CznoApi['scan'] | null;
  sleep(ms: number): Promise<void>;
  random(): number;
  log(entry: { kind: string; message: string; details?: string }, pngDataUrl: string | null): Promise<unknown>;
}

const defaultDeps: MarkDeps = {
  get api() {
    return typeof window !== 'undefined' ? (window.czno?.scan ?? null) : null;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  random: Math.random,
  log: (entry, png) => (typeof window !== 'undefined' && window.czno ? window.czno.app.log(entry, png) : Promise.resolve()),
};
/** Pieces read with certainty in the current run (copied into the store when the run ends). */
let readDrafts: FragmentDraft[] = [];
let deps: MarkDeps = defaultDeps;
export function setMarkDeps(d: Partial<MarkDeps>): void {
  deps = Object.defineProperties(Object.create(defaultDeps) as MarkDeps, Object.getOwnPropertyDescriptors(d));
}

const SETTLE_MS = 1200;
/** Wait after a › click (a little random), then read again every POLL_MS until the next piece shows, for at most PATIENCE_MS. */
const NEXT_DELAY_MS: [number, number] = [250, 400];
/** Run 2 (2026-11-22): the pop-up shows the next piece ~0.25 s after the › click and is stable ~0.35 s (measured live), so the wait starts at 100 ms + up to 100 ms random and learns (see pace.ts). NEXT_DELAY_MS is the slow fallback range. */
const NEXT_BASE_MS = 100;
const NEXT_JITTER_MS = 100;
const POLL_MS = 200;
const PATIENCE_MS = 2500;
const OWN_INPUT_SLACK_MS = 250;
const MAX_PIECES = 5000;

class Stop extends Error {
  constructor(
    readonly status: MarkStatus,
    message: string,
  ) {
    super(message);
  }
}

let generation = 0;

/**
 * What an interrupted run had marked (the owner, 2026-11-20): pressing Mark in game again continues from the open piece, and
 * the summary then also says how many pieces the earlier part marked, for the same list of Discard pieces.
 */
let earlier: { key: string; marked: number } | null = null;

export const useMarkPass = create<MarkStore>((set, get) => {
  const run = async (gd: GameData, gen: number, targets: Fragment[]) => {
    const api = deps.api!;
    const remaining = new Map<string, number>();
    for (const f of targets) remaining.set(displayKey(gd, f), (remaining.get(displayKey(gd, f)) ?? 0) + 1);
    const left = () => [...remaining.values()].reduce((a, b) => a + b, 0);
    const picked = await pickGameWindow(api);
    if (gen !== generation) return;
    if (!picked.ok) throw new Stop('paused', picked.error);
    if (!picked.result) throw new Stop('paused', 'No game window was chosen. Press Mark in game, then switch to the game within a minute.');
    const hwnd = picked.result.hwnd;
    // A window that is not 16:9 would put every click in the wrong place (the owner, 2026-11-20).
    const shape = windowShapeProblem(picked.result.client);
    if (shape) throw new Stop('paused', shape);
    const self = await api.selfElevated();
    if (!(self.ok && self.result === 'yes') && picked.result.elevated !== 'no') {
      set({ elevationBlocked: true });
      throw new Stop('paused', 'The game runs as administrator, so Windows blocks clicks from this app. Restart Ghostly’s CZN Optimizer as administrator.');
    }
    const begun = await api.begin(hwnd);
    if (!begun.ok) throw new Stop('paused', begun.error);
    set({ status: 'running', message: 'Starting… keep your hands off the mouse and keyboard.' });
    await deps.sleep(SETTLE_MS);

    let ownInput: number | null = null;
    {
      const inp = await api.input();
      if (inp.ok) ownInput = inp.result.lastInput;
    }
    const alive = () => {
      if (gen !== generation) throw new Stop('paused', '');
    };
    let lastReply: ScreenReadReply | null = null;
    const soft = new SoftPauseBudget();
    const read = async (): Promise<ScreenReadReply> => {
      alive();
      const res = await api.read({ ...storageMarkRequest(), hwnd });
      if (!res.ok) throw new Stop('paused', `Could not read the screen: ${res.error}`);
      lastReply = res.result;
      return res.result;
    };
    const readAny = async (req: ScreenReadRequest): Promise<ScreenReadReply> => {
      alive();
      const res = await api.read({ ...req, hwnd });
      if (!res.ok) throw new Stop('paused', `Could not read the screen: ${res.error}`);
      return res.result;
    };
    /**
     * The game lost focus (the owner, 2026-11-20): nothing is clicked while waiting up to 20 s for it to come back; then,
     * once the player has let go of the mouse and keyboard, the pop-up is read again and the run carries on only if
     * it shows exactly what it showed before.
     */
    const settleAfterPause = async (what: string) => {
      const idle = await waitForIdle(api, deps.sleep);
      if (idle === null) throw new Stop('paused', 'The mouse or keyboard kept moving, so I waited and then stopped. Nothing was clicked. Press Mark in game to continue from the open piece.');
      ownInput = idle;
      const before = lastReply;
      const cmp = before ? await matchAfterPause(async () => { const r = await api.read({ ...storageMarkRequest(), hwnd }); return r.ok ? r.result : null; }, before, deps.sleep) : null;
      if (!before || !cmp || !cmp.same) throw new Stop('paused', `${what}, but the pop-up is not what it was${describeDiffs(cmp?.diffs ?? [])}, so I stopped without clicking. Press Mark in game to continue from the open piece.`);
      set({ message: `${what} and the pop-up is unchanged. Carrying on…` });
    };
    const regainGame = async () => {
      if (!soft.take()) throw new Stop('paused', `The game lost focus again (more than ${soft.max} times in one run), so I stopped. Nothing was clicked. Press Mark in game to continue from the open piece.`);
      set({ message: 'The game lost focus. Waiting up to 20 seconds for it to come back; nothing is clicked meanwhile…' });
      if (!(await waitForGameInFront(api, hwnd, deps.sleep))) throw new Stop('paused', 'The game did not come back to the front within 20 seconds, so I stopped. Nothing was clicked. Press Mark in game to continue from the open piece.');
      await settleAfterPause('The game is back');
    };
    /** The player touched the mouse or keyboard (the owner, 2026-11-20): wait until they let go, check the pop-up, carry on (three times at most per run). */
    const softInput = async () => {
      if (!soft.take()) throw new Stop('paused', `You touched the mouse or keyboard more than ${soft.max} times in this run, so I stopped. Nothing was clicked. Press Mark in game to continue from the open piece.`);
      set({ message: 'You touched the mouse or keyboard. Waiting until you let go, then I check the pop-up and carry on…' });
      await settleAfterPause('You let go');
    };
    const click = async (p: Point) => {
      alive();
      const inp = await api.input();
      if (!inp.ok) throw new Stop('paused', inp.error);
      if (ownInput !== null && inp.result.lastInput - ownInput > OWN_INPUT_SLACK_MS) await softInput();
      let res = await api.click(hwnd, STORAGE_LAYOUT.refWidth, STORAGE_LAYOUT.refHeight, p.x, p.y);
      if (res.ok && res.result.status === 'not-foreground') {
        await regainGame();
        res = await api.click(hwnd, STORAGE_LAYOUT.refWidth, STORAGE_LAYOUT.refHeight, p.x, p.y);
      }
      if (!res.ok) throw new Stop('paused', res.error);
      if (res.result.status === 'not-foreground') throw new Stop('paused', 'The game is not the window in front, so I stopped. Nothing was clicked.');
      if (res.result.status === 'blocked') {
        set({ elevationBlocked: true });
        throw new Stop('paused', 'Windows blocked the click. Restart Ghostly’s CZN Optimizer as administrator.');
      }
      if (res.result.status !== 'ok') throw new Stop('paused', `The click was not sent (${res.result.status}).`);
      ownInput = res.result.lastInput;
    };

    let first: string | null = null;
    let last: string | null = null;
    let sameCount = 0;
    const pace = new Pace(NEXT_BASE_MS, NEXT_DELAY_MS[1] * 2 - NEXT_BASE_MS);
    for (let n = 0; n < MAX_PIECES; n++) {
      // The next piece (after a › click the old one may still show, or a half-drawn one).
      let r = await read();
      if (n > 0) {
        const stale = (x: typeof r) => !looksLikePopup(STORAGE_LAYOUT, x) || readSignature(fragmentReadFromReply(STORAGE_LAYOUT, x)) === last;
        if (stale(r)) pace.late();
        else pace.good();
        // The pause between attempts shrinks by the time a read takes; the patience stays the same real time.
        for (let waited = 0; waited < PATIENCE_MS && stale(r); ) {
          const gap = gapAfterRead(POLL_MS, r.ms);
          await deps.sleep(gap);
          r = await read();
          waited += patienceUsed(POLL_MS, gap, r.ms);
        }
      }
      let popupOk = looksLikePopup(STORAGE_LAYOUT, r) && !!rarityFromColor(gd, r.colors.rarity);
      if (n === 0 && popupOk) {
        // (live 2026-11-22, 2491x1401: a Details page was taken for a pop-up) a screen the route table names that is not Storage is no fragment pop-up
        const known = classifyScreen(await readAny(screenRequest()));
        if (known !== 'unknown' && !known.startsWith('storage')) popupOk = false;
      }
      if (n === 0 && !popupOk) {
        // (a light panel alone is not enough: the Combatant List's filter dialog has one too, but only a fragment pop-up has a rarity badge)
        // Smarter start (2026-11-22): from any screen the route table knows, walk to Storage > Memory Fragments and open the first piece.
        set({ message: 'No fragment pop-up is open. Going to Storage > Memory Fragments…' });
        const nav = await navigate('storage-fragments', { read: readAny, click, sleep: deps.sleep });
        if (nav.ok) set({ expected: readStorageTotal(await readAny(storageTotalRequest())) });
        if (!nav.ok) throw new Stop('paused', `I could not get to Storage > Memory Fragments (the game shows ${SCREEN_LABEL[nav.screen]}). In the game, open Storage → Memory Fragments and click a fragment, then press Mark in game again. Nothing else was clicked.`);
        await click(NAV.firstFragmentCard);
        r = await read();
        for (let waited = 0; waited < PATIENCE_MS && !looksLikePopup(STORAGE_LAYOUT, r); waited += POLL_MS) {
          await deps.sleep(POLL_MS);
          r = await read();
        }
      }
      if (!looksLikePopup(STORAGE_LAYOUT, r)) throw new Stop('paused', 'No fragment pop-up is open. In the game, open Storage → Memory Fragments and click a fragment, then press Mark in game again.');
      const screen = fragmentReadFromReply(STORAGE_LAYOUT, r);
      const sig = readSignature(screen);
      if (first && n > 2 && sig === first && sig !== last) throw new Stop('finished', `Finished: back at the first fragment.`);
      if (sig === last) {
        if (++sameCount >= 2) throw new Stop('finished', 'Finished: › no longer shows a new fragment.');
      } else {
        sameCount = 0;
        first ??= sig;
        last = sig;
        set({ seen: get().seen + 1 });
        let parsed = parseFragmentScreen(gd, screen);
        if (!parsed.ok) {
          // One more look after a short wait (run 2): the pop-up may still have been drawing when it was read. An unreadable piece stays unreadable; nothing is guessed.
          pace.late();
          await deps.sleep(250);
          const again = await read();
          if (looksLikePopup(STORAGE_LAYOUT, again)) {
            const screen2 = fragmentReadFromReply(STORAGE_LAYOUT, again);
            const parsed2 = parseFragmentScreen(gd, screen2);
            if (parsed2.ok) {
              parsed = parsed2;
              r = again;
              const sig2 = readSignature(screen2);
              if (first === sig) first = sig2;
              last = sig2;
            }
          }
        }
        if (!parsed.ok) set({ unreadable: get().unreadable + 1 });
        else if (parsed.draft) readDrafts.push(parsed.draft);
        const key = parsed.ok && parsed.draft ? displayKey(gd, parsed.draft) : null;
        if (key && (remaining.get(key) ?? 0) > 0) {
          remaining.set(key, remaining.get(key)! - 1);
          if (trashMarked(r)) set({ already: get().already + 1 });
          else if (!trashUnmarked(r)) throw new Stop('paused', 'The trash button is not where it should be (top left of the fragment pop-up), so nothing was clicked.');
          else {
            set({ message: `Marking ${parsed.pieceName}…` });
            await click(STORAGE_TRASH.button);
            let after = await read();
            for (let waited = 0; waited < PATIENCE_MS && !trashMarked(after); waited += POLL_MS) {
              await deps.sleep(POLL_MS);
              after = await read();
            }
            if (!trashMarked(after)) throw new Stop('paused', `The trash button did not turn red on ${parsed.pieceName}; nothing else was clicked.`);
            set({ marked: get().marked + 1 });
          }
          if (left() === 0) throw new Stop('finished', 'Finished: every Discard piece is marked.');
        }
      }
      set({ message: `Read ${get().seen}, marked ${get().marked}${get().already ? ` (${get().already} already marked)` : ''}, ${left()} to go…` });
      if (!hasNextArrow(STORAGE_LAYOUT, r)) throw new Stop('finished', 'Finished: this is the last fragment (no › arrow).');
      await click(STORAGE_LAYOUT.nextArrow);
      await deps.sleep(pace.wait(deps.random() * NEXT_JITTER_MS));
    }
    throw new Stop('finished', `Stopped after ${MAX_PIECES} pieces (safety limit).`);
  };

  return {
    status: 'idle',
    message: '',
    seen: 0,
    unreadable: 0,
    expected: null,
    reads: [],
    complete: false,
    marked: 0,
    already: 0,
    targets: 0,
    elevationBlocked: false,

    async start(gd, targets) {
      const api = deps.api;
      if (!api) {
        set({ status: 'paused', message: 'Marking in the game needs the desktop app.' });
        return;
      }
      const gen = ++generation;
      readDrafts = [];
      const key = targets.map((f) => displayKey(gd, f)).sort().join('|');
      const before = earlier && earlier.key === key ? earlier.marked : 0;
      set({ status: 'waiting-window', message: before ? `Continuing from the open piece (${before} marked earlier). Switch to the game now (Alt+Tab or its taskbar button) within a minute…` : 'Switch to the game now (Alt+Tab or its taskbar button) within a minute…', seen: 0, unreadable: 0, expected: null, reads: [], complete: false, marked: 0, already: 0, targets: targets.length, elevationBlocked: false });
      let status: MarkStatus = 'paused';
      let message = '';
      try {
        await run(gd, gen, targets);
      } catch (err) {
        if (err instanceof Stop) {
          status = err.status;
          message = err.message;
        } else message = err instanceof Error ? err.message : String(err);
      }
      if (gen === generation) generation++;
      else if (!message) return;
      const s = get();
      // Pieces the earlier part marked read as "already marked" now, so they are not counted twice.
      const summary = `${s.marked} marked${before ? ` (and ${before} before the pause)` : ''}, ${s.already} already marked, ${s.seen} read, ${Math.max(0, s.targets - s.marked - s.already)} not reached. ${s.unreadable} piece${s.unreadable === 1 ? '' : 's'} could not be read for certain${s.expected !== null ? `; the game lists ${s.expected} in Storage and ${s.seen} were read${s.expected === s.seen ? ' (complete)' : ''}` : ''}.`;
      earlier = status === 'paused' ? { key, marked: before + s.marked } : null;
      // The sweep is the whole list only when the game's own count was read and every piece of it was read with certainty.
      const complete = s.expected !== null && s.expected === s.seen && s.unreadable === 0 && readDrafts.length === s.seen && before === 0;
      set({ status, message: message ? `${message} ${summary}` : summary, reads: readDrafts, complete });
      await deps.log({ kind: 'scan-mark', message: `Storage marking: ${message || 'stopped'}`, details: summary }, null).catch(() => undefined);
      await api.end().catch(() => undefined);
      await api.focusApp().catch(() => undefined);
    },

    dismiss() {
      if (get().status === 'running' || get().status === 'waiting-window') return;
      set({ status: 'idle', message: '', elevationBlocked: false });
    },

    pause(reason = 'Stopped.') {
      if (get().status !== 'running' && get().status !== 'waiting-window') return;
      generation++;
      set({ status: 'paused', message: reason });
      void deps.api?.end().catch(() => undefined);
    },
  };
});
