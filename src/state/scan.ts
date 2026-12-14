import { create } from 'zustand';
import type { FragmentDraft } from '../domain/calc/rolls';
import {
  fragmentReadFromReply,
  fragmentReadRequest,
  hasNextArrow,
  looksLikePopup,
  parseFragmentScreen,
  readSignature,
  STORAGE_LAYOUT,
} from '../domain/ocr/fragmentScreen';
import type { GameData } from '../domain/gameData';
import { windowShapeProblem } from '../domain/ocr/windowShape';
import { SoftPauseBudget, pickGameWindow, waitForGameInFront, waitForIdle } from './helperPause';
import type { CznoApi, ScanWindow } from '../shared/czno-api';

/**
 * Fragment scan of the in-game storage pop-up.
 *
 *  - watch: the player presses ">" in the game; every new fragment that appears is read. No input
 *    is ever sent to the game.
 *  - auto: the app presses ">" itself (one left click on the arrow, only while the game is in front
 *    and the arrow is visible), at a human pace. Any mouse or keyboard use by the player pauses it.
 *
 * Progress is kept after every piece (in this computer's app storage, without pictures), so a scan
 * can be paused, resumed after a restart, or started over. Nothing reaches the inventory until the
 * player reviews the list and imports it.
 */

export type ScanMode = 'watch' | 'auto';
export type ScanStatus = 'idle' | 'waiting-window' | 'running' | 'paused' | 'finished';

export interface ScannedPiece {
  n: number;
  signature: string;
  draft: FragmentDraft | null;
  pieceName: string;
  problems: string[];
  corrections: string[];
  /** Small picture of the pop-up, kept (in memory only) for pieces that need a look. */
  snapshot?: string;
  /** Left out of the import. Pieces that need a look start out excluded until the player ticks them. */
  excluded: boolean;
  /** Saved separately through the fragment editor, so the import skips it. */
  savedManually?: boolean;
  at: string;
}

export interface ScanStore {
  mode: ScanMode;
  status: ScanStatus;
  /** What is happening, or why the scan paused. */
  message: string;
  window: ScanWindow | null;
  pieces: ScannedPiece[];
  startedAt: string | null;
  lastReadMs: number | null;
  /** The game runs as administrator and this app does not: Windows will block the clicks. */
  elevationBlocked: boolean;

  setMode(mode: ScanMode): void;
  start(gd: GameData): Promise<void>;
  pause(reason?: string): void;
  restart(): void;
  toggleExcluded(n: number): void;
  markSavedManually(n: number): void;
  clear(): void;
}

const STORAGE_KEY = 'czno.scan.v1';
const MAX_PIECES = 5000;
const SETTLE_MS = 1200;
const WATCH_POLL_MS = 450;
/**
 * Wait after a › click before the first read (a little random, a human-like pace). The screen is then
 * read again every POLL_MS until the next fragment shows cleanly, for at most PATIENCE_MS.
 */
const AUTO_DELAY_MS: [number, number] = [250, 400];
const POLL_MS = 200;
const PATIENCE_MS = 2500;
/** Input within this long after our own click is treated as the click itself. */
const OWN_INPUT_SLACK_MS = 250;

/** Injected so tests can drive the scan with a fake game. */
export interface ScanDeps {
  api: CznoApi['scan'] | null;
  sleep(ms: number): Promise<void>;
  random(): number;
  now(): string;
}

const defaultDeps: ScanDeps = {
  // Looked up when used: the Tauri bridge installs window.czno after this module loads.
  get api() {
    return typeof window !== 'undefined' ? (window.czno?.scan ?? null) : null;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  random: Math.random,
  now: () => new Date().toISOString(),
};
let deps: ScanDeps = defaultDeps;
export function setScanDeps(d: Partial<ScanDeps>): void {
  deps = Object.defineProperties(Object.create(defaultDeps) as ScanDeps, Object.getOwnPropertyDescriptors(d));
}

interface Saved {
  mode: ScanMode;
  startedAt: string | null;
  window: ScanWindow | null;
  pieces: Omit<ScannedPiece, 'snapshot'>[];
}

function load(): Partial<Saved> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return raw ? (JSON.parse(raw) as Saved) : {};
  } catch {
    return {};
  }
}

function persist(s: Pick<ScanStore, 'mode' | 'startedAt' | 'window' | 'pieces'>): void {
  try {
    const saved: Saved = { mode: s.mode, startedAt: s.startedAt, window: s.window, pieces: s.pieces.map(({ snapshot: _snapshot, ...p }) => p) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    /* storage full or unavailable: the scan still works, it just cannot be resumed after a restart */
  }
}

/** Each start/pause bumps this; a running loop stops as soon as it sees a newer value. */
let generation = 0;

const saved = load();

export const useScan = create<ScanStore>((set, get) => {
  const update = (patch: Partial<ScanStore>) => {
    set(patch);
    if ('pieces' in patch || 'window' in patch || 'mode' in patch || 'startedAt' in patch) persist(get());
  };

  const stopWith = async (status: ScanStatus, message: string) => {
    generation++;
    update({ status, message });
    await deps.api?.end().catch(() => undefined);
    // The game is in front during a scan; bring the app back so the player sees what happened.
    await deps.api?.focusApp().catch(() => undefined);
  };

  /** Read the screen once. Returns null (after pausing) when something is wrong. */
  const readOnce = async (gd: GameData, hwnd: string) => {
    const api = deps.api!;
    const res = await api.read({ ...fragmentReadRequest(STORAGE_LAYOUT, true), hwnd });
    if (!res.ok) return { error: res.error } as const;
    const reply = res.result;
    set({ lastReadMs: reply.ms });
    if (!looksLikePopup(STORAGE_LAYOUT, reply)) return { notPopup: true, arrow: false } as const;
    const read = fragmentReadFromReply(STORAGE_LAYOUT, reply);
    const parsed = parseFragmentScreen(gd, read);
    return { notPopup: false, arrow: hasNextArrow(STORAGE_LAYOUT, reply), signature: readSignature(read), parsed, snapshot: reply.snapshot } as const;
  };

  const record = (r: { signature: string; parsed: ReturnType<typeof parseFragmentScreen>; snapshot?: string }) => {
    const pieces = get().pieces;
    const piece: ScannedPiece = {
      n: pieces.length + 1,
      signature: r.signature,
      draft: r.parsed.draft,
      pieceName: r.parsed.pieceName,
      problems: r.parsed.problems,
      corrections: r.parsed.corrections,
      snapshot: r.parsed.ok && r.parsed.corrections.length === 0 ? undefined : r.snapshot,
      excluded: !r.parsed.ok,
      at: deps.now(),
    };
    update({ pieces: [...pieces, piece] });
  };

  const loop = async (gd: GameData, gen: number) => {
    const api = deps.api!;
    const win = get().window!;
    const mode = get().mode;
    let ownInput: number | null = null;
    let sameCount = 0;
    const soft = new SoftPauseBudget();
    /** True for the one read that follows a soft pause: it shows the same piece again, which is not "› did not move on". */
    let readAfterWait = false;
    /** Time since the last › click while waiting for its result; null when not waiting. */
    let waited: number | null = null;
    if (mode === 'auto') {
      const inp = await api.input();
      if (inp.ok) ownInput = inp.result.lastInput;
    }
    while (gen === generation) {
      if (get().pieces.length >= MAX_PIECES) return stopWith('finished', `Stopped after ${MAX_PIECES} pieces (safety limit).`);
      const w = await api.window(win.hwnd);
      if (!w.ok || !w.result.exists) return stopWith('paused', 'The game window was closed.');

      if (mode === 'watch') {
        const r = await readOnce(gd, win.hwnd);
        if (gen !== generation) return;
        if ('error' in r) return stopWith('paused', `Could not read the screen: ${r.error}`);
        // Going back with "‹" shows pieces that were already read; they are not added twice.
        const seen = r.notPopup ? null : get().pieces.find((p) => p.signature === r.signature);
        if (!r.notPopup && !seen) record(r);
        set({
          message: r.notPopup
            ? 'Waiting for a fragment pop-up in Storage…'
            : seen && seen.n !== get().pieces.length
              ? `This fragment was already read (#${seen.n}).`
              : `Read ${get().pieces.length}. Press › in the game for the next one (wait for the count to go up).`,
        });
        await deps.sleep(WATCH_POLL_MS);
        continue;
      }

      // auto
      const r = await readOnce(gd, win.hwnd);
      if (gen !== generation) return;
      if ('error' in r) return stopWith('paused', `Could not read the screen: ${r.error}`);
      // Right after a click the game may still be switching: the old fragment, no pop-up, or a
      // half-drawn one that does not read cleanly. Read again shortly instead of acting on it.
      if (waited !== null && waited < PATIENCE_MS && (r.notPopup || r.signature === get().pieces.at(-1)?.signature || !r.parsed.ok)) {
        await deps.sleep(POLL_MS);
        waited += POLL_MS;
        continue;
      }
      waited = null;
      if (r.notPopup) return stopWith('paused', 'No fragment pop-up is open. In the game, open Storage → Memory Fragments and click a fragment, then resume.');
      const last = get().pieces.at(-1);
      const first = get().pieces[0];
      // If › wraps around from the last fragment to the first, stop instead of reading everything again.
      if (first && get().pieces.length > 2 && r.signature === first.signature && r.signature !== last?.signature) {
        return stopWith('finished', `Finished: back at the first fragment (${get().pieces.length} read).`);
      }
      const justWaited = readAfterWait;
      readAfterWait = false;
      if (r.signature === last?.signature) {
        if (!justWaited) sameCount++;
        if (sameCount >= 2) return stopWith('finished', `Finished: the last two clicks did not show a new fragment (${get().pieces.length} read).`);
      } else {
        sameCount = 0;
        record(r);
      }
      if (!r.arrow) return stopWith('finished', `Finished: this is the last fragment (no › arrow). ${get().pieces.length} read.`);

      // The player's own mouse/keyboard use pauses the scan.
      const inp = await api.input();
      if (!inp.ok) return stopWith('paused', inp.error);
      if (ownInput !== null && inp.result.lastInput - ownInput > OWN_INPUT_SLACK_MS) {
        // The player touched the mouse or keyboard (the owner, 2026-11-20): wait until they let go; the loop then reads the pop-up again before any click.
        if (!soft.take()) return stopWith('paused', `You touched the mouse or keyboard more than ${soft.max} times in this scan, so I stopped. ${get().pieces.length} pieces are kept; press Start to continue from the open piece.`);
        set({ message: 'You touched the mouse or keyboard. Waiting until you let go, then I read the pop-up again and carry on…' });
        const idle = await waitForIdle(api, deps.sleep);
        if (idle === null) return stopWith('paused', `The mouse or keyboard kept moving. ${get().pieces.length} pieces are kept; press Start to continue.`);
        ownInput = idle;
        waited = null;
        readAfterWait = true;
        continue;
      }
      if (gen !== generation) return;

      const click = await api.click(win.hwnd, STORAGE_LAYOUT.refWidth, STORAGE_LAYOUT.refHeight, STORAGE_LAYOUT.nextArrow.x, STORAGE_LAYOUT.nextArrow.y);
      if (!click.ok) return stopWith('paused', click.error);
      const status = click.result.status;
      if (status === 'not-foreground') {
        // The game lost focus (the owner, 2026-11-20): wait for it to come back; the loop reads the pop-up again before any click.
        if (!soft.take()) return stopWith('paused', `The game lost focus again (more than ${soft.max} times in one scan), so I stopped. ${get().pieces.length} pieces are kept; press Start to continue from the open piece.`);
        set({ message: 'The game lost focus. Waiting up to 20 seconds for it to come back; nothing is clicked meanwhile…' });
        if (!(await waitForGameInFront(api, win.hwnd, deps.sleep))) return stopWith('paused', `The game did not come back to the front within 20 seconds. ${get().pieces.length} pieces are kept; press Start to continue from the open piece.`);
        const idle = await waitForIdle(api, deps.sleep);
        if (idle === null) return stopWith('paused', `The mouse or keyboard kept moving. ${get().pieces.length} pieces are kept; press Start to continue.`);
        ownInput = idle;
        waited = null;
        readAfterWait = true;
        continue;
      }
      if (status === 'blocked') {
        set({ elevationBlocked: true });
        return stopWith('paused', 'Windows blocked the click. If the game runs as administrator, restart Ghostly’s CZN Optimizer as administrator, or use "Read as I click".');
      }
      if (status !== 'ok') return stopWith('paused', `The click was not sent (${status}).`);
      ownInput = click.result.lastInput;
      set({ message: `Reading… ${get().pieces.length} so far.` });
      const [lo, hi] = AUTO_DELAY_MS;
      const pause = lo + deps.random() * (hi - lo);
      await deps.sleep(pause);
      waited = pause;
    }
  };

  return {
    mode: saved.mode ?? 'watch',
    status: saved.pieces?.length ? 'paused' : 'idle',
    message: saved.pieces?.length ? `A scan with ${saved.pieces.length} pieces can be resumed.` : '',
    window: saved.window ?? null,
    pieces: (saved.pieces ?? []).map((p) => ({ ...p })),
    startedAt: saved.startedAt ?? null,
    lastReadMs: null,
    elevationBlocked: false,

    setMode(mode) {
      if (get().status === 'running' || get().status === 'waiting-window') return;
      update({ mode });
    },

    async start(gd) {
      const api = deps.api;
      if (!api) {
        set({ status: 'paused', message: 'The Game Reader needs the desktop app.' });
        return;
      }
      const gen = ++generation;
      update({
        status: 'waiting-window',
        message: 'Switch to the game now (Alt+Tab or its taskbar button) within a minute…',
        elevationBlocked: false,
        startedAt: get().startedAt ?? deps.now(),
      });
      const picked = await pickGameWindow(api);
      if (gen !== generation) return;
      if (!picked.ok) return stopWith('paused', picked.error);
      if (!picked.result) return stopWith('paused', 'No game window was chosen. Press Start, then switch to the game within a minute.');
      const win = picked.result;
      const prev = get().window;
      if (prev && prev.hwnd !== win.hwnd && get().pieces.length && prev.process && win.process && prev.process !== win.process) {
        return stopWith('paused', `That is a different program (${win.process}) than the one this scan started in (${prev.process}). Click into the game, or start over.`);
      }
      update({ window: win });
      if (get().mode === 'auto') {
        // Clicking › needs the 16:9 layout (the owner, 2026-11-20); reading only ("Read as I click") is left alone.
        const shape = windowShapeProblem(win.client);
        if (shape) return stopWith('paused', shape);
        const self = await api.selfElevated();
        const selfElevated = self.ok && self.result === 'yes';
        if (!selfElevated && win.elevated !== 'no') {
          set({ elevationBlocked: true });
          return stopWith(
            'paused',
            win.elevated === 'yes'
              ? 'The game runs as administrator, so Windows blocks clicks from this app. Restart Ghostly’s CZN Optimizer as administrator, or use "Read as I click".'
              : 'Windows would not say whether the game runs as administrator, which usually means it does. Restart Ghostly’s CZN Optimizer as administrator, or use "Read as I click".',
          );
        }
        const begun = await api.begin(win.hwnd);
        if (!begun.ok) return stopWith('paused', begun.error);
      }
      const carried = get().pieces.length;
      const continuing = carried ? ` Continuing: ${carried} piece${carried === 1 ? ' is' : 's are'} already read and will not be added twice.` : '';
      update({ status: 'running', message: (get().mode === 'auto' ? 'Starting… keep your hands off the mouse and keyboard.' : 'Watching the game…') + continuing });
      await deps.sleep(SETTLE_MS);
      if (gen !== generation) return;
      try {
        await loop(gd, gen);
      } catch (err) {
        await stopWith('paused', err instanceof Error ? err.message : String(err));
      }
    },

    pause(reason = 'Paused.') {
      if (get().status !== 'running' && get().status !== 'waiting-window') return;
      void stopWith('paused', reason);
    },

    restart() {
      generation++;
      void deps.api?.end().catch(() => undefined);
      update({ status: 'idle', message: '', pieces: [], startedAt: null, window: null, elevationBlocked: false });
    },

    toggleExcluded(n) {
      update({ pieces: get().pieces.map((p) => (p.n === n && p.draft && !p.savedManually ? { ...p, excluded: !p.excluded } : p)) });
    },

    markSavedManually(n) {
      update({ pieces: get().pieces.map((p) => (p.n === n ? { ...p, excluded: true, savedManually: true } : p)) });
    },

    clear() {
      generation++;
      update({ status: 'idle', message: '', pieces: [], startedAt: null, window: null, elevationBlocked: false });
    },
  };
});
