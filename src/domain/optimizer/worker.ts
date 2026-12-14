/// <reference lib="webworker" />
// Web Worker: runs the optimizer off the UI thread. The search is time-sliced so that cancel
// messages are processed promptly and progress is reported a few times per second.
import { combineBuilds, type AccountMember } from './account';
import { combineRoster, type RosterMember } from './rosterCombine';
import { BranchAndBoundSearch } from './search';
import type { SearchRequest } from './types';

type InMsg =
  | { type: 'run'; request: SearchRequest }
  | { type: 'cancel'; requestId: string }
  | { type: 'cutoff'; requestId: string; score: number }
  | { type: 'combine'; requestId: string; members: AccountMember[]; options: { allowUnassigned: boolean; timeMs: number } }
  | { type: 'combineRoster'; requestId: string; members: RosterMember[]; timeMs: number };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let current: { id: string; search: BranchAndBoundSearch } | null = null;

ctx.onmessage = (event: MessageEvent<InMsg>) => {
  const msg = event.data;
  if (msg.type === 'run') start(msg.request);
  else if (msg.type === 'cancel') {
    if (current && current.id === msg.requestId) current.search.cancel();
  } else if (msg.type === 'cutoff') {
    if (current && current.id === msg.requestId) current.search.setExternalCutoff(msg.score);
  } else if (msg.type === 'combineRoster') {
    // Optimize roster's combination step, off the UI thread (it can take seconds).
    try {
      ctx.postMessage({ type: 'rosterCombined', requestId: msg.requestId, combination: combineRoster(msg.members, msg.timeMs) });
    } catch (err) {
      ctx.postMessage({ type: 'error', requestId: msg.requestId, message: (err as Error).message });
    }
  } else if (msg.type === 'combine') {
    try {
      const plan = combineBuilds(msg.members, msg.options);
      ctx.postMessage({ type: 'combined', requestId: msg.requestId, plan });
    } catch (err) {
      ctx.postMessage({ type: 'error', requestId: msg.requestId, message: (err as Error).message });
    }
  }
};

function start(request: SearchRequest): void {
  let search: BranchAndBoundSearch;
  try {
    search = new BranchAndBoundSearch(request);
  } catch (err) {
    ctx.postMessage({ type: 'error', requestId: request.requestId, message: (err as Error).message });
    return;
  }
  current = { id: request.requestId, search };
  let lastProgress = 0;
  const tick = () => {
    if (!current || current.search !== search) return;
    let done = false;
    try {
      done = search.step(50);
    } catch (err) {
      current = null;
      ctx.postMessage({ type: 'error', requestId: request.requestId, message: (err as Error).message });
      return;
    }
    const t = Date.now();
    if (done || t - lastProgress > 100) {
      lastProgress = t;
      ctx.postMessage({ type: 'progress', progress: search.progress() });
    }
    if (done) {
      current = null;
      ctx.postMessage({ type: 'done', report: search.report() });
    } else {
      setTimeout(tick, 0);
    }
  };
  tick();
}
