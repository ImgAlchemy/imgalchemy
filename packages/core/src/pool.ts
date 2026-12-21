import { connect } from '#runtime/page';
import { type Remote, proxy, transfer, wrap } from 'comlink';

import type { WasmSettings } from './codecs/wasm.ts';
import { ImgAlchemyError, abortError } from './errors.ts';
import type { Connection, StartedWorker } from './runtime/types.ts';
import type { Job, JobResult, Step } from './types.ts';
import type { WorkerApi } from './worker/serve.ts';

/** Workers can't start here (no `Worker`, script blocked or not found…): run the job inline. */
export class WorkersUnavailableError extends Error {
  override name = 'WorkersUnavailableError';
}

export interface PoolSettings {
  max: number;
  idleTimeoutMs: number;
  /** A worker that says nothing for this long is taken for one that can't start. */
  startTimeoutMs?: number;
}

interface Task {
  job: Job;
  onStep?: (step: Step) => void;
  /** Ends the task once; later calls do nothing. */
  settle: (end: { result: JobResult } | { error: unknown }) => void;
}

interface Slot {
  worker: Connection;
  api: Remote<WorkerApi>;
  ready: boolean;
  task: Task | null;
  timer?: ReturnType<typeof setTimeout>;
}

function transferables({ source, edit }: Job): Transferable[] {
  const list: Transferable[] = [];
  if (source.kind === 'file') list.push(source.input);
  if (source.kind === 'bitmap') {
    list.push(source.bitmap);
    if (source.metadataSource) list.push(source.metadataSource);
  }
  if (edit?.mark && !('data' in edit.mark.picture)) list.push(edit.mark.picture);
  return list;
}

/**
 * A few conversion workers, started on first use and stopped when idle. Tasks wait in a queue,
 * first come, first served. Cancelling a running task stops its worker: WebAssembly can't be
 * interrupted otherwise.
 */
export class WorkerPool {
  private readonly slots: Slot[] = [];
  private readonly queue: Task[] = [];

  constructor(
    private readonly spawn: () => StartedWorker,
    private readonly settings: () => PoolSettings,
    private readonly wasm: () => WasmSettings = () => ({}),
  ) {}

  get size(): number {
    return this.slots.length;
  }

  /** Nothing in `job` is transferred before a worker is ready: a rejected job can run again. */
  run(job: Job, signal?: AbortSignal, onStep?: (step: Step) => void): Promise<JobResult> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      let settled = false;
      const task: Task = {
        job,
        onStep,
        settle: (end) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          if ('result' in end) resolve(end.result);
          else reject(end.error);
        },
      };
      const onAbort = () => {
        this.drop(task);
        task.settle({ error: abortError() });
        this.pump();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(task);
      this.pump();
    });
  }

  /** Stops every worker; waiting and running tasks are rejected with an `AbortError`. */
  destroy(): void {
    const running = this.slots.map((slot) => slot.task);
    for (const slot of [...this.slots]) this.stop(slot);
    for (const task of [...running, ...this.queue.splice(0)]) {
      task?.settle({ error: abortError() });
    }
  }

  private drop(task: Task): void {
    const waiting = this.queue.indexOf(task);
    if (waiting !== -1) this.queue.splice(waiting, 1);
    const slot = this.slots.find((s) => s.task === task);
    if (slot) this.stop(slot);
  }

  private stop(slot: Slot): void {
    clearTimeout(slot.timer);
    slot.worker.stop();
    const index = this.slots.indexOf(slot);
    if (index !== -1) this.slots.splice(index, 1);
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (!slot.ready || slot.task) continue;
      const task = this.queue.shift();
      if (!task) return;
      this.start(slot, task);
    }
    // One worker being started for each task that waits, no more.
    const { max } = this.settings();
    let starting = this.slots.filter((slot) => !slot.ready).length;
    while (starting < this.queue.length && this.slots.length < max) {
      if (!this.open()) return;
      starting++;
    }
  }

  private open(): boolean {
    let worker: Connection;
    try {
      worker = connect(this.spawn());
    } catch (error) {
      this.unavailable(error);
      return false;
    }
    const slot: Slot = { worker, api: wrap<WorkerApi>(worker.endpoint), ready: false, task: null };
    this.slots.push(slot);
    const fail = (cause: unknown) => {
      if (!this.slots.includes(slot)) return;
      const { ready, task } = slot;
      this.stop(slot);
      if (!ready) return this.unavailable(cause);
      const message = 'The conversion worker stopped unexpectedly.';
      task?.settle({ error: new ImgAlchemyError('INTERNAL', message, { cause }) });
      this.pump();
    };
    worker.onFailure(fail);
    slot.timer = setTimeout(
      () => fail(new Error('The worker did not start in time.')),
      this.settings().startTimeoutMs ?? 30_000,
    );
    slot.api.init().then(() => {
      clearTimeout(slot.timer);
      slot.ready = true;
      this.pump();
      if (!slot.task) this.rest(slot);
    }, fail);
    return true;
  }

  /** No worker starts here: hands every waiting task back, unless one did start. */
  private unavailable(cause: unknown): void {
    if (this.slots.some((slot) => slot.ready)) return;
    for (const slot of [...this.slots]) this.stop(slot);
    const error = new WorkersUnavailableError('Workers cannot start here.', { cause });
    for (const task of this.queue.splice(0)) task.settle({ error });
  }

  private start(slot: Slot, task: Task): void {
    clearTimeout(slot.timer);
    slot.task = task;
    slot.worker.hold(true);
    const { job, onStep } = task;
    const { baseUrl, resolve } = this.wasm();
    const done = (end: Parameters<Task['settle']>[0]) => {
      if (slot.task !== task || !this.slots.includes(slot)) return;
      slot.task = null;
      task.settle(end);
      this.pump();
      if (!slot.task) this.rest(slot);
    };
    slot.api
      .run(
        transfer(job, transferables(job)),
        baseUrl,
        resolve && proxy(resolve),
        onStep && proxy(onStep),
      )
      .then(
        (response) => {
          if (response.ok) return done({ result: response.result });
          const { code, message } = response.error;
          done({ error: new ImgAlchemyError(code, message) });
        },
        (cause: unknown) => {
          const message = cause instanceof Error ? cause.message : String(cause);
          done({ error: new ImgAlchemyError('INTERNAL', message, { cause }) });
        },
      );
  }

  private rest(slot: Slot): void {
    clearTimeout(slot.timer);
    slot.timer = setTimeout(() => this.stop(slot), this.settings().idleTimeoutMs);
    slot.worker.hold(false);
    // Neither does the timer keep a Node process from ending.
    (slot.timer as { unref?: () => void }).unref?.();
  }
}
