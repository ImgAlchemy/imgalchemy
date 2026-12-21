import type { WasmSettings } from './codecs/wasm.ts';

export interface WorkerSettings {
  /** Workers at the same time. `auto`: one less than the cores, 4 at most. 0: none. */
  max?: 'auto' | number;
  /** An unused worker is stopped after this long. Default 30 seconds. */
  idleTimeoutMs?: number;
}

export interface Config {
  workers?: WorkerSettings;
  wasm?: WasmSettings;
}

let config: Config = {};

/**
 * Settings of every converter that doesn't have its own. Call it before the first conversion:
 * workers already started keep what they had.
 */
export function configure({ workers, wasm }: Config): void {
  config = { workers: { ...config.workers, ...workers }, wasm: { ...config.wasm, ...wasm } };
}

export const getConfig = (): Config => config;
