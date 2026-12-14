import type { ScanResult, ScanWindow } from '../shared/czno-api';
import { isGameWindow } from '../shared/launcherWindows';

const POLL_MS = 300;

/**
 * Waits until the game window is in front and returns it; any other window in front (another program, the STOVE launcher) is
 * never taken, the wait just goes on. `limitMs` null waits without a time limit. A result of null means the game was not in front in time.
 * `retryUnreadable`: an unreadable game window (minimised, tiny) is waited out too (the auto start) instead of reported.
 */
export async function pickOnlyGame(
  api: { pickWindow(timeoutMs?: number): Promise<ScanResult<ScanWindow | null>> },
  o: { verifiedProcess?: string | null; /** the exact game title also counts (the watcher); helpers that click need the process */ titleOk: boolean; limitMs: number | null; retryUnreadable?: boolean; sleep?: (ms: number) => Promise<void>; stop?: () => boolean },
): Promise<ScanResult<ScanWindow | null>> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = o.limitMs === null ? Infinity : Date.now() + o.limitMs;
  for (;;) {
    const p = await api.pickWindow(Math.max(300, Math.min(until - Date.now(), 3000)));
    if (o.stop?.()) return p;
    if (p.ok && p.result && isGameWindow(p.result, o.verifiedProcess, o.titleOk)) return p;
    if (!p.ok && !(o.retryUnreadable && /minimized or too small/i.test(p.error))) return p;
    if (Date.now() >= until) return { ok: true, result: null };
    await sleep(POLL_MS);
  }
}
