import type { ScannedPiece } from '../../state/scan';
import type { SlotId } from '../../domain/types';

const MODE_KEY = 'czno.scanMode';

/** GR3: the mode the player last chose (per PC). Only "watch" or "auto"; anything else is ignored. */
export function savedScanMode(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): 'watch' | 'auto' | null {
  try {
    const v = storage?.getItem(MODE_KEY);
    return v === 'watch' || v === 'auto' ? v : null;
  } catch {
    return null;
  }
}
export function saveScanMode(mode: 'watch' | 'auto'): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_KEY, mode); } catch { /* kept for this session only */ }
}

/** "3 min 12 s" for the live progress line (GR2). */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${String(s % 60).padStart(2, '0')} s`;
}

export interface Accuracy {
  total: number;
  ok: number;
  corrected: number;
  toCheck: number;
  unreadable: number;
  saved: number;
}

/** GR9: how the read went. Retries are not recorded by the reader, so only the outcome counts are shown. */
export function scanAccuracy(pieces: Pick<ScannedPiece, 'draft' | 'problems' | 'corrections' | 'savedManually'>[]): Accuracy {
  const a: Accuracy = { total: pieces.length, ok: 0, corrected: 0, toCheck: 0, unreadable: 0, saved: 0 };
  for (const p of pieces) {
    if (p.savedManually) a.saved++;
    else if (!p.draft) a.unreadable++;
    else if (p.problems.length) a.toCheck++;
    else if (p.corrections.length) a.corrected++;
    else a.ok++;
  }
  return a;
}

/** GR10: a game window is 16:9 (within 2%) when width / height is close to 1.778. */
export function windowAdvice(client: { width: number; height: number } | undefined): { text: string; ok: boolean } | null {
  if (!client || !client.width || !client.height) return null;
  const ratio = client.width / client.height;
  const ok = Math.abs(ratio - 16 / 9) / (16 / 9) < 0.02;
  return { ok, text: `Game window ${client.width}×${client.height}${ok ? ' (16:9, good)' : ' (not 16:9: use Windowed or borderless at 1600×900 or 1920×1080)'}` };
}

/** GR10: a rough duration for the automatic mode, from the "about one piece a second" the reader documents. */
export function estimateMinutes(pieces: number): number {
  return Math.max(1, Math.round(pieces / 60));
}

export interface ChangeLine {
  characterId: string;
  slot: SlotId;
  before: string;
  after: string;
}
