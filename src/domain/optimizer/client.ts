import type { AccountMember, AccountPlan } from './account';
import { combineBuilds } from './account';
import { combineRoster, type RosterCombination, type RosterMember } from './rosterCombine';
import { mergeReports, partitionRequest } from './parallel';
import { BranchAndBoundSearch } from './search';
import type { SearchProgress, SearchReport, SearchRequest } from './types';

export interface RunningSearch {
  promise: Promise<SearchReport>;
  cancel(): void;
}

type OutMsg =
  | { type: 'progress'; progress: SearchProgress }
  | { type: 'done'; report: SearchReport }
  | { type: 'combined'; requestId: string; plan: AccountPlan }
  | { type: 'rosterCombined'; requestId: string; combination: RosterCombination }
  | { type: 'error'; requestId: string; message: string };

/**
 * Main-thread facade for the optimizer worker. Falls back to time-sliced execution on the main
 * thread if a Worker cannot be created (the UI stays responsive, just slightly less smooth).
 */
export class OptimizerClient {
  private worker: Worker | null = null;
  private listeners = new Map<string, (msg: OutMsg) => void>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  /** Idle workers are shut down after this long (bug hunt 2026-10-24: their memory kept the app near 1 GB
   * after many searches); the next search starts fresh ones. */
  static IDLE_MS = 60_000;

  /** Told when a worker fails (set by the app to write a crash report; the owner, 2026-11-20). The run still reports its own error. */
  static onFailure: ((message: string) => void) | null = null;

  private track(id: string, fn: (msg: OutMsg) => void) {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.listeners.set(id, fn);
  }

  private untrack(id: string) {
    this.listeners.delete(id);
    if (this.listeners.size === 0 && (this.worker || this.pool.length)) {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => this.retire(), OptimizerClient.IDLE_MS);
    }
  }

  /** Shuts the idle workers down; nothing is running (no listeners). */
  retire() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this.listeners.size) return;
    const stop = (worker: Worker) => { worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null; worker.terminate(); };
    if (this.worker) stop(this.worker);
    this.worker = null;
    for (const w of this.pool) stop(w);
    this.pool = [];
  }

  private failAll(message: string) {
    const pending = [...this.listeners.entries()];
    this.listeners.clear();
    this.retire();
    if (pending.length) { try { OptimizerClient.onFailure?.(message); } catch { /* reporting must never break the run */ } }
    for (const [requestId, listener] of pending) listener({ type: 'error', requestId, message });
  }

  private bind(worker: Worker) {
    worker.onmessage = (e: MessageEvent<OutMsg>) => {
      const msg = e.data;
      if (msg.type === 'error') { this.failAll(msg.message); return; }
      const id = msg.type === 'progress' ? msg.progress.requestId : msg.type === 'done' ? msg.report.requestId : msg.requestId;
      this.listeners.get(id)?.(msg);
    };
    worker.onerror = () => this.failAll('The optimizer worker stopped unexpectedly. Please run the search again.');
    worker.onmessageerror = () => this.failAll('The optimizer could not read a worker reply. Please run the search again.');
  }

  private send(worker: Worker, message: unknown): boolean {
    try { worker.postMessage(message); return true; }
    catch (error) {
      this.failAll(`The optimizer could not send work: ${error instanceof Error ? error.message : String(error)}. Please run the search again.`);
      return false;
    }
  }

  private getWorker(): Worker | null {
    if (this.worker) return this.worker;
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.bind(this.worker);
    } catch { this.worker = null; }
    return this.worker;
  }

  run(request: SearchRequest, onProgress?: (p: SearchProgress) => void): RunningSearch {
    const worker = this.getWorker();
    if (!worker) return this.runInline(request, onProgress);
    let cancel = () => {};
    const promise = new Promise<SearchReport>((resolve, reject) => {
      this.track(request.requestId, (msg) => {
        if (msg.type === 'progress') onProgress?.(msg.progress);
        else if (msg.type === 'done') {
          this.untrack(request.requestId);
          resolve(msg.report);
        } else if (msg.type === 'error') {
          this.untrack(request.requestId);
          reject(new Error(msg.message));
        }
      });
      cancel = () => { if (this.listeners.has(request.requestId)) this.send(worker, { type: 'cancel', requestId: request.requestId }); };
      this.send(worker, { type: 'run', request });
    });
    return { promise, cancel: () => cancel() };
  }

  private runInline(request: SearchRequest, onProgress?: (p: SearchProgress) => void): RunningSearch {
    const search = new BranchAndBoundSearch(request);
    const promise = new Promise<SearchReport>((resolve) => {
      const tick = () => {
        const done = search.step(30);
        onProgress?.(search.progress());
        if (done) resolve(search.report());
        else setTimeout(tick, 0);
      };
      setTimeout(tick, 0);
    });
    return { promise, cancel: () => search.cancel() };
  }

  private pool: Worker[] = [];

  private poolWorker(k: number): Worker | null {
    while (this.pool.length <= k) {
      try {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        this.bind(w);
        this.pool.push(w);
      } catch {
        this.failAll('The optimizer could not start its workers. Please run the search again.');
        return null;
      }
    }
    return this.pool[k];
  }

  /**
   * Runs the search split over `threads` worker threads (see parallel.ts). Falls back to a single
   * thread when splitting does not apply. Results are identical to the single-thread search
   * (verified in tests against it and against brute force).
   */
  runParallel(request: SearchRequest, threads: number, onProgress?: (p: SearchProgress) => void): RunningSearch {
    const parts = threads > 1 ? partitionRequest(request, threads) : null;
    const workers: (Worker | null)[] = [];
    if (parts) for (let k = 0; k < parts.length; k++) {
      const worker = this.poolWorker(k);
      workers.push(worker);
      if (!worker) break;
    }
    if (!parts || workers.some((w) => !w)) return this.run(request, onProgress);
    const progress = new Map<string, SearchProgress>();
    let shared = -Infinity;
    const cancels: (() => void)[] = [];
    const promise = Promise.all(
      parts.map(
        (part, k) =>
          new Promise<SearchReport>((resolve, reject) => {
            const w = workers[k]!;
            this.track(part.requestId, (msg) => {
              if (msg.type === 'progress') {
                progress.set(part.requestId, msg.progress);
                const c = msg.progress.cutoff;
                if (c !== null && c !== undefined && c > shared) {
                  shared = c;
                  parts.forEach((p, j) => { if (j !== k && this.listeners.has(p.requestId)) this.send(workers[j]!, { type: 'cutoff', requestId: p.requestId, score: shared }); });
                }
                if (onProgress) {
                  const all = [...progress.values()];
                  const best = all.map((p) => p.bestScore).filter((x): x is number => x !== null);
                  onProgress({
                    requestId: request.requestId,
                    fraction: all.reduce((s, p) => s + p.fraction, 0) / parts.length,
                    nodes: all.reduce((s, p) => s + p.nodes, 0),
                    elapsedMs: Math.max(...all.map((p) => p.elapsedMs)),
                    bestScore: best.length ? Math.max(...best) : null,
                    found: Math.min(request.topN, all.reduce((s, p) => s + p.found, 0)),
                  });
                }
              } else if (msg.type === 'done') {
                this.untrack(part.requestId);
                resolve(msg.report);
              } else if (msg.type === 'error') {
                this.untrack(part.requestId);
                reject(new Error(msg.message));
              }
            });
            cancels.push(() => { if (this.listeners.has(part.requestId)) this.send(w, { type: 'cancel', requestId: part.requestId }); });
          }),
      ),
    ).then((reports) => mergeReports(request, reports, parts.length));
    // Register every partition before sending: a synchronous send failure must settle them all.
    parts.forEach((part, k) => { if (this.listeners.has(part.requestId)) this.send(workers[k]!, { type: 'run', request: part }); });
    return { promise, cancel: () => cancels.forEach((c) => c()) };
  }

  combineRoster(requestId: string, members: RosterMember[], timeMs: number): Promise<RosterCombination> {
    const worker = this.getWorker();
    if (!worker) return Promise.resolve(combineRoster(members, timeMs));
    return new Promise<RosterCombination>((resolve, reject) => {
      this.track(requestId, (msg) => {
        if (msg.type === 'rosterCombined') {
          this.untrack(requestId);
          resolve(msg.combination);
        } else if (msg.type === 'error') {
          this.untrack(requestId);
          reject(new Error(msg.message));
        }
      });
      this.send(worker, { type: 'combineRoster', requestId, members, timeMs });
    });
  }

  combine(requestId: string, members: AccountMember[], options: { allowUnassigned: boolean; timeMs: number }): Promise<AccountPlan> {
    const worker = this.getWorker();
    if (!worker) return Promise.resolve(combineBuilds(members, options));
    return new Promise<AccountPlan>((resolve, reject) => {
      this.track(requestId, (msg) => {
        if (msg.type === 'combined') {
          this.untrack(requestId);
          resolve(msg.plan);
        } else if (msg.type === 'error') {
          this.untrack(requestId);
          reject(new Error(msg.message));
        }
      });
      this.send(worker, { type: 'combine', requestId, members, options });
    });
  }
}

let shared: OptimizerClient | null = null;
export function optimizerClient(): OptimizerClient {
  if (!shared) shared = new OptimizerClient();
  return shared;
}
