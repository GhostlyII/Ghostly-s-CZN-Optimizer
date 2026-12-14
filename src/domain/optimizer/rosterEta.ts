/**
 * How long the roster search may still take (the owner, 2026-11-20): every character gets its own search, so the average
 * time per finished character times the characters left is a fair guess. Nothing is shown before two characters are
 * done (one search says too little), and it is always worded as an estimate.
 */
export function rosterTimeLeftMs(elapsedMs: number, done: number, total: number): number | null {
  if (!(done >= 2) || !(total > done) || !(elapsedMs > 0)) return null;
  return Math.max(0, (elapsedMs / done) * (total - done));
}

export function rosterTimeLeftText(elapsedMs: number, done: number, total: number): string {
  const left = rosterTimeLeftMs(elapsedMs, done, total);
  if (left === null) return '';
  if (left < 45_000) return 'under a minute left (estimate)';
  const minutes = Math.ceil(left / 60_000);
  return `about ${minutes} min left (estimate)`;
}
