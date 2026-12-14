import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptimizerClient } from '@/domain/optimizer/client';

/** Bug hunt (2026-10-24): idle optimizer workers are shut down so their memory is given back. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(msg: { type: string; request?: { requestId: string } }) {
    // Answer a search at once with a finished report.
    if (msg.type === 'run') setTimeout(() => this.onmessage?.({ data: { type: 'done', report: { requestId: msg.request!.requestId } } }), 0);
  }
  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeWorker.made = [];
});

describe('optimizer workers when idle', () => {
  it('shuts the worker down after the idle time, not while a search runs, and starts a new one next time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const client = new OptimizerClient();
    const first = client.run({ requestId: 'a' } as never);
    await vi.advanceTimersByTimeAsync(1);
    await first.promise;
    expect(FakeWorker.made).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(OptimizerClient.IDLE_MS - 10);
    expect(FakeWorker.made[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(FakeWorker.made[0].terminated).toBe(true);
    const second = client.run({ requestId: 'b' } as never);
    await vi.advanceTimersByTimeAsync(1);
    await second.promise;
    expect(FakeWorker.made).toHaveLength(2);
    expect(FakeWorker.made[1].terminated).toBe(false);
  });

  it('never retires while a search is still running', async () => {
    vi.useFakeTimers();
    class SlowWorker extends FakeWorker {
      override postMessage() {}
    }
    vi.stubGlobal('Worker', SlowWorker);
    const client = new OptimizerClient();
    client.run({ requestId: 'slow' } as never);
    await vi.advanceTimersByTimeAsync(OptimizerClient.IDLE_MS * 3);
    client.retire();
    expect(FakeWorker.made[0].terminated).toBe(false);
  });
});
