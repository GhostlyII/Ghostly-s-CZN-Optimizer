import { RefreshCw } from 'lucide-react';
import { olderThanDays } from '../../domain/calc/pageViews';
import type { ImportRecord } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { daysSince, importSource } from '../phase4/importMeta';
import { IMPORT_STALE_DAYS } from './AssessmentExtras';

/** The newest "Sync from game" in the import history, or null when there never was one. */
export function lastSyncAt(history: Pick<ImportRecord, 'at' | 'fileName' | 'format'>[]): string | null {
  const times = history.filter((h) => importSource(h) === 'sync').map((h) => h.at).sort();
  return times.length ? times[times.length - 1] : null;
}

/**
 * Q35 (the owner, 2026-11-27): a reminder when the last Sync from game is more than 14 days old. The 14 days is the Assessment page's own
 * threshold (IMPORT_STALE_DAYS), fixed, with no setting. Never synced = no reminder (Sync is optional). Returns the text, or null.
 */
export function syncReminderText(history: Pick<ImportRecord, 'at' | 'fileName' | 'format'>[], now = Date.now()): string | null {
  const at = lastSyncAt(history);
  if (!at || !olderThanDays(at, IMPORT_STALE_DAYS, now)) return null;
  const d = daysSince(at, now);
  return `Your last Sync from game was ${d === null ? 'a while' : `${d} days`} ago. Pieces and upgrades may have changed in the game since then; sync again to bring this app up to date.`;
}

/**
 * The reminder as a small bar. Shared: used on the Import page, and ready for the Dashboard (pass `compact` there to show a single line with a
 * button that opens Import / Export).
 */
export function SyncReminder(props: { compact?: boolean; now?: number }) {
  const history = useApp((s) => s.account.importHistory);
  const go = useUi((s) => s.go);
  const text = syncReminderText(history, props.now);
  if (!text) return null;
  return (
    <div className="callout warn" data-testid="sync-reminder" role="status">
      <RefreshCw size={16} />
      <div className="row wrap" style={{ gap: 8, flex: 1 }}>
        <span>{text}</span>
        {props.compact && (
          <button className="btn sm" onClick={() => go('import')} data-testid="sync-reminder-open">
            Open Import / Export
          </button>
        )}
      </div>
    </div>
  );
}
