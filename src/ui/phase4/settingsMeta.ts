import type { BackupInfo } from '../../persistence/adapters';

export const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Ctrl+K', desc: 'Quick search: jump to a page or character' },
  { keys: 'Alt+1…0, P, A, S', desc: 'Go to a page in the sidebar (P: Partners, A: Fragment Analysis, S: Game Reader)' },
  { keys: 'Ctrl+Z / Ctrl+Y', desc: 'Undo / redo inventory and equipment changes' },
  { keys: 'Ctrl+S', desc: 'Save now (also automatic)' },
  { keys: 'Ctrl+= / Ctrl+- / Ctrl+0, Ctrl+Wheel', desc: 'Zoom in / out / reset' },
  { keys: 'N', desc: 'Inventory: add a fragment' },
  { keys: '/', desc: 'Inventory: search' },
  { keys: 'Ctrl+A, Delete', desc: 'Inventory: select all shown, delete selected' },
  { keys: 'Ctrl+Enter', desc: 'Optimizer: run' },
  { keys: 'Esc', desc: 'Close dialogs / clear selection' },
];

export function filterShortcuts(q: string): typeof SHORTCUTS {
  const k = q.trim().toLowerCase();
  return k ? SHORTCUTS.filter((s) => s.keys.toLowerCase().includes(k) || s.desc.toLowerCase().includes(k)) : SHORTCUTS;
}

/** Plain names and a colour class for the backup types (ST4). */
export const BACKUP_KIND: Record<BackupInfo['kind'], { text: string; cls: string; hint: string }> = {
  manual: { text: 'Manual', cls: 'info', hint: 'Made by you. Never deleted by the app.' },
  auto: { text: 'Automatic', cls: '', hint: 'One a day when your data changed (the last 7 are kept).' },
  'pre-import': { text: 'Before import', cls: 'warn', hint: 'Safety copy made before an import (the last 10 are kept).' },
  'pre-restore': { text: 'Before restore', cls: 'warn', hint: 'Safety copy made before a restore or migration (the last 10 are kept).' },
  safety: { text: 'Safety copy', cls: 'warn', hint: 'Made before a big change such as Reset all builds (the last 10 are kept).' },
};

export interface AccountCounts {
  inventory: number;
  characters: number;
  loadouts: number;
  partners: number;
}

/** Counts out of an account JSON (a backup or the open data); null when the text is not an account. */
export function accountCounts(json: string): AccountCounts | null {
  try {
    const a = JSON.parse(json) as Record<string, unknown>;
    if (!a || typeof a !== 'object') return null;
    const n = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0);
    return { inventory: n(a.inventory), characters: n(a.characters), loadouts: n(a.loadouts), partners: n(a.partners) };
  } catch {
    return null;
  }
}

/** "This will change: ..." lines for a restore preview. */
export function restorePreviewLines(current: AccountCounts, backup: AccountCounts): string[] {
  const row = (label: string, a: number, b: number) => (a === b ? `${label}: ${b} (no change)` : `${label}: ${a} now, ${b} after the restore (${b - a > 0 ? '+' : ''}${b - a})`);
  return [row('Fragments', current.inventory, backup.inventory), row('Characters with settings', current.characters, backup.characters), row('Saved builds', current.loadouts, backup.loadouts), row('Partners', current.partners, backup.partners)];
}

/** One-line worked examples for the calculation options (ST3). Plain arithmetic on a made-up number, not a game fact. */
export function critExample(shown = 150): { multiplier: string; bonus: string } {
  return { multiplier: `Crit DMG shown ${shown}% → a crit does ×${(shown / 100).toFixed(2)}`, bonus: `Crit DMG shown ${shown}% → a crit does ×${(1 + shown / 100).toFixed(2)}` };
}

/** A short single-thread speed test (ST6): counts simple operations for about `ms` milliseconds. */
export function cpuBench(ms = 250, now: () => number = () => performance.now()): { millionOps: number; ms: number } {
  const start = now();
  let ops = 0;
  let x = 1;
  while (now() - start < ms) {
    for (let i = 0; i < 20000; i++) x = (x * 1664525 + 1013904223) % 4294967296;
    ops += 20000;
  }
  if (x < 0) ops += 1; // keeps the loop from being optimised away
  const elapsed = Math.max(1, now() - start);
  return { millionOps: Math.round((ops / elapsed / 1000) * 10) / 10, ms: Math.round(elapsed) };
}

export function threadAdvice(hardwareThreads: number, chosen: number): string {
  const hw = hardwareThreads || 1;
  if (chosen === 0) return `Automatic picks a share of your ${hw} threads and leaves some free for Windows. This is the best choice for most people.`;
  if (chosen > hw) return `You chose more threads than this PC has (${hw}); extra threads do not make searches faster.`;
  if (chosen >= hw) return `All ${hw} threads: fastest searches, but the PC may feel slow while one runs.`;
  if (chosen <= 2) return 'Few threads: the PC stays responsive while a search runs, but big searches take longer.';
  return 'A middle choice: faster than a few threads and leaves some room for other programs.';
}
