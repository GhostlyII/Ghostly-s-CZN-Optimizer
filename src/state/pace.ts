/**
 * Self-tuning waits for the game helpers (run 2, 2026-11-22).
 *
 * Measured live at 1920x1080: a click's result is on screen after about 0.25 s and stable after about 0.35 s, while a
 * screen read costs 0.12 s (capture) to 0.5 s (full OCR). The old fixed waits (250-400 ms after a click, then a fixed
 * 200-250 ms between retries) therefore waited longer than the game needed. `Pace` starts short and learns:
 *  - a read that came too early (the old screen was still there) lengthens the wait after the next clicks;
 *  - a long run of reads that were right at once shortens it again, never below the base.
 * It only changes how long the helper waits before looking; what it accepts as read is decided elsewhere and does not change.
 */
export class Pace {
  private extra = 0;
  private clean = 0;

  constructor(
    /** Shortest wait after a click, in ms. */
    private readonly base: number,
    /** Most the wait may grow beyond the base, in ms. */
    private readonly maxExtra = 400,
    /** How much one early read adds, in ms. */
    private readonly step = 80,
    /** Reads right at once needed before the wait shrinks by half a step. */
    private readonly cleanToShrink = 20,
  ) {}

  /** The wait after a click, in ms (`jitter` adds the small random part the callers keep). */
  wait(jitter = 0): number {
    return this.base + this.extra + jitter;
  }

  /** The read after the wait showed the old screen: wait longer from now on. */
  late(): void {
    this.clean = 0;
    this.extra = Math.min(this.maxExtra, this.extra + this.step);
  }

  /** The read after the wait was already the new screen. */
  good(): void {
    if (++this.clean >= this.cleanToShrink) {
      this.clean = 0;
      this.extra = Math.max(0, this.extra - this.step / 2);
    }
  }

  /** The extra wait now, for logs and tests. */
  get extraMs(): number {
    return this.extra;
  }
}

/**
 * The pause between two attempts of a retry loop. A read that already took `readMs` is itself a pause, so the sleep
 * shrinks by that much (never below `min`, never above `pollMs`). Unknown read time: the old fixed `pollMs`.
 */
export function gapAfterRead(pollMs: number, readMs: number | undefined, min = 40): number {
  if (readMs === undefined || !(readMs > 0)) return pollMs;
  return Math.min(pollMs, Math.max(min, pollMs - readMs));
}

/**
 * How much of a retry loop's patience one attempt uses up. The patience was set for attempts of `pollMs + readMs`;
 * a shorter attempt uses proportionally less, so the loop still gives up after the same real time.
 */
export function patienceUsed(pollMs: number, gapMs: number, readMs: number | undefined): number {
  const r = readMs !== undefined && readMs > 0 ? readMs : 0;
  return (pollMs * (gapMs + r)) / (pollMs + r);
}
