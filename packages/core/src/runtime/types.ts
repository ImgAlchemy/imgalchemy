import type { Endpoint } from 'comlink';

/** What is used of a `Worker` of `node:worker_threads`, whose types browsers don't have. */
export interface NodeWorker {
  postMessage(message: unknown, transfer?: never): void;
  on(event: string, listener: (value: unknown) => void): unknown;
  off(event: string, listener: (value: unknown) => void): unknown;
  ref(): void;
  unref(): void;
  terminate(): unknown;
}

export type StartedWorker = Worker | NodeWorker;

/** A worker, the same way in browsers and in Node. */
export interface Connection {
  endpoint: Endpoint;
  onFailure(fail: (cause: Error) => void): void;
  stop(): void;
  /** Whether the process has to wait for this worker before it ends. */
  hold(busy: boolean): void;
}
