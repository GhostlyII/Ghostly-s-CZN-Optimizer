import type { Fragment, StatId } from '../types';
import type { ImportPlan } from './importer';

/**
 * What an account sync changed in the pieces (Q35, the owner 2026-11-27): the new pieces and the upgraded ones. Held in memory only: it is
 * never written to the account, a backup or an export, and it is gone when the app closes.
 */
export interface UpgradedPiece {
  before: Fragment;
  after: Fragment;
  /** Short plain-language changes, e.g. "level 3 to 5". */
  changes: string[];
}
export interface SyncChanges {
  at: string;
  source: string;
  added: Fragment[];
  upgraded: UpgradedPiece[];
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function describePieceChange(before: Fragment, after: Fragment, label: (s: StatId) => string): string[] {
  const out: string[] = [];
  if (before.level !== after.level) out.push(`level ${before.level} to ${after.level}`);
  if (before.mainStat.stat !== after.mainStat.stat) out.push(`main stat ${label(before.mainStat.stat)} to ${label(after.mainStat.stat)}`);
  else if (!near(before.mainStat.value, after.mainStat.value)) out.push(`${label(after.mainStat.stat)} ${before.mainStat.value} to ${after.mainStat.value}`);
  const was = new Map(before.substats.map((s) => [s.stat, s.value]));
  const now = new Map(after.substats.map((s) => [s.stat, s.value]));
  for (const [stat, value] of now) {
    if (!was.has(stat)) out.push(`new sub-stat ${label(stat)}`);
    else if (!near(was.get(stat)!, value)) out.push(`${label(stat)} ${was.get(stat)} to ${value}`);
  }
  for (const stat of was.keys()) if (!now.has(stat)) out.push(`sub-stat ${label(stat)} removed`);
  if (before.locked !== after.locked) out.push(after.locked ? 'now locked' : 'now unlocked');
  if (before.setId !== after.setId) out.push('set changed');
  return out;
}

/** The pieces a plan will add or update, worked out BEFORE it is applied (it compares with the current inventory). */
export function summarizeSyncChanges(plan: ImportPlan, inventory: Fragment[], label: (s: StatId) => string, now = new Date().toISOString()): SyncChanges {
  const byId = new Map(inventory.map((f) => [f.id, f]));
  const added: Fragment[] = [];
  const upgraded: UpgradedPiece[] = [];
  for (const it of plan.items) {
    if (it.status === 'new') added.push(it.incoming);
    else if (it.status === 'update') {
      const before = byId.get(it.existingId ?? it.incoming.id);
      if (before) upgraded.push({ before, after: it.incoming, changes: describePieceChange(before, it.incoming, label) });
    }
  }
  return { at: now, source: plan.fileName, added, upgraded };
}

let last: SyncChanges | null = null;
/** Memory only; never persisted. */
export function rememberSyncChanges(c: SyncChanges | null): void {
  last = c;
}
export function lastSyncChanges(): SyncChanges | null {
  return last;
}
