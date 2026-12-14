/**
 * Programs that are never the game: the STOVE launcher and its helpers (live check 2026-12-05: the game window is process
 * "ssr-stove-shield", title "Chaos Zero Nightmare"; the maximized launcher is process "STOVE"). Lower case, without ".exe".
 */
export const LAUNCHER_PROCESSES = ['stove', 'stovecefhelper', 'stove_watchdog'] as const;

/** Is this process name (any case, with or without .exe) a launcher window the watcher must never pick or keep? */
export function isLauncherProcess(process: string | undefined | null): boolean {
  const p = (process ?? '').trim().toLowerCase().replace(/\.exe$/, '');
  return (LAUNCHER_PROCESSES as readonly string[]).includes(p);
}

/** The game's own window title (exact, trimmed, any case). */
export const GAME_TITLE = 'Chaos Zero Nightmare';

/**
 * The game's process names, ONE list shared with the native reader: keep it in sync with `is_game_window` in
 * src-scan/capture/src/session.rs (live check 2026-12-05: "ssr-stove-shield" is the real game process). Lower case, no ".exe".
 */
export const GAME_PROCESSES = ['czn', 'cznlive', 'ssr-stove-shield'] as const;
const GAME_PROCESS_PREFIX = 'czn-win';
const GAME_PROCESS_PART = 'chaoszeronightmare';

const bare = (process: string | undefined | null) => (process ?? '').trim().toLowerCase().replace(/\.exe$/, '');

/** Is this process name one of the game's (the list above), or the process verified by a recognised game screen? Never a launcher. */
export function isGameProcess(process: string | undefined | null, verifiedProcess?: string | null): boolean {
  const p = bare(process);
  if (p === '' || isLauncherProcess(p)) return false;
  return (GAME_PROCESSES as readonly string[]).includes(p) || p.startsWith(GAME_PROCESS_PREFIX) || p.includes(GAME_PROCESS_PART) || (!!verifiedProcess && p === bare(verifiedProcess));
}

/**
 * Is this the game window? Its process is in the game list or is the verified process; with `titleOk` (the watcher, which only reads)
 * also the exact title "Chaos Zero Nightmare" with a non-launcher process. Helpers that click pass `titleOk: false`. Never a launcher.
 * The app's own windows are excluded by the caller (their handles).
 */
export function isGameWindow(w: { title?: string; process?: string } | null | undefined, verifiedProcess?: string | null, titleOk = true): boolean {
  if (!w || isLauncherProcess(w.process)) return false;
  if (isGameProcess(w.process, verifiedProcess)) return true;
  return titleOk && (w.title ?? '').trim().toLowerCase() === GAME_TITLE.toLowerCase();
}
