/**
 * One-line texts around a single-character Optimizer run (Q38): what the run will do before it starts, and a
 * "time left" estimate while it runs (the roster run has its own in rosterEta.ts, which averages finished characters).
 */

/** What a search run will do. A search only reads the saved fragments: it clicks nothing in the game. */
export function searchRunLine(o: { characterName: string; combinations: number; eligible: number; timeLimitSec: number; topN: number }): string {
  const combos = o.combinations.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return `This run clicks nothing in the game: it searches ${combos} combinations of ${o.eligible} saved fragments for ${o.characterName}, for at most ${o.timeLimitSec} s, and keeps the best ${o.topN}.`;
}

/**
 * How long a running search may still take. The search reports a share done; the time limit also ends it, so the
 * smaller of the two guesses is shown. Nothing before the search has run a few seconds and passed 2%.
 * Always worded as an estimate.
 */
export function searchTimeLeftMs(elapsedMs: number, fraction: number, limitMs: number): number | null {
  if (!(elapsedMs >= 3000) || !(limitMs > 0)) return null;
  const byLimit = Math.max(0, limitMs - elapsedMs);
  const byShare = fraction >= 0.02 && fraction < 1 ? (elapsedMs * (1 - fraction)) / fraction : null;
  return byShare === null ? byLimit : Math.min(byLimit, byShare);
}

export function searchTimeLeftText(elapsedMs: number, fraction: number, limitMs: number): string {
  const left = searchTimeLeftMs(elapsedMs, fraction, limitMs);
  if (left === null) return '';
  if (left < 5_000) return 'a few seconds left (estimate)';
  if (left < 60_000) return `about ${Math.ceil(left / 5_000) * 5} s left (estimate)`;
  return `about ${Math.ceil(left / 60_000)} min left (estimate)`;
}
