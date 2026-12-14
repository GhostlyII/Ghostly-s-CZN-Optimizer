import { SEARCH_ORDER, type BuildResult, type SearchReport, type SearchRequest } from './types';

/**
 * Splitting one search over several CPU threads.
 *
 * The candidates of the first searched slot are dealt round-robin into K parts (they are in
 * heuristic order, so every part gets a similar mix of strong and weak pieces). Every build uses
 * exactly one piece of that slot, so the parts cover every combination exactly once and each part
 * is an independent exact search. The overall top N is the top N of all parts' top N lists.
 * Parts share their N-th best score while running: a build below ANY part's N-th best cannot be
 * in the overall top N, so pruning against it is still exact.
 *
 * Not split (runs on one thread): diversity mode (needs one combined top-K list), a candidate cap
 * (it is applied per slot list), or too few first-slot candidates to be worth it.
 */
export function partitionRequest(req: SearchRequest, parts: number, minPerPart = 4): SearchRequest[] | null {
  if (parts < 2 || req.diversityMinDiff > 0 || req.maxCandidatesPerSlot > 0) return null;
  const first = SEARCH_ORDER[0];
  const firstItems = req.candidates.filter((c) => c.slot === first);
  if (firstItems.length < parts * minPerPart) return null;
  const others = req.candidates.filter((c) => c.slot !== first);
  return Array.from({ length: parts }, (_, k) => ({
    ...req,
    requestId: `${req.requestId}#${k}`,
    candidates: [...firstItems.filter((_, i) => i % parts === k), ...others],
  }));
}

const STATUS_RANK: Record<SearchReport['status'], number> = { cancelled: 4, 'node-limit': 3, 'time-limit': 2, complete: 1, infeasible: 0 };

export function mergeReports(req: SearchRequest, reports: SearchReport[], threads: number): SearchReport {
  const all: BuildResult[] = reports.flatMap((r) => r.results);
  all.sort((a, b) => b.score - a.score);
  const results = all.slice(0, req.topN);
  const worstStatus = reports.reduce<SearchReport['status']>((s, r) => (STATUS_RANK[r.status] > STATUS_RANK[s] ? r.status : s), 'infeasible');
  const status: SearchReport['status'] = worstStatus === 'infeasible' || worstStatus === 'complete' ? (results.length ? 'complete' : 'infeasible') : worstStatus;
  const proven = reports.every((r) => r.proven);
  const first = SEARCH_ORDER[0];
  const candidates = { ...reports[0].candidates };
  candidates[first] = {
    input: reports.reduce((n, r) => n + r.candidates[first].input, 0),
    afterFilters: reports.reduce((n, r) => n + r.candidates[first].afterFilters, 0),
  };
  const notes = [...new Set(reports.flatMap((r) => r.notes))];
  notes.push(`Searched in parallel on ${threads} CPU threads; each thread searched an exact share of the combinations.`);
  return {
    requestId: req.requestId,
    status,
    proven: proven && (status === 'complete' || status === 'infeasible'),
    results,
    nodes: reports.reduce((n, r) => n + r.nodes, 0),
    leaves: reports.reduce((n, r) => n + r.leaves, 0),
    prunedByBound: reports.reduce((n, r) => n + r.prunedByBound, 0),
    prunedByFeasibility: reports.reduce((n, r) => n + r.prunedByFeasibility, 0),
    elapsedMs: Math.max(...reports.map((r) => r.elapsedMs)),
    candidates,
    combinations: reports.reduce((n, r) => n + r.combinations, 0),
    notes,
    // Each thread searched a share of the first slot and all of the others.
    skippedBySlot: Object.fromEntries(SEARCH_ORDER.map((s) => [s, s === first ? reports.reduce((n, r) => n + (r.skippedBySlot?.[s] ?? 0), 0) : (reports[0].skippedBySlot?.[s] ?? 0)])),
    emptySlots: reports[0].emptySlots,
  };
}

/** Default number of optimizer threads: leave one core for the UI, cap at 8. */
export function autoThreads(hardwareConcurrency: number | undefined): number {
  const n = Math.floor(hardwareConcurrency ?? 1);
  return Math.max(1, Math.min(8, n - 1));
}
