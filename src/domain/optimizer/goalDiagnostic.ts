import type { BuildResult, SearchReport } from './types';
import type { ConstraintEntry, OptimizerConfig } from './prepare';

/**
 * "Which stat goal holds this back?" (Q31, the owner: button-only, time cap, display only, built last).
 * Re-searches once per enabled stat goal with that goal dropped, and reports the best score each search finds. It
 * never changes the shown results, the saved settings or the stored run: it only returns rows for the page to show.
 */
export interface DiagnosticSearch {
  (cfg: OptimizerConfig, timeLimitSec: number): { promise: Promise<SearchReport>; cancel(): void };
}

export interface GoalRow {
  /** Index of the goal in cfg.constraints. */
  index: number;
  goal: ConstraintEntry;
  /** 'skipped': not searched (stopped or out of time). */
  state: 'done' | 'skipped';
  /** Best score without this goal, or null when no build exists even without it or it was not searched. */
  bestScore: number | null;
  /** bestScore minus the shown best score (null when there is no shown score or no build). */
  gain: number | null;
  /** True when this goal's removal gives a better build than the one shown (or any build when none is shown). */
  blocks: boolean;
  /** False when the re-search hit its time cap, so a better build may exist. */
  proven: boolean;
  best: BuildResult | null;
}

/** Share of the total cap each search gets, never below this (a search needs a moment to start). */
export const MIN_PER_GOAL_SEC = 2;
export const DEFAULT_DIAGNOSTIC_CAP_SEC = 30;

export function diagnosticGoals(cfg: Pick<OptimizerConfig, 'constraints'>): { index: number; goal: ConstraintEntry }[] {
  // 5.0.133: optional goals are not search targets, so leaving one out changes nothing: no diagnostic search for them.
  return cfg.constraints.map((goal, index) => ({ index, goal })).filter((g) => g.goal.enabled && !g.goal.optional && (g.goal.min !== undefined || g.goal.max !== undefined));
}

export function startGoalDiagnostic(opts: {
  cfg: OptimizerConfig;
  /** Best score of the shown results, or null when none is shown (no build met the goals) or the shown scores are "closest" scores. */
  shownBest: number | null;
  search: DiagnosticSearch;
  capSec?: number;
  onRow?(row: GoalRow, done: number, total: number): void;
}): { promise: Promise<GoalRow[]>; cancel(): void } {
  const goals = diagnosticGoals(opts.cfg);
  const cap = opts.capSec ?? DEFAULT_DIAGNOSTIC_CAP_SEC;
  const perGoal = Math.max(MIN_PER_GOAL_SEC, Math.floor(cap / Math.max(1, goals.length)));
  let stopped = false;
  let current: { cancel(): void } | null = null;
  const promise = (async () => {
    const rows: GoalRow[] = [];
    for (const [n, { index, goal }] of goals.entries()) {
      let row: GoalRow = { index, goal, state: 'skipped', bestScore: null, gain: null, blocks: false, proven: false, best: null };
      if (!stopped) {
        const without: OptimizerConfig = {
          ...opts.cfg,
          constraints: opts.cfg.constraints.map((c, j) => (j === index ? { ...c, enabled: false } : c)),
          // The diagnostic reports builds that meet every OTHER goal; it never falls back to "closest".
          fallbackToClosest: false,
          topN: 1,
          timeLimitSec: Math.min(perGoal, Math.max(1, opts.cfg.timeLimitSec)),
        };
        const running = opts.search(without, without.timeLimitSec);
        current = running;
        const report = await running.promise;
        current = null;
        // A search the player stopped is not a finding: its row stays "skipped".
        if (report.status !== 'cancelled') {
          const best = report.results[0] ?? null;
          const gain = best && opts.shownBest !== null ? best.score - opts.shownBest : null;
          const blocks = !!best && (opts.shownBest === null || gain! > 1e-9 * Math.max(1, Math.abs(opts.shownBest)));
          row = { index, goal, state: 'done', bestScore: best?.score ?? null, gain, blocks, proven: report.proven && report.status === 'complete', best };
        }
      }
      rows.push(row);
      opts.onRow?.(row, n + 1, goals.length);
    }
    return rows;
  })();
  return {
    promise,
    cancel() {
      stopped = true;
      current?.cancel();
    },
  };
}
