import type { ImportRecord } from '../../domain/types';

/** Where an import came from, worked out from the history record (the record itself stores no source field). */
export type ImportSource = 'sync' | 'reader' | 'file';

export const SOURCE_TEXT: Record<ImportSource, string> = { sync: 'Sync from game', reader: 'Game Reader', file: 'File' };

export function importSource(r: Pick<ImportRecord, 'fileName' | 'format'>): ImportSource {
  if (r.fileName.startsWith('Game sync')) return 'sync';
  if (r.format === 'screen-scan' || r.fileName === 'Game Reader') return 'reader';
  return 'file';
}

/** "global" or "asia" when the record name carries it (Sync from game names its capture "Game sync (global)"). */
export function importRegion(r: Pick<ImportRecord, 'fileName'>): string | null {
  const m = /\((global|asia)\)/i.exec(r.fileName);
  return m ? m[1].toLowerCase() : null;
}

/** "+31 new, 4 updated" (the record has counts only, not piece lists). */
export function importChange(r: Pick<ImportRecord, 'added' | 'updated'>): string {
  const parts: string[] = [];
  if (r.added) parts.push(`+${r.added}`);
  if (r.updated) parts.push(`~${r.updated}`);
  return parts.join(' ') || '0';
}

export const BACKUP_NUDGE_DAYS = 7;

/** Whole days since the last full backup, or null when there never was one. */
export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((now - t) / 86_400_000);
}

export function backupNudge(iso: string | null | undefined, now = Date.now()): string | null {
  const d = daysSince(iso, now);
  if (d === null) return 'No full backup has been made yet. A full backup is the copy you keep off this PC.';
  if (d >= BACKUP_NUDGE_DAYS) return `The last full backup is ${d} days old. Make a new one after your next big change.`;
  return null;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
