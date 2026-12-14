import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptimizerClient } from '@/domain/optimizer/client';
import type { SearchRequest } from '@/domain/optimizer/types';

class WorkerStub {
  static all: WorkerStub[] = [];
  static throwOnCreate = 0;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  stopped = false;
  throwOnSend = false;
  constructor() {
    if (WorkerStub.throwOnCreate === WorkerStub.all.length + 1) throw new Error('No worker resources');
    WorkerStub.all.push(this);
  }
  postMessage() { if (this.throwOnSend) throw new Error('Cannot clone request'); }
  terminate() { this.stopped = true; }
  done(requestId: string) { this.onmessage?.({ data: { type: 'done', report: { requestId, results: [] } } }); }
}
const request = () => ({ requestId: 'search', diversityMinDiff: 0, maxCandidatesPerSlot: 0, candidates: Array.from({ length: 8 }, () => ({ slot: 'ideal' })) }) as SearchRequest;
afterEach(() => { vi.unstubAllGlobals(); WorkerStub.all = []; WorkerStub.throwOnCreate = 0; });

describe('optimizer failure cleanup', () => {
  it.each(['onerror', 'onmessageerror'] as const)('rejects all partitions on %s, releases workers, and starts fresh next time', async event => {
    vi.stubGlobal('Worker', WorkerStub);
    const client = new OptimizerClient();
    const run = client.runParallel(request(), 2);
    const rejected = expect(run.promise).rejects.toThrow(/optimizer/i);
    WorkerStub.all[0][event]?.();
    await rejected;
    expect(WorkerStub.all.every(w => w.stopped)).toBe(true);
    const next = client.run({ requestId: 'next' } as SearchRequest);
    WorkerStub.all.at(-1)!.done('next');
    await expect(next.promise).resolves.toMatchObject({ requestId: 'next' });
    client.retire();
  });

  it('settles every registered partition when postMessage throws synchronously', async () => {
    class SendFailure extends WorkerStub { override postMessage() { throw new Error('Cannot clone request'); } }
    vi.stubGlobal('Worker', SendFailure);
    const client = new OptimizerClient();
    await expect(client.runParallel(request(), 2).promise).rejects.toThrow('Cannot clone request');
    expect(WorkerStub.all).toHaveLength(2);
    expect(WorkerStub.all.every(w => w.stopped)).toBe(true);
    expect((client as unknown as { listeners: Map<string, unknown> }).listeners.size).toBe(0);
  });

  it('retires partially created pool workers before falling back to a single worker', async () => {
    vi.stubGlobal('Worker', WorkerStub);
    const client = new OptimizerClient();
    let attempts = 0;
    class Partial extends WorkerStub {
      constructor() { if (++attempts === 2) throw new Error('Pool unavailable'); super(); }
    }
    WorkerStub.throwOnCreate = 0;
    vi.stubGlobal('Worker', Partial);
    const run = client.runParallel(request(), 2);
    expect(WorkerStub.all[0].stopped).toBe(true);
    expect(WorkerStub.all).toHaveLength(2);
    WorkerStub.all[1].done('search');
    await run.promise;
    client.retire();
  });
});
