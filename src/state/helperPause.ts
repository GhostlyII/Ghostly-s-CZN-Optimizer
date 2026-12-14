import type { ScreenReadReply } from '../domain/ocr/fragmentScreen';
import type { CznoApi } from '../shared/czno-api';
import { pickOnlyGame } from './gamePick';

/**
 * Lenient pauses for the game helpers (the owner, 2026-11-20). A helper used to end its run whenever the game lost
 * focus or the player touched the mouse or keyboard. Now it waits, looks at the screen again and carries on
 * only when the screen is exactly what it expected; anything else is still a normal pause. Nothing here
 * sends input to the game: it only waits and reads.
 */

type ScanApi = CznoApi['scan'];

/** How long the game may stay away from the front before the run pauses. */
export const GAME_RETURN_MS = 20_000;
/** The player must have left the mouse and keyboard alone this long before a soft pause ends. */
export const SOFT_IDLE_MS = 1_500;
/** How long to wait for that idle time before giving up. */
export const SOFT_IDLE_WAIT_MS = 10_000;
/** Soft pauses a single run allows (input touches and focus losses together), then a normal pause. */
export const MAX_SOFT_PAUSES = 3;

const POLL_MS = 300;

/**
 * Picking the game window at Start (item 13, the owner 2026-11-20). When this app already picked the game earlier in
 * this session, it first tries to bring that window to the front itself, so the 60 second manual switch is
 * skipped. Native side: only that remembered window, only while it is the same program; any doubt (window
 * gone, other program, Windows refusing to switch) and the player switches by hand exactly as before. Used only
 * at Start, never mid-run to win focus back (a lost focus still pauses the run).
 */
let lastGame: { hwnd: string; process: string } | null = null;

/**
 * Whether the remembered game window runs as administrator ("yes", "no", or "unknown": Windows would not say, which usually means it does);
 * null while no game window is known. The buttons that click into the game use it (5.0.119): they are greyed out only when the app is not
 * administrator and the game is (or may be).
 */
let lastElevated: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function rememberGameWindow(w: { hwnd: string; process?: string; elevated?: string }): void {
  if (w.process) lastGame = { hwnd: String(w.hwnd), process: w.process };
  if (w.process && lastElevated !== (w.elevated ?? 'unknown')) {
    lastElevated = w.elevated ?? 'unknown';
    emit();
  }
}

export function gameElevation(): string | null {
  return lastElevated;
}
export function subscribeGameElevation(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Read-only look at the remembered game window (no input, no click): updates the elevation, or forgets the window when it is gone. */
export async function refreshGameElevation(api: ScanApi): Promise<void> {
  if (!lastGame) return;
  const r = await api.window(lastGame.hwnd).catch(() => null);
  if (!r?.ok) return;
  if (!r.result.exists) {
    lastGame = null;
    if (lastElevated !== null) {
      lastElevated = null;
      emit();
    }
    return;
  }
  const next = r.result.elevated ?? 'unknown';
  if (next !== lastElevated) {
    lastElevated = next;
    emit();
  }
}

/** Test hook. */
export function forgetGameWindow(): void {
  lastGame = null;
  lastElevated = null;
  emit();
}

export async function pickGameWindow(api: ScanApi, limitMs = 60000): ReturnType<ScanApi['pickWindow']> {
  if (lastGame && api.focusGame) {
    const known = lastGame;
    const f = await api.focusGame(known.hwnd, known.process).catch(() => null);
    if (f?.ok && f.result.status === 'focused') {
      // Answers at once while the game is in front; a few seconds for Windows to finish the switch.
      const p = await api.pickWindow(3000);
      if (p.ok && p.result && String(p.result.hwnd) === known.hwnd) {
        rememberGameWindow(p.result);
        return p;
      }
    }
  }
  // Only a window whose process is the game's is taken (the helpers click, so a title alone is not enough): another program or the launcher in front is waited out.
  const p = await pickOnlyGame(api, { verifiedProcess: null, titleOk: false, limitMs });
  if (p.ok && p.result) rememberGameWindow(p.result);
  return p;
}

/**
 * Waits (without clicking) until the chosen game window is in front again; false after `limitMs`. Time is the
 * sum of the waits and of the time the window lookup itself took, so tests with an instant fake clock finish fast.
 */
export async function waitForGameInFront(api: ScanApi, hwnd: string, sleep: (ms: number) => Promise<void>, limitMs = GAME_RETURN_MS, now: () => number = Date.now): Promise<boolean> {
  let waited = 0;
  while (waited < limitMs) {
    const t0 = now();
    const w = await api.pickWindow(Math.max(300, Math.min(3000, limitMs - waited)));
    if (w.ok && w.result && String(w.result.hwnd) === String(hwnd)) return true;
    // pickWindow answers at once while some other window is in front (and after the short time given when only this app is).
    await sleep(POLL_MS);
    waited += POLL_MS + Math.max(0, now() - t0);
  }
  return false;
}

/**
 * Waits until the player has not touched the mouse or keyboard for `idleMs`, and returns the time of the last
 * input (the new baseline for "has the player used the mouse since my last click"); null if there was no quiet
 * moment within `limitMs`.
 */
export async function waitForIdle(api: ScanApi, sleep: (ms: number) => Promise<void>, idleMs = SOFT_IDLE_MS, limitMs = SOFT_IDLE_WAIT_MS): Promise<number | null> {
  let waited = 0;
  for (;;) {
    const inp = await api.input();
    if (!inp.ok) return null;
    if (inp.result.now - inp.result.lastInput >= idleMs) return inp.result.lastInput;
    if (waited >= limitMs) return null;
    await sleep(POLL_MS);
    waited += POLL_MS;
  }
}

/** True when two reads of the same request show the same text everywhere (the screen did not change). */
export function sameScreen(a: ScreenReadReply | null | undefined, b: ScreenReadReply | null | undefined): boolean {
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a.texts), ...Object.keys(b.texts)]);
  for (const k of keys) if ((a.texts[k] ?? '') !== (b.texts[k] ?? '')) return false;
  return true;
}

/** Keys that say WHICH screen or piece this is: they must match exactly after a pause. */
const IDENTITY_KEY = /^(title|name|level|dialogTitle|filterHeader|atab|ptitle|plevel|pbutton|numeral|viewDetails|carousel|bottom|total)$/;

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export interface ScreenCompare {
  same: boolean;
  /** Every text that differs, for the message and the error log. */
  diffs: { key: string; before: string; after: string }[];
}

/**
 * Run 3 (2026-11-22; the owner: "the screen is not what it was" after only switching windows). After a pause the screen is read again and compared
 * with the read before it. An exact match of every text was too strict: the game's own animation, a hover under the cursor the player left
 * behind or one OCR slip changes a text without changing the screen. The screens match when the identity texts (title, name, piece header, button)
 * are exactly equal and at most two other texts differ, each by no more than two characters. Anything else is a real change, and the message names
 * what differed (so a false alarm can be traced).
 */
export function compareScreens(a: ScreenReadReply | null | undefined, b: ScreenReadReply | null | undefined): ScreenCompare {
  if (!a || !b) return { same: false, diffs: [] };
  const diffs: ScreenCompare['diffs'] = [];
  for (const k of new Set([...Object.keys(a.texts), ...Object.keys(b.texts)])) {
    const x = (a.texts[k] ?? '').trim();
    const y = (b.texts[k] ?? '').trim();
    if (x !== y) diffs.push({ key: k, before: x, after: y });
  }
  const identity = diffs.some((d) => IDENTITY_KEY.test(d.key));
  const loose = diffs.length <= 2 && diffs.every((d) => editDistance(d.before, d.after) <= 2);
  return { same: diffs.length === 0 || (!identity && loose), diffs };
}

/** "pvalue2 '+8' -> '+9'" for a stop message. */
export function describeDiffs(diffs: ScreenCompare['diffs']): string {
  if (!diffs.length) return '';
  return ' (changed: ' + diffs.slice(0, 4).map((d) => `${d.key} "${d.before.slice(0, 24)}" → "${d.after.slice(0, 24)}"`).join(', ') + (diffs.length > 4 ? `, and ${diffs.length - 4} more` : '') + ')';
}

/**
 * After a pause: reads the screen again (up to three times, half a second apart, so an animation or a hover has time to settle) and returns as
 * soon as it matches the read from before the pause.
 */
export async function matchAfterPause(read: () => Promise<ScreenReadReply | null>, before: ScreenReadReply | null | undefined, sleep: (ms: number) => Promise<void>): Promise<ScreenCompare> {
  let last: ScreenCompare = { same: false, diffs: [] };
  for (let i = 0; i < 3; i++) {
    const again = await read();
    if (!again) return { same: false, diffs: [] };
    last = compareScreens(before, again);
    if (last.same) return last;
    if (i < 2) await sleep(500);
  }
  return last;
}

/** Counts a run's soft pauses so a restless run still ends in a normal pause. */
export class SoftPauseBudget {
  private used = 0;
  constructor(readonly max = MAX_SOFT_PAUSES) {}
  /** Uses one; false when none are left. */
  take(): boolean {
    if (this.used >= this.max) return false;
    this.used++;
    return true;
  }
  get count(): number {
    return this.used;
  }
}
