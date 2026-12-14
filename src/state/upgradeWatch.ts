import { windowShapeProblem } from '../domain/ocr/windowShape';
import { create } from 'zustand';
import { assessInventory, GRADE_A, rateForCharacter, UPGRADE_MIN_CHANCE_A, type PieceAssessment } from '../domain/calc/assessment';

/** The build grade B on the rating's percent scale (for the session summary). */
const GRADE_B = 70;
import { mainStatValueAt, validateFragment, type FragmentDraft } from '../domain/calc/rolls';
import { linesRect, matchUpgradePiece, nextRollRanges, upgradeChanges, upgradePatch } from '../domain/calc/upgradeWatch';
import type { GameData } from '../domain/gameData';
import { displayKey } from '../domain/io/importer';
import { detailsView, readListPanelAnySlot, slotPanelRequest } from '../domain/ocr/characterScreens';
import pieceIconJson from '@data/game/piece-icons.json';
import { loadPieceIcons, type PieceIconFile } from '../domain/ocr/pieceIcon';
import { editDistance, fragmentReadFromReply, parseFragmentScreen, UPGRADE_LAYOUT, upgradeQuickKey, upgradeQuickRequest, upgradeReadRequest, upgradeScreen } from '../domain/ocr/fragmentScreen';
import { APP_VERSION } from '../persistence/schema';
import { pickOnlyGame } from './gamePick';
import { GAME_TITLE, isGameWindow, isLauncherProcess } from '../shared/launcherWindows';
import type { Fragment } from '../domain/types';
import type { CznoApi, ScanWindow } from '../shared/czno-api';
import { fmtStat } from '../ui/format';
import { useApp } from './store';
import { rollStudyRow } from '../domain/rollStudy';
import { queueRollRow, rollShareOn, rollStudyAvailable } from './rollStudyShare';

/**
 * "Keep upgrading?" overlay (Fragment Analysis phase 4, the owner 2026-10-25). A small window on top of the game with a
 * Scan button: each Scan reads the game screen once (the Upgrade screen, or the selected piece on a character's
 * Memory Fragments list), recognises the piece and shows its grade and advice. A Scan after an upgrade (no
 * confirmation in the game: "+N" just goes up) records it: the app's copy is updated (one undo step), the roll
 * log gets a line, and the overlay says what rolled. Read only: it never clicks or presses anything in the game.
 *
 * Scanning on request replaced watching twice a second (the owner, 2026-10-25: automatic reading lagged; occasional
 * reads took ~17 s). Between scans only the game window's position is followed, to keep the overlay on it.
 */

export type WatchStatus = 'idle' | 'waiting-window' | 'running' | 'stopped';

/** What the overlay window shows. */
export interface OverlayPayload {
  /** 'piece': a piece is on screen; 'unknown': the screen could not be read cleanly. */
  state: 'piece' | 'unknown';
  title: string;
  /** upgrade / stop: the advice; max: fully upgraded. */
  advice: 'upgrade' | 'stop' | 'max' | null;
  /** Chance of ending at A or better once fully upgraded. */
  chance: number | null;
  /** Piece grade now (F-SSS): the wearer's own grade when the piece is worn by someone, else the best of the characters whose builds use the set; null when none does. */
  grade: string | null;
  /** Who the grade is for, e.g. "for Adelheid · best SSS for Veronica" (run 3, 2026-11-22). */
  gradeNote?: string | null;
  /** Main line under the advice (the reason). */
  line: string;
  /** What the last upgrade changed, e.g. "Crit DMG +3.3% · chance 38% → 61%". */
  change: string | null;
  /** The piece is not in the app's data (judged as a new piece; nothing is updated). */
  unknownPiece: boolean;
  /** A scan is reading the screen (the content is the previous one). */
  reading?: boolean;
  /** One-line layout. */
  compact?: boolean;
}

/** What the next-roll lines window shows: one entry per sub-stat line (screen order), null = nothing beside that line. */
export interface LinesPayload {
  ranges: (string | null)[];
}

export interface WatchStore {
  status: WatchStatus;
  message: string;
  /** Update the app's copy of a piece after each upgrade (one undo step each). */
  autoUpdate: boolean;
  /** Pieces updated in the app by this run. */
  updated: number;
  /** What the last run saw, worded neutrally (round 2 R5); null before the first run ends. */
  summary: string | null;
  last: OverlayPayload | null;
  /** One-line overlay (round 2 R4). */
  compact: boolean;
  /** Hidden with Ctrl+Shift+U (keeps watching). */
  hidden: boolean;
  /** Ctrl+Shift+U could not be registered (another program uses it). */
  hotkeyFailed: boolean;
  /** Scan by itself whenever the Upgrade screen shows a new level or new values; the Scan button stays as the fallback (the owner, 2026-11-23). */
  autoScan: boolean;
  /** Next-roll ranges beside each sub-stat line of the Upgrade pop-up (the owner, 2026-12-05); on by default. */
  showRollRanges: boolean;
  setShowRollRanges(v: boolean): void;
  setAutoUpdate(v: boolean): void;
  setAutoScan(v: boolean): void;
  setCompact(v: boolean): void;
  toggleHidden(): void;
  /** Reads the game screen once and shows the piece (the overlay's Scan button). */
  scan(): Promise<void>;
  /** `auto`: started with the app (it was on last time): waits for the game without a time limit. */
  start(gd: GameData, opts?: { auto?: boolean }): Promise<void>;
  stop(reason?: string, preserveStartupPreference?: boolean): Promise<void>;
}

/** Was the overlay on when the app closed (it then starts again with the app)? */
export function overlayWasOn(): boolean {
  return readPref(ON_KEY) === 'on';
}

export interface WatchDeps {
  api: CznoApi['scan'] | null;
  sleep(ms: number): Promise<void>;
  /** Shows the overlay window (position in physical pixels, size in logical pixels), or hides it. */
  overlay: {
    show(at: OverlayRect & { hwnd: string; dx: number; dy: number }, payload: OverlayPayload): Promise<OverlayRect | null | void>;
    hide(): Promise<void>;
    /** The click-through window with the next-roll ranges; the rectangle is in physical pixels. Optional so tests without it keep working. */
    lines?: {
      show(rect: OverlayRect, payload: LinesPayload): Promise<void>;
      hide(): Promise<void>;
    };
    /** Turns the Ctrl+Shift+U hotkey on or off. */
    hotkey(on: boolean): Promise<void>;
    /** Listens for the hotkey, a failed hotkey, the player moving the overlay and its Scan button; returns the unsubscribe. */
    events(on: { hotkey(): void; hotkeyFailed(): void; moved(x: number, y: number, offset?: DragOffset): void; scan(): void }): Promise<() => void>;
  };
  /** The app's local log (data folder/logs); used by the developer roll log only. */
  log(entry: { kind: string; message: string; details?: string }, pngDataUrl: string | null): Promise<unknown>;
}

/**
 * Roll log (the owner, 2026-10-25): when local recording is on, every upgrade the overlay sees is written to the local log as
 * one JSON line (kind "dev-roll"): app version, window size, set, slot, rarity, level before/after and which sub-stat
 * rolled by how much, so real roll odds can later be compared with the game's tables. Opt-in in every build (the owner,
 * 2026-12-04): off unless localStorage "czno.rollRecord" = "on", set after a consent dialog. The old developer switch
 * "czno.dev.rollLog" is not carried over (an old "on" or the old Test default needs fresh consent) and is removed the
 * first time settings are read.
 */
const ROLL_RECORD = 'czno.rollRecord';
const LEGACY_ROLL_LOG = 'czno.dev.rollLog';
function dropLegacyRollLog(): void {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(LEGACY_ROLL_LOG) !== null) localStorage.removeItem(LEGACY_ROLL_LOG);
  } catch {
    /* nothing to clean */
  }
}
export function rollLogOn(): boolean {
  dropLegacyRollLog();
  if (!rollStudyAvailable()) return false; // owner only: unlocked by the owner's private file
  let v: string | null = null;
  try {
    v = typeof localStorage === 'undefined' ? null : localStorage.getItem(ROLL_RECORD);
  } catch {
    /* default off */
  }
  return v === 'on';
}
export function setRollLog(on: boolean): void {
  dropLegacyRollLog();
  if (on && !rollStudyAvailable()) return;
  try {
    if (on) localStorage.setItem(ROLL_RECORD, 'on');
    else localStorage.removeItem(ROLL_RECORD);
  } catch {
    /* this session only */
  }
}

const OVERLAY_W = 380;
const OVERLAY_H = 170;
const COMPACT_H = 42;
const MARGIN = 14;
const ON_KEY = 'czno.upgradeWatch.on';
/** Version-stamped: builds before 2026-12-05 saved whatever window was in front (a browser, a chat app), so that key is dropped and never read. */
const PROCESS_KEY = 'czno.upgradeWatch.gameProcess.v2';
const OLD_PROCESS_KEY = 'czno.upgradeWatch.process';
const OFFSET_KEY = 'czno.upgradeWatch.offset';
const COMPACT_KEY = 'czno.upgradeWatch.compact';

/**
 * Is this read trustworthy on its own (so one read is enough instead of two that agree)? Every sub-stat value comes from the game's roll
 * tables, the roll totals fit the level, and the main stat value is exactly the game's value for the level the read gives (the level is
 * derived from the main stat). Without the game's main-stat table the check cannot be exact, so it says no.
 */
export function readIsValid(gd: GameData, d: FragmentDraft): boolean {
  const v = validateFragment(gd, d);
  if (v.errors.length || !v.rolls || !v.rolls.consistent) return false;
  const want = mainStatValueAt(gd, d.mainStat.stat, d.rarity, d.level);
  if (!want || !want.exact) return false;
  return Math.abs(want.value - d.mainStat.value) <= (gd.statById[d.mainStat.stat].percent ? 0.05 : 0.5);
}

function readPref(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* kept for this session only */
  }
}
const OFFSET_ABSURD = 20000;
type OverlayRect = { x: number; y: number; width: number; height: number };
type Offset = { dx: number; dy: number };
type DragOffset = Offset & { clamped: boolean };
/** The saved dragged spot (relative to the game's top left); invalid or absurd values are deleted. */
function savedOffset(): Offset | null {
  const raw = readPref(OFFSET_KEY);
  if (raw === null) return null;
  try {
    const s = JSON.parse(raw);
    if (s && Number.isFinite(s.dx) && Number.isFinite(s.dy) && Math.abs(s.dx) <= OFFSET_ABSURD && Math.abs(s.dy) <= OFFSET_ABSURD) return { dx: s.dx, dy: s.dy };
  } catch {
    /* falls through to the delete */
  }
  writePref(OFFSET_KEY, null);
  return null;
}
/** Work in client-relative pixels. The native window additionally fits the physical DPI-scaled size. */
function clampInto(c: OverlayRect, x: number, y: number, w: number, h: number): OverlayRect {
  const width = Math.min(w, c.width);
  const height = Math.min(h, c.height);
  return { x: Math.min(Math.max(x, c.x), c.x + c.width - width), y: Math.min(Math.max(y, c.y), c.y + c.height - height), width, height };
}
/** Where the overlay goes: the player's dragged spot relative to the game's top left, else the top left corner; always clamped inside the game's client area. */
function overlayPlacement(win: ScanWindow, c: OverlayRect, compact: boolean) {
  const saved = savedOffset();
  const off = saved ?? { dx: MARGIN, dy: MARGIN };
  const at = clampInto(c, c.x + off.dx, c.y + off.dy, OVERLAY_W, compact ? COMPACT_H : OVERLAY_H);
  return { ...at, hwnd: win.hwnd, dx: Math.round(off.dx), dy: Math.round(off.dy), saved };
}
/** Forgets the dragged spot; a showing overlay goes back to the default spot at once. */
export function resetOverlayPosition(): void {
  writePref(OFFSET_KEY, null);
  logWatchLine('Overlay position reset to the default spot');
  void reshow().catch(() => undefined);
}

async function tauriInvoke<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> {
  const { invoke, isTauri } = await import('@tauri-apps/api/core');
  if (isTauri()) return invoke<T>(cmd, args);
}

const defaultDeps: WatchDeps = {
  get api() {
    return typeof window !== 'undefined' ? (window.czno?.scan ?? null) : null;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  overlay: {
    show: ({ hwnd, dx, dy }, payload) => tauriInvoke<OverlayRect | null>('overlay_show', {
      hwnd, dx, dy, width: OVERLAY_W, height: payload.compact ? COMPACT_H : OVERLAY_H, payload,
    }),
    hide: () => tauriInvoke('overlay_hide'),
    lines: {
      show: ({ x, y, width, height }, payload) => tauriInvoke('overlay_lines_show', { x, y, width, height, payload }),
      hide: () => tauriInvoke('overlay_lines_hide'),
    },
    hotkey: (on) => tauriInvoke('overlay_hotkey', { on }),
    events: async (on) => {
      const { isTauri } = await import('@tauri-apps/api/core');
      if (!isTauri()) return () => undefined;
      const { listen } = await import('@tauri-apps/api/event');
      const offs = await Promise.all([
        listen('overlay:hotkey', () => on.hotkey()),
        listen('overlay:hotkey-failed', () => on.hotkeyFailed()),
        listen<DragOffset & { x: number; y: number }>('overlay:moved', ({ payload }) => on.moved(payload.x, payload.y, payload)),
        listen('overlay:scan', () => on.scan()),
      ]);
      return () => offs.forEach((off) => off());
    },
  },
  log: (entry, png) => (typeof window !== 'undefined' && window.czno ? window.czno.app.log(entry, png) : Promise.resolve()),
};
let deps: WatchDeps = defaultDeps;
export function setWatchDeps(d: Partial<WatchDeps>): void {
  deps = Object.defineProperties(Object.create(defaultDeps) as WatchDeps, Object.getOwnPropertyDescriptors(d));
}

/** How often it is checked whether the game is the window in front (the overlays hide while it is not). */
const FRONT_MS = 250;
/** How often the game window's position is checked between scans (no screen reading). */
const FOLLOW_MS = 500;
/** Between the two reads of one scan that must agree (a click during the game's animation reads a half-drawn screen). */
const CONFIRM_MS = 150;
const SCAN_TRIES = 5;
const AUTO_KEY = 'czno.upgradeWatch.autoUpdate';
let icons: ReturnType<typeof loadPieceIcons> | null = null;
/** The piece picture descriptors (second signal for the set), built on first use. */
const pieceIcons = () => (icons ??= loadPieceIcons(pieceIconJson as PieceIconFile));

const AUTO_SCAN_KEY = 'czno.upgradeWatch.autoScan';
/** The Upgrade screen is looked at (a light read) every this many follow ticks (FOLLOW_MS each): about once a second. */
const AUTO_EVERY = 2;
/** Hash polling and the slow quick read that notices screens outside the hashed area. */
const HASH_MS = 225;
const SLOW_QUICK_MS = 3000;
/** The five value crops of the Upgrade screen at 2560x1440. */
const HASH_REF = { refWidth: 2560, refHeight: 1440, rect: { left: 1925, top: 386, width: 175, height: 377 } };
/** Quick reads in a row that are not the Upgrade screen before one diagnostic line is logged (once per session). */
const NOT_RECOGNISED_AFTER = 15;

function loadAutoScan(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(AUTO_SCAN_KEY) !== 'off';
  } catch {
    return true;
  }
}

const ROLL_RANGES_KEY = 'czno.upgradeWatch.rollRanges';
/** On unless the player turned it off (an older saved setting has no entry, so it gets the new default). */
function loadRollRanges(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(ROLL_RANGES_KEY) !== 'off';
  } catch {
    return true;
  }
}

function loadAuto(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

let generation = 0;
// Keep native show/hide and hotkey registration ordered, including rapid toggles and stop/start.
let overlayTail: Promise<void> = Promise.resolve();
let stopping: Promise<void> = Promise.resolve();
function overlayTask(work: () => Promise<void>): Promise<void> {
  const next = overlayTail.then(work);
  overlayTail = next.catch(() => undefined);
  return next;
}
/** The running watch's game window and a way to redraw the overlay (hotkey, compact, drag). */
let currentWin: () => ScanWindow | null = () => null;
const logWatchLine = (message: string, details?: string) => void deps.log({ kind: 'upgrade-watch', message, details }, null).catch(() => undefined);
let reshow: () => Promise<void> = async () => undefined;
/** Shows or hides the next-roll lines window to match the setting and the last read. */
let reshowLines: () => Promise<void> = async () => undefined;
let endedVisible = () => false;
/** The running watch's scan; a no-op while it is not running. */
let scanNow: () => Promise<void> = async () => undefined;
/** The overlay's Scan button (the native event): logs the press, then scans. */
let scanPressed: () => Promise<void> = async () => undefined;
/** Summary of the running watch, for the log when it ends. */
let runStats: () => string = () => '';
let runSummary: () => { text: string; details: string } = () => ({ text: '', details: '' });

const pct = (x: number | null) => (x === null ? '?' : `${Math.round(x * 100)}%`);

/**
 * The overlay content for an assessed piece (round 2, R2): the piece grade now, the likely grade at +5 and the
 * chance of A or better; Upgrade / Stop from that chance. No character (the owner: it adds nothing here).
 */
export function overlayFor(gd: GameData, draft: FragmentDraft, a: PieceAssessment, maxed: boolean, change: string | null, unknownPiece: boolean, wearer: { id: string; label: string } | null = null): OverlayPayload {
  const slot = gd.slotById[draft.slot];
  const title = `${gd.setById[draft.setId]?.name ?? draft.setId} · ${slot?.numeral ?? ''} ${slot?.name ?? draft.slot} · +${draft.level}`;
  const nameOf = (id: string | null) => (id ? gd.characterById[id]?.name ?? id : null);
  const best = a.grade && a.gradeBy ? `best ${a.grade.label} for ${nameOf(a.gradeBy)}` : null;
  // Run 3 (the owner, 2026-11-22): "SSS+" was the best of every character who uses the set, which says nothing about the one wearing the piece. The wearer's
  // own grade comes first when someone wears it; otherwise the grade says whose it is.
  const gradeNote = wearer ? `for ${nameOf(wearer.id)}${best && a.gradeBy !== wearer.id ? ` · ${best}` : ''}` : best;
  const base = { state: 'piece' as const, title, change, unknownPiece, grade: wearer?.label ?? a.grade?.label ?? null, gradeNote };
  if (!a.grade) return { ...base, advice: maxed ? 'max' : 'stop', chance: null, line: `No character's builds use ${gd.setById[draft.setId]?.name ?? 'this set'}.` };
  const who = a.gradeBy ? `${nameOf(a.gradeBy)}: ` : '';
  if (maxed || !a.likely) return { ...base, advice: 'max', chance: null, line: `Fully upgraded: ${wearer ? `${who}` : ''}grade ${a.grade.label}.` };
  const advice = a.likely.chanceA >= UPGRADE_MIN_CHANCE_A ? 'upgrade' : 'stop';
  return { ...base, advice, chance: a.likely.chanceA, line: `${wearer ? who : ''}Now ${a.grade.label} · likely ${a.likely.label} at +5 · ${pct(a.likely.chanceA)} chance of A or better.` };
}

export const useUpgradeWatch = create<WatchStore>((set, get) => {
  const assess = (gd: GameData, draft: FragmentDraft, pieceId: string | null): PieceAssessment => {
    const account = useApp.getState().account;
    if (pieceId) return assessInventory(gd, account).get(pieceId)!;
    const temp = { ...draft, id: '__on_screen__', locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'manual', at: '' }, createdAt: '', updatedAt: '' } as Fragment;
    return assessInventory(gd, { ...account, inventory: [...account.inventory, temp] }).get(temp.id)!;
  };

  const run = async (gd: GameData, gen: number, auto: boolean) => {
    const api = deps.api!;
    // Started with the app: wait, without a time limit, until the game seen last time is in front.
    // A saved launcher process (an older build saved whatever was in front) never blocks the start.
    writePref(OLD_PROCESS_KEY, null);
    const wantedSaved = readPref(PROCESS_KEY);
    const wanted = isLauncherProcess(wantedSaved) ? null : wantedSaved;
    if (wantedSaved && !wanted) writePref(PROCESS_KEY, null);
    // Only the game window is taken: another program in front (or the launcher) is waited out. An unreadable game window (minimized, tiny) counts as not there yet; only a hand start reports it.
    const picked = await pickOnlyGame(api, { verifiedProcess: wanted, titleOk: true, limitMs: auto ? null : 60000, retryUnreadable: auto, sleep: deps.sleep, stop: () => gen !== generation });
    if (gen !== generation) return;
    if (!picked.ok) throw new Error(picked.error);
    if (!picked.result) throw new Error(`${GAME_TITLE} wasn't in front. Press Start, then switch to the game within a minute.`);
    let win = picked.result;
    // The game's process is remembered only once a recognised Upgrade / max / panel screen proved this is the game.
    let verifiedProcess: string | null = null;
    const verifyProcess = () => {
      if (verifiedProcess || !win.process || isLauncherProcess(win.process)) return;
      verifiedProcess = win.process;
      writePref(PROCESS_KEY, win.process);
    };
    // For the log: what the run saw and how fast it read.
    const stats = { scans: 0, reads: 0, totalMs: 0, slowestMs: 0, upgrades: 0, slow: [] as string[], hashes: 0, hashMs: 0, hashSlowest: 0, verdicts: 0, verdictMs: 0, verdictSlowest: 0 };
    const size = () => `${win.client?.width ?? '?'}x${win.client?.height ?? '?'}`;
    const read = async (req: ReturnType<typeof upgradeReadRequest>) => {
      const res = await api.read({ ...req, hwnd: win.hwnd });
      if (!res.ok) throw new Error(`Could not read the screen: ${res.error}`);
      const r = res.result;
      stats.reads++;
      stats.totalMs += r.ms ?? 0;
      stats.slowestMs = Math.max(stats.slowestMs, r.ms ?? 0);
      // Diagnostics for the occasional very slow read: where the time went.
      if ((r.ms ?? 0) > 1500 && stats.slow.length < 10)
        stats.slow.push(`${r.ms} ms: capture ${r.captureMs ?? '?'}, cutting out ${r.cropMs ?? '?'}, text ${r.ocrMs ?? '?'} ms in ${req.regions.length} regions${r.slowest ? ` (slowest ${r.slowest.key} ${r.slowest.ms} ms)` : ''}`);
      return r;
    };
    // Per piece upgraded this run: levels, grades, and where the advice first turned Stop.
    const pieces = new Map<string, { title: string; from: number; to: number; gradeFrom: number | null; gradeTo: number | null; labelFrom: string; labelTo: string; stopFrom: number | null }>();
    runSummary = () => {
      const list = [...pieces.values()];
      if (!list.length) return { text: 'No upgrades seen.', details: '' };
      const a = list.filter((x) => (x.gradeTo ?? 0) >= GRADE_A).length;
      const low = list.filter((x) => x.gradeTo !== null && x.gradeTo < GRADE_B);
      const lowText = low.length === 1 && low[0].stopFrom !== null ? `1 stayed below B (advice was Stop from +${low[0].stopFrom})` : low.length ? `${low.length} stayed below B` : '';
      const text = [`${list.length} piece${list.length === 1 ? '' : 's'} upgraded`, `${a} reached A or better`, lowText].filter(Boolean).join(' · ') + '.';
      const details = list.map((x) => `${x.title}: +${x.from} → +${x.to}, ${x.labelFrom} → ${x.labelTo}${x.stopFrom !== null ? `, advice Stop from +${x.stopFrom}` : ''}`).join('\n');
      return { text, details };
    };
    runStats = () =>
      [
        `${stats.scans} scan${stats.scans === 1 ? '' : 's'}, ${stats.reads} reads, ${stats.reads ? Math.round(stats.totalMs / stats.reads) : 0} ms on average, slowest ${stats.slowestMs} ms; ${stats.upgrades} upgrade${stats.upgrades === 1 ? '' : 's'} seen; window ${size()}; app ${APP_VERSION}.`,
        stats.hashes ? `Region hash: ${stats.hashes} polls, ${Math.round(stats.hashMs / stats.hashes)} ms on average, slowest ${stats.hashSlowest} ms; ${stats.verdicts} change${stats.verdicts === 1 ? '' : 's'} settled, hash change to verdict ${stats.verdicts ? Math.round(stats.verdictMs / stats.verdicts) : 0} ms on average, slowest ${stats.verdictSlowest} ms.` : 'Region hash: not used.',
        ...stats.slow.map((x) => `Slow read: ${x}`),
      ].join('\n');
    await deps.log({ kind: 'upgrade-watch', message: 'Keep upgrading? started', details: `Window ${size()}, app ${APP_VERSION}.` }, null).catch(() => undefined);
    if (gen !== generation) return;
    // Reading only, so a window that is not 16:9 is not refused, but the reads are unreliable there (the owner, 2026-11-20).
    const shapeNote = windowShapeProblem(win.client);
    set({ status: 'running', message: `${get().autoScan ? 'On. Open a piece\'s Upgrade screen in the game: every upgrade is scanned by itself. For a character\'s Memory Fragments list, or if a scan fails, press Scan on the overlay.' : 'On. In the game, open a piece (the Upgrade screen, or a character\'s Memory Fragments list) and press Scan on the overlay.'}${shapeNote ? ` Note: ${shapeNote.replace(' Nothing was clicked.', '')} Readings may be wrong in this window.` : ''}` });

    let shown: { draft: FragmentDraft; key: string; pieceId: string | null; grade: string | null; gradePercent: number | null; stop: boolean } | null = null;
    let visible = false;
    let shownWindow = '';
    let busy = false;
    let active = true;
    const running = () => active && gen === generation;
    let firstShowLogged = false;
    // Next-roll ranges beside the sub-stat lines (a second, click-through window). `linesStale`: the numbers on screen changed since they were read.
    let linesRanges: (string | null)[] | null = null;
    let linesStale = false;
    /** The game is not the window in front (the overlays hide; separate from Ctrl+Shift+U and from minimising). */
    let notFront = false;
    /** The quick key (level and values) the ranges were read for: staleness clears only when the screen shows that key again. */
    let linesKey: string | null = null;
    /** Hash seen by the guard poll that hides ranges when autoScan is off (it never starts a scan). */
    let guardHash: string | null = null;
    let linesVisible = false;
    let linesWindow = '';
    const wantLines = () => {
      const c = win.client;
      return running() && !get().hidden && !win.minimized && !notFront && !!c && c.width > 0 && c.height > 0 && get().showRollRanges && !linesStale && !!linesRanges?.some((r) => r !== null);
    };
    const linesNow = async () => {
      if (!deps.overlay.lines) return;
      if (!wantLines()) {
        if (linesVisible) await deps.overlay.lines.hide();
        linesVisible = false;
        return;
      }
      const c = win.client!;
      await deps.overlay.lines.show(linesRect(c), { ranges: linesRanges! });
      linesVisible = true;
      guardHash = null;
      linesWindow = JSON.stringify(c);
    };
    const syncLines = () => overlayTask(async () => {
      try {
        await linesNow();
      } catch {
        linesVisible = true; // unknown: the window may be up, so the next unwanted sync hides it (a failed window never stops the watch)
      }
    });
    reshowLines = syncLines;
    const hide = () => overlayTask(async () => {
      if (!running()) return;
      if (visible) await deps.overlay.hide();
      visible = false;
      await linesNow().catch(() => undefined); // the minimised or hidden game: the lines go too
    });
    const show = async (p: OverlayPayload) => {
      if (!running()) return;
      set({ last: p });
      await overlayTask(async () => {
        const c = win.client;
        if (!running() || get().hidden || notFront || win.minimized || !c || c.width <= 0 || c.height <= 0) return;
        const compact = get().compact;
        const { saved, ...pl } = overlayPlacement(win, c, compact);
        const actual = await deps.overlay.show(pl, { ...get().last!, compact });
        visible = actual !== null;
        shownWindow = JSON.stringify(c);
        if (!visible || firstShowLogged || gen !== generation) return;
        firstShowLogged = true;
        const { x, y, width, height } = actual ?? pl;
        const clamped = x !== c.x + pl.dx || y !== c.y + pl.dy;
        logWatchLine(`Overlay at ${x},${y} (${width}x${height}); game client at ${c.x},${c.y} ${c.width}x${c.height}; saved offset ${saved ? `${saved.dx},${saved.dy} (${clamped ? 'clamped: outside the game' : 'used'})` : `none (default spot${clamped ? ', clamped' : ''})`}`);
      });
    };
    currentWin = () => gen === generation ? win : null;
    endedVisible = () => visible && !get().hidden && !win.minimized;
    reshow = async () => {
      const p = get().last;
      if (!p) return;
      if (get().hidden) await hide();
      else await show(p);
      await syncLines();
    };
    const logWatch = logWatchLine;
    scanPressed = async () => {
      if (busy) {
        logWatch('Scan ignored: a scan is running');
        return;
      }
      logWatch('Scan pressed');
      await scanNow();
    };
    const note = (line: string): OverlayPayload => ({ state: 'unknown', title: shown ? (get().last?.title ?? '') : 'Keep upgrading?', advice: null, chance: null, grade: null, line, change: null, unknownPiece: false });

    /** Run 3 (2026-11-22, the owner: it misreads what is clearly on screen): what the last unreadable look found, so the error log can say which text failed. */
    let lastBad: { screen: string; problems: string[]; texts: Record<string, string> } | null = null;
    /** One read of whichever screen shows a piece: the Upgrade screen first, then the fragment list's side panel. */
    const look = async () => {
      const r = await read(upgradeReadRequest());
      const sc = upgradeScreen(r);
      const quickKey = sc ? upgradeQuickKey(r) : null;
      if (sc) {
        const p = parseFragmentScreen(gd, { ...fragmentReadFromReply(UPGRADE_LAYOUT, r), scrollingTitle: true }, pieceIcons());
        if (!p.ok) lastBad = { screen: String(sc), problems: p.problems, texts: r.texts };
        return { screen: sc as 'upgrade' | 'max' | 'panel', draft: p.ok ? p.draft : null, quickKey };
      }
      const pr = await read(slotPanelRequest());
      if (detailsView(pr) === 'slot-panel') {
        const p = readListPanelAnySlot(gd, pr);
        if (!p.ok) lastBad = { screen: 'panel', problems: p.problems, texts: pr.texts };
        return { screen: 'panel' as const, draft: p.ok ? p.draft : null, quickKey: null };
      }
      return { screen: null, draft: null, quickKey: null };
    };

    /** `settledQuickKey`: set by the automatic path when a settled hash and the quick read with this key started the scan (that quick read counts as the first of two agreeing reads). */
    const scanWith = async (settledQuickKey: string | null) => {
      if (busy || !running() || win.minimized) return;
      busy = true;
      try {
        stats.scans++;
        await show({ ...(get().last ?? note('Reading…')), reading: true });
        // Two reads that agree; a few tries in case the game was still animating.
        let prev: string | null = null;
        let found: { screen: 'upgrade' | 'max' | 'panel'; draft: FragmentDraft; key: string; quickKey: string | null } | null = null;
        let sawScreen = false;
        for (let t = 0; t < SCAN_TRIES && !found && running(); t++) {
          if (t) await deps.sleep(CONFIRM_MS);
          if (!running() || win.minimized) return;
          const r = await look();
          sawScreen ||= !!r.screen;
          const key = r.screen && r.draft ? `${r.screen}|${displayKey(gd, r.draft)}` : null;
          // Two reads must agree. The quick read that a settled hash triggered counts as the first: one valid full read whose level and values
          // equal that quick read is then enough. Manual Scan presses and the slow fallback always need two agreeing full reads.
          if (key && (key === prev || (settledQuickKey !== null && r.quickKey === settledQuickKey && r.draft && readIsValid(gd, r.draft)))) found = { screen: r.screen!, draft: r.draft!, key, quickKey: r.quickKey };
          prev = key;
        }
        if (!running() || win.minimized) return;
        if (!found && sawScreen && lastBad) {
          const bad = lastBad;
          lastBad = null;
          await deps.log({ kind: 'upgrade-watch', message: `Scan could not read the piece on the ${bad.screen} screen`, details: [`Window ${size()}, app ${APP_VERSION}.`, ...bad.problems.map((x) => `Problem: ${x}`), `Texts: ${JSON.stringify(bad.texts).slice(0, 1800)}`].join('\n') }, null).catch(() => undefined);
        }
        if (!found) {
          linesRanges = null;
          await syncLines();
          await show(note(sawScreen ? 'Could not read the piece cleanly. Press Scan again.' : 'No piece on screen. Open the Upgrade screen or select a fragment, then press Scan.'));
          return;
        }
        const { screen, draft, key, quickKey } = found;
        verifyProcess();
        if (shown && key === shown.key) {
          await show({ ...get().last!, reading: false }); // nothing changed since the last scan
          linesRanges = nextRollRanges(gd, draft, screen);
          linesKey = quickKey;
          linesStale = false;
          await syncLines();
          return;
        }
        // A new piece, or the same piece after one or more upgrades.
        const inventory = useApp.getState().account.inventory;
        const match = matchUpgradePiece(gd, inventory, draft, shown?.pieceId ?? null);
        let pieceId = match.piece?.id ?? null;
        // Only the Upgrade screen records upgrades; the fragment list just advises.
        if (match.piece && match.upgrades > 0 && get().autoUpdate && screen !== 'panel') {
          useApp.getState().updateFragments([match.piece.id], upgradePatch(draft), 'Upgrade in the game');
          set({ updated: get().updated + 1 });
        }
        if (match.piece && match.upgrades > 0 && (!get().autoUpdate || screen === 'panel')) pieceId = null; // judge what is on screen, not the old copy
        const a = assess(gd, draft, pieceId);
        let change: string | null = null;
        const upgraded = screen !== 'panel' && shown && shown.draft.setId === draft.setId && shown.draft.slot === draft.slot && shown.draft.mainStat.stat === draft.mainStat.stat && draft.level > shown.draft.level;
        if (upgraded) {
          const rolls = upgradeChanges(gd, shown!.draft, draft);
          stats.upgrades += draft.level - shown!.draft.level;
          const pk = `${draft.setId}|${draft.slot}|${draft.mainStat.stat}|${match.piece?.id ?? ''}`;
          const rec = pieces.get(pk) ?? { title: overlayFor(gd, shown!.draft, a, false, null, false).title.replace(/ · \+\d+$/, ''), from: shown!.draft.level, to: shown!.draft.level, gradeFrom: shown!.gradePercent, gradeTo: shown!.gradePercent, labelFrom: shown!.grade ?? '-', labelTo: shown!.grade ?? '-', stopFrom: shown!.stop ? shown!.draft.level : null };
          rec.to = draft.level;
          rec.gradeTo = a.grade?.percent ?? null;
          rec.labelTo = a.grade?.label ?? '-';
          pieces.set(pk, rec);
          if (rollShareOn()) {
            const row = rollStudyRow(gd, shown!.draft, draft, { matchedPiece: !!shown!.pieceId && !!match.piece && match.piece.id === shown!.pieceId && (match.upgrades === 1 || match.upgrades === 0), screen, now: new Date() });
            if (row) queueRollRow(row);
          }
          if (rollLogOn()) {
            const line = { at: new Date().toISOString(), app: APP_VERSION, window: size(), set: draft.setId, slot: draft.slot, rarity: draft.rarity, main: draft.mainStat.stat, from: shown!.draft.level, to: draft.level, rolls, before: shown!.draft.substats, after: draft.substats };
            await deps.log({ kind: 'dev-roll', message: 'Upgrade observed', details: JSON.stringify(line) }, null).catch(() => undefined);
          }
          const parts = rolls.map((c) => `${c.added ? 'new ' : ''}${gd.statById[c.stat]?.label ?? c.stat} +${fmtStat(gd, c.stat, c.delta)}`);
          const jump = draft.level - shown!.draft.level;
          change = `${jump > 1 ? `+${shown!.draft.level} → +${draft.level}: ` : ''}${parts.join(', ') || 'Rolled'}${shown!.grade && a.grade && shown!.grade !== a.grade.label ? ` · ${shown!.grade} → ${a.grade.label}` : ''}`;
        }
        const wearerId = match.piece?.equippedBy ?? null;
        const wearerGrade = wearerId ? rateForCharacter(gd, useApp.getState().account, draft, wearerId) : null;
        const payload = overlayFor(gd, draft, a, screen === 'max', change, !match.piece, wearerId && wearerGrade ? { id: wearerId, label: wearerGrade.label } : null);
        await show(payload);
        linesRanges = nextRollRanges(gd, draft, screen);
        linesKey = quickKey;
        linesStale = false;
        await syncLines();
        // The level where the advice first turned Stop, for the summary.
        const stopNow = payload.advice === 'stop';
        for (const r of pieces.values()) if (stopNow && r.stopFrom === null && r.to === draft.level && r.title === payload.title.replace(/ · \+\d+$/, '')) r.stopFrom = draft.level;
        shown = { draft, key, pieceId: match.piece?.id ?? null, grade: a.grade?.label ?? null, gradePercent: a.grade?.percent ?? null, stop: stopNow };
      } finally {
        busy = false;
      }
    };

    scanNow = () => scanWith(null);
    await show(note(get().autoScan ? 'Open the Upgrade screen: it scans by itself. Press Scan if it does not.' : 'Open a piece in the game, then press Scan.'));
    /**
     * Automatic scan per upgrade (the owner, 2026-11-23: the assessment should come by itself after each upgrade, the Scan button being the fallback).
     * About once a second a light read of the Upgrade screen (the "+N" badge and the values) is taken. A new screen or new values that two reads
     * in a row agree on (the game animates after a click) start a scan. A key already handled is never scanned again, so a screen that cannot
     * be read does not loop: the overlay says "Press Scan again" and the Scan button is the way out.
     */
    let autoKey: string | null = null;
    let autoPrev: string | null = null;
    let ticks = 0;
    /** A quick read; counts reads that are not the Upgrade screen and logs one diagnostic per session (W4). */
    let missStreak = 0;
    let missLogged = false;
    const quick = async () => {
      const q = await read(upgradeQuickRequest());
      if (!running()) return q;
      if (upgradeScreen(q)) {
        missStreak = 0;
        verifyProcess();
      }
      else if (!win.minimized && ++missStreak >= NOT_RECOGNISED_AFTER && !missLogged) {
        missLogged = true;
        // The capture copies the screen, so a window covering the game would be read instead; the scan API has no foreground check, so no raw text is logged.
        const looks = (k: string, want: string) => {
          const t = (q.texts[k] ?? '').toLowerCase().replace(/[^a-z]/g, '');
          const w = want.toLowerCase().replace(/[^a-z]/g, '');
          return `${k}: looks like ${JSON.stringify(want)}: ${t.length >= 3 && editDistance(t, w) <= Math.max(2, Math.floor(w.length / 4)) ? 'yes' : 'no'}, ${t.length} letters`;
        };
        logWatch('Upgrade screen not recognised', [`Window ${size()}, app ${APP_VERSION}.`, `${missStreak} quick reads in a row.`, `Probe colours: ${JSON.stringify(q.colors)}`, looks('phase', 'Upgrade Phase'), `level: ${(q.texts.level ?? '').trim().length} characters`, looks('button', 'Upgrade')].join('\n'));
      }
      return q;
    };
    const autoCheck = async () => {
      const q = await quick();
      if (!running()) return;
      if (!upgradeScreen(q)) {
        autoKey = null;
        autoPrev = null;
        linesRanges = null;
        await syncLines();
        return;
      }
      const k = upgradeQuickKey(q);
      if (k === autoKey) {
        if (linesStale && k === linesKey) {
          linesStale = false;
          await syncLines();
        }
        return;
      }
      if (k !== autoPrev) {
        autoPrev = k;
        linesStale = true; // new numbers on screen: the old ranges no longer fit
        await syncLines();
        return;
      }
      autoKey = k;
      autoPrev = null;
      await scanWith(null);
    };
    /**
     * With the native region hash (W2): the five value crops are hashed about every 225 ms. When the hash changes and then stays the same for one more
     * poll (the game's animation settled), one quick read decides, and a new Upgrade screen state is scanned at once (no second agreeing quick read).
     */
    let hashLast: string | null = null;
    let hashSettling = false;
    let hashChangedAt = 0;
    const hashCheck = async () => {
      const res = await api.hashRegion!({ hwnd: win.hwnd, ...HASH_REF });
      if (!running() || !res.ok) return; // the slow quick read still looks
      const ms = res.result.ms ?? 0;
      stats.hashes++;
      stats.hashMs += ms;
      stats.hashSlowest = Math.max(stats.hashSlowest, ms);
      if (res.result.hash !== hashLast) {
        hashLast = res.result.hash;
        hashSettling = true;
        hashChangedAt = Date.now();
        linesStale = true; // the numbers are changing: hide the old ranges until the next confirmed read
        await syncLines();
        return;
      }
      if (!hashSettling) return;
      hashSettling = false;
      const q = await quick();
      if (!running()) return;
      if (upgradeScreen(q)) {
        const k = upgradeQuickKey(q);
        if (k !== autoKey) {
          autoKey = k;
          autoPrev = null;
          await scanWith(k);
        } else if (linesStale && k === linesKey) {
          linesStale = false; // the same numbers again: the ranges read earlier still fit
          await syncLines();
        }
      } else {
        autoKey = null;
        autoPrev = null;
        linesRanges = null;
        await syncLines();
      }
      const took = Date.now() - hashChangedAt;
      stats.verdicts++;
      stats.verdictMs += took;
      stats.verdictSlowest = Math.max(stats.verdictSlowest, took);
    };
    const useHash = typeof api.hashRegion === 'function';
    let slowAt = Date.now();
    // Follow the client independently so a slow OCR read cannot hold the overlay at the old position.
    /** Is this foreground window the one being watched (same window, or another window of the same program such as a game pop-up)? */
    const sameGame = (f: ScanWindow) => f.exists && (f.hwnd === win.hwnd || (win.pid !== undefined && f.pid === win.pid));
    /** Switches to the window in front when it is the game (process verified earlier, or the game's exact title) and the watched window is gone, minimised or a launcher. Never a launcher. */
    const rehook = async (f: ScanWindow): Promise<boolean> => {
      const game = f.exists && !f.minimized && !!f.client && f.client.width > 0 && f.client.height > 0 && isGameWindow(f, verifiedProcess);
      if (!game || sameGame(f)) return false;
      const cur = await api.window(win.hwnd);
      if (!running()) return false;
      const bad = !cur.ok || !cur.result.exists || !!cur.result.minimized || !isGameWindow(cur.result, verifiedProcess);
      if (!bad) return false;
      win = f;
      shownWindow = '';
      // The old ranges belong to the old window's screen: never show them on the new one.
      linesStale = true;
      linesRanges = null;
      linesKey = null;
      shown = null;
      autoKey = null; // the new window is read afresh by the next settled hash
      autoPrev = null;
      hashLast = null;
      logWatchLine(`Watching the game window again: ${size()}`);
      return true;
    };
    const setFront = async (front: boolean) => {
      notFront = !front;
      logWatchLine(front ? 'Overlay shown: game in front' : 'Overlay hidden: game not in front');
      if (!front) {
        await hide(); // also takes the lines window down (wantLines is false now)
        return;
      }
      // Back in front: hook into the game window again, from the saved offset into the current client.
      const w = await api.window(win.hwnd);
      if (!running()) return;
      if (w.ok && w.result.exists) win = w.result;
      shownWindow = '';
      if (!get().hidden && get().last) await show(get().last!);
      await syncLines();
    };
    const frontLoop = async () => {
      if (!api.foreground) await new Promise(() => undefined); // not supported: never ends the race
      while (running()) {
        const r = await api.foreground!().catch(() => null);
        if (!running()) return;
        if (r?.ok) {
          let front = sameGame(r.result);
          if (!front && (await rehook(r.result))) front = true;
          if (front === notFront) await setFront(front);
        }
        await deps.sleep(FRONT_MS);
      }
    };
    const followWindow = async () => {
      while (running()) {
        const w = await api.window(win.hwnd);
        if (!running()) return;
        if (!w.ok || !w.result.exists) {
          const fg = api.foreground ? await api.foreground().catch(() => null) : null;
          if (running() && fg?.ok && (await rehook(fg.result))) continue;
          throw new Error('The game window was closed.');
        }
        win = w.result;
        if (win.minimized || !win.client || win.client.width <= 0 || win.client.height <= 0) await hide();
        else if ((!visible || JSON.stringify(win.client) !== shownWindow) && get().last && !get().hidden && !notFront) await show(get().last!);
        if (!win.minimized && win.client && (linesVisible ? JSON.stringify(win.client) !== linesWindow : wantLines())) await syncLines();
        await deps.sleep(FOLLOW_MS);
      }
    };
    /** With Scan by itself off: only watches the numbers' hash while ranges are up, to hide them when anything changes. Never scans. */
    const guardCheck = async () => {
      const res = await api.hashRegion!({ hwnd: win.hwnd, ...HASH_REF });
      if (!running() || !res.ok) return;
      const changed = guardHash !== null && res.result.hash !== guardHash;
      guardHash = res.result.hash;
      if (changed) {
        linesStale = true;
        await syncLines();
      }
    };
    const watchUpgrades = async () => {
      while (running()) {
        const guard = !get().autoScan && useHash && linesVisible;
        if ((get().autoScan || guard) && !busy && !win.minimized) {
          try {
            if (!get().autoScan) {
              await guardCheck();
            } else if (!useHash) {
              if (++ticks % AUTO_EVERY === 0) await autoCheck();
            } else {
              await hashCheck();
              if (running() && !busy && Date.now() - slowAt >= SLOW_QUICK_MS) {
                slowAt = Date.now();
                await autoCheck();
              }
            }
          } catch (err) {
            // A failed look is not fatal. A minimized game pauses quietly.
            if (running() && /window/i.test(String(err))) {
              const w = await api.window(win.hwnd).catch(() => null);
              if (running() && w?.ok && w.result.exists) win = w.result;
              if (running() && !win.minimized) throw err;
            }
          }
        }
        await deps.sleep(useHash ? HASH_MS : FOLLOW_MS);
      }
    };
    try {
      await Promise.race([followWindow(), watchUpgrades(), frontLoop()]);
    } finally {
      active = false;
    }
  };

  return {
    status: 'idle',
    message: '',
    autoUpdate: loadAuto(),
    autoScan: loadAutoScan(),
    compact: readPref(COMPACT_KEY) === 'on',
    showRollRanges: loadRollRanges(),
    hidden: false,
    hotkeyFailed: false,
    updated: 0,
    summary: null,
    last: null,

    setCompact(v) {
      writePref(COMPACT_KEY, v ? 'on' : null);
      set({ compact: v });
      void reshow().catch(() => undefined);
    },

    scan() {
      return scanNow();
    },

    toggleHidden() {
      const hidden = !get().hidden;
      set({ hidden });
      logWatchLine(hidden ? 'Overlay hidden (Ctrl+Shift+U)' : 'Overlay shown (Ctrl+Shift+U)');
      void reshow().catch(() => undefined); // Use the last payload without waiting for OCR.
    },

    setShowRollRanges(v) {
      writePref(ROLL_RANGES_KEY, v ? 'on' : 'off');
      set({ showRollRanges: v });
      void reshowLines().catch(() => undefined);
    },

    setAutoScan(v) {
      try {
        localStorage.setItem(AUTO_SCAN_KEY, v ? 'on' : 'off');
      } catch {
        /* kept for this session only */
      }
      set({ autoScan: v });
      void reshowLines().catch(() => undefined);
    },

    setAutoUpdate(v) {
      try {
        localStorage.setItem(AUTO_KEY, v ? 'on' : 'off');
      } catch {
        /* kept for this session only */
      }
      set({ autoUpdate: v });
    },

    async start(gd, opts = {}) {
      if (!deps.api) {
        set({ status: 'stopped', message: 'Reading the game needs the desktop app.' });
        return;
      }
      const gen = ++generation;
      endedVisible = () => false;
      runStats = () => '';
      runSummary = () => ({ text: '', details: '' });
      writePref(ON_KEY, 'on');
      set({
        status: 'waiting-window',
        message: opts.auto ? 'Keep upgrading? was on last time: waiting for you to switch to the game…' : 'Switch to the game now (Alt+Tab or its taskbar button) within a minute…',
        updated: 0,
        last: null,
        hidden: false,
        hotkeyFailed: false,
      });
      const off = await deps.overlay
        .events({
          hotkey: () => { if (gen === generation) get().toggleHidden(); },
          hotkeyFailed: () => { if (gen === generation) set({ hotkeyFailed: true }); },
          moved: (x, y, offset) => {
            if (gen !== generation || get().hidden) return;
            if (offset) {
              writePref(OFFSET_KEY, JSON.stringify({ dx: offset.dx, dy: offset.dy }));
              if (offset.clamped) logWatchLine(`Overlay moved back inside the game to ${x},${y}`);
              return;
            }
            const w = currentWin();
            if (!w?.client) return;
            // Dropped outside the game: the saved spot is the nearest inside one, and the overlay snaps back to it.
            const at = clampInto(w.client, x, y, OVERLAY_W, get().compact ? COMPACT_H : OVERLAY_H);
            writePref(OFFSET_KEY, JSON.stringify({ dx: at.x - w.client.x, dy: at.y - w.client.y }));
            if (at.x !== x || at.y !== y) {
              logWatchLine(`Overlay dropped outside the game (${x},${y}); moved back to ${at.x},${at.y}`);
              void reshow().catch(() => undefined);
            }
          },
          scan: () => { if (gen === generation) void scanPressed(); },
        })
        .catch(() => () => undefined);
      await overlayTask(async () => {
        if (gen === generation) await deps.overlay.hotkey(true).catch(() => set({ hotkeyFailed: true }));
      });
      let message = '';
      try {
        if (gen === generation) await run(gd, gen, !!opts.auto);
      } catch (err) {
        message = err instanceof Error ? err.message : String(err);
      }
      off();
      if (gen !== generation) return;
      await get().stop(message || 'Stopped.', true);
    },

    stop(reason = 'Stopped.', preserveStartupPreference = false) {
      if (get().status !== 'running' && get().status !== 'waiting-window') return stopping;
      const end = get().hidden ? 'hidden (Ctrl+Shift+U)' : endedVisible() ? 'shown' : 'hidden';
      generation++;
      scanNow = async () => undefined;
      scanPressed = async () => undefined;
      reshow = async () => undefined;
      reshowLines = async () => undefined;
      if (!preserveStartupPreference) writePref(ON_KEY, null); // closing keeps the next-start preference
      const cleanup = overlayTask(async () => {
        await deps.overlay.hide().catch(() => undefined);
        await deps.overlay.lines?.hide().catch(() => undefined);
        await deps.overlay.hotkey(false).catch(() => undefined);
      });
      const sum = runSummary();
      set({ status: 'stopped', message: reason, summary: sum.text });
      const logged = deps.log({
        kind: 'upgrade-watch',
        message: `Keep upgrading? stopped: ${reason} ${sum.text}`,
        details: [runStats(), sum.details, `Overlay ended ${end}.`].filter(Boolean).join('\n'),
      }, null).catch(() => undefined);
      stopping = Promise.all([cleanup, logged]).then(() => undefined);
      return stopping;
    },
  };
});
