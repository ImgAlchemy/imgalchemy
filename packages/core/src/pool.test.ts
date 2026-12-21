import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { poolSize } from './converter.ts';
import { type PoolSettings, WorkerPool, WorkersUnavailableError } from './pool.ts';
import type { Job } from './types.ts';

/** Speaks Comlink's protocol on the other side of a fake worker. */
class FakeWorker extends EventTarget {
  static all: FakeWorker[] = [];
  terminated = false;
  /** Runs that wait for an answer: call it to finish the run. */
  runs: Array<(response: unknown) => void> = [];

  constructor(private readonly starts = true) {
    super();
    FakeWorker.all.push(this);
  }

  postMessage(message: { id: string; path: string[] }) {
    if (this.terminated) return;
    const reply = (value: unknown) =>
      this.dispatchEvent(
        new MessageEvent('message', { data: { id: message.id, type: 'RAW', value } }),
      );
    if (message.path[0] === 'init') {
      if (this.starts) queueMicrotask(() => reply(undefined));
    } else if (message.path[0] === 'run') {
      this.runs.push(reply);
    }
  }

  terminate() {
    this.terminated = true;
  }

  crash(message: string) {
    this.dispatchEvent(Object.assign(new Event('error', { cancelable: true }), { message }));
  }
}

const job = (): Job => ({
  source: { kind: 'file', input: new ArrayBuffer(4), from: 'png' },
  options: {},
  target: { to: 'webp', engine: 'native' },
});
const done = { ok: true, result: { output: new ArrayBuffer(1), mime: 'image/webp' } };

function makePool(settings: Partial<PoolSettings> = {}, starts = true) {
  return new WorkerPool(
    () => new FakeWorker(starts) as unknown as Worker,
    () => ({ max: 2, idleTimeoutMs: 1000, ...settings }),
  );
}
const worker = (index: number) => FakeWorker.all[index] as FakeWorker;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('WorkerPool', () => {
  it('starts no more workers than tasks, nor than its limit', async () => {
    const pool = makePool();
    const first = pool.run(job());
    await settle();
    expect(pool.size).toBe(1);
    const others = [pool.run(job()), pool.run(job()), pool.run(job())];
    await settle();
    expect(pool.size).toBe(2);
    worker(0).runs[0]?.(done);
    await expect(first).resolves.toMatchObject({ mime: 'image/webp' });
    await settle();
    // The freed worker takes the next task.
    expect(worker(0).runs).toHaveLength(2);
    worker(0).runs[1]?.(done);
    worker(1).runs[0]?.(done);
    await settle();
    [...worker(0).runs, ...worker(1).runs].forEach((answer) => answer(done));
    await expect(Promise.all(others)).resolves.toHaveLength(3);
  });

  it('stops idle workers after a while, and starts again', async () => {
    const pool = makePool();
    const first = pool.run(job());
    await settle();
    worker(0).runs[0]?.(done);
    await first;
    await vi.advanceTimersByTimeAsync(999);
    expect(pool.size).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pool.size).toBe(0);
    expect(worker(0).terminated).toBe(true);
    const second = pool.run(job());
    await settle();
    worker(1).runs[0]?.(done);
    await expect(second).resolves.toBeDefined();
  });

  it('rebuilds errors with their code', async () => {
    const pool = makePool();
    const run = pool.run(job());
    await settle();
    worker(0).runs[0]?.({ ok: false, error: { code: 'NO_PREVIEW', message: 'None.' } });
    await expect(run).rejects.toMatchObject({ name: 'ImgAlchemyError', code: 'NO_PREVIEW' });
  });

  it('stops the worker of a cancelled task and goes on with the next', async () => {
    const pool = makePool({ max: 1 });
    const controller = new AbortController();
    const cancelled = pool.run(job(), controller.signal);
    const next = pool.run(job());
    await settle();
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker(0).terminated).toBe(true);
    await settle();
    worker(1).runs[0]?.(done);
    await expect(next).resolves.toBeDefined();
  });

  it('cancels a waiting task without touching the workers', async () => {
    const pool = makePool({ max: 1 });
    const controller = new AbortController();
    const running = pool.run(job());
    const waiting = pool.run(job(), controller.signal);
    await settle();
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker(0).terminated).toBe(false);
    worker(0).runs[0]?.(done);
    await expect(running).resolves.toBeDefined();
    await expect(pool.run(job(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('hands tasks back, with their files, when workers cannot start', async () => {
    const pool = makePool();
    const work = job();
    const run = pool.run(work);
    worker(0).crash('blocked');
    await expect(run).rejects.toBeInstanceOf(WorkersUnavailableError);
    expect(work.source.kind === 'file' && work.source.input.byteLength).toBe(4);
    expect(pool.size).toBe(0);
  });

  it('gives up on a worker that never answers', async () => {
    const pool = makePool({ startTimeoutMs: 500 }, false);
    const run = pool.run(job());
    const outcome = expect(run).rejects.toBeInstanceOf(WorkersUnavailableError);
    await vi.advanceTimersByTimeAsync(500);
    await outcome;
  });

  it('reports a worker that dies while it works, and replaces it', async () => {
    const pool = makePool({ max: 1 });
    const run = pool.run(job());
    const next = pool.run(job());
    await settle();
    worker(0).crash('out of memory');
    await expect(run).rejects.toMatchObject({ code: 'INTERNAL' });
    await settle();
    worker(1).runs[0]?.(done);
    await expect(next).resolves.toBeDefined();
  });

  it('rejects everything when destroyed', async () => {
    const pool = makePool({ max: 1 });
    const runs = [pool.run(job()), pool.run(job())];
    await settle();
    pool.destroy();
    for (const run of runs) await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(pool.size).toBe(0);
  });
});

describe('poolSize', () => {
  it('leaves a core for the page and caps at 4', () => {
    expect([1, 2, 4, 16].map((cores) => poolSize(cores))).toEqual([1, 1, 3, 4]);
  });
});
