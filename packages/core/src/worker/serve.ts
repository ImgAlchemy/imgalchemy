import { expose, transfer } from 'comlink';

import { type WasmResolver, setWasmSettings } from '../codecs/wasm.ts';
import { type ErrorData, toErrorData } from '../errors.ts';
import { runJob } from '../pipeline/run.ts';
import { type WorkerPlugin, decodersOf } from '../plugin.ts';
import type { Job, JobResult, Step } from '../types.ts';

export type { Decoder, Decoders, WorkerPlugin } from '../plugin.ts';
export { ImgAlchemyError } from '../errors.ts';

/** Errors come back as values: Comlink only keeps the message of an Error. */
export type JobResponse = { ok: true; result: JobResult } | { ok: false; error: ErrorData };

function createApi(plugins: readonly WorkerPlugin[]) {
  const decoders = decodersOf(plugins);
  return {
    /** Answers once the worker is ready. */
    init(baseUrl?: string, resolve?: WasmResolver): void {
      setWasmSettings({ baseUrl, resolve });
    },
    async run(job: Job, onStep?: (step: Step) => void): Promise<JobResponse> {
      try {
        const result = await runJob(job, {
          decoders,
          // Waited for, so that the steps arrive in order and before the result.
          onStep: onStep && (async (step) => onStep(step)),
        });
        const { output } = result;
        const buffer = output instanceof ArrayBuffer ? output : output.data.buffer;
        return transfer({ ok: true, result }, [buffer]);
      } catch (error) {
        return { ok: false, error: toErrorData(error) };
      }
    },
  };
}

export type WorkerApi = ReturnType<typeof createApi>;

/** Makes the current worker a conversion worker. Call it once, at the top of a worker file. */
export function serve({ plugins = [] }: { plugins?: readonly WorkerPlugin[] } = {}): void {
  expose(createApi(plugins));
}
