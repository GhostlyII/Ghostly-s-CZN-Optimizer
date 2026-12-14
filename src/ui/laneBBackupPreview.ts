import { accountCounts } from './phase4/settingsMeta';
import { fmtDate } from './format';

/**
 * Q37: a one-line preview of what a backup file holds, for the failed-load restore screen. Reuses the counts of the
 * Settings > Backups restore preview (`accountCounts`). Null when the text is not an account (so nothing is claimed about it).
 */
export function backupHoldsText(json: string): string | null {
  const c = accountCounts(json);
  if (!c) return null;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [plural(c.inventory, 'fragment', 'fragments'), plural(c.characters, 'character with settings', 'characters with settings'), plural(c.loadouts, 'saved build', 'saved builds'), plural(c.partners, 'partner', 'partners')];
  let saved: string | null = null;
  let version: string | null = null;
  try {
    const a = JSON.parse(json) as Record<string, unknown>;
    if (typeof a.savedAt === 'string') saved = fmtDate(a.savedAt);
    if (typeof a.appVersion === 'string') version = a.appVersion;
  } catch {
    /* counts already parsed it; ignore */
  }
  const meta = [saved ? `last saved ${saved}` : null, version ? `by version ${version}` : null].filter(Boolean).join(' ');
  return `Holds ${parts.join(', ')}${meta ? ` (${meta})` : ''}.`;
}
