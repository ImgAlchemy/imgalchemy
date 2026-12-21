import { type WasmSettings, setWasmSettings } from '../codecs/wasm.ts';
import { runJob } from '../pipeline/run.ts';
import { type ImgAlchemyPlugin, type WorkerPlugin, decodersOf } from '../plugin.ts';
import type { Job, JobResult, Step } from '../types.ts';

/** Runs a job on the calling thread, where workers can't start or aren't wanted. */
export async function runInline(
  job: Job,
  plugins: readonly ImgAlchemyPlugin[],
  wasm: WasmSettings,
  onStep?: (step: Step) => void,
): Promise<JobResult> {
  setWasmSettings(wasm);
  const parts = await Promise.all(plugins.map((plugin) => plugin.worker?.()));
  const decoders = decodersOf(parts.filter((part): part is WorkerPlugin => part !== undefined));
  const { source } = job;
  if (source.kind !== 'pixels') return runJob(job, { decoders, onStep });
  // A worker gets a copy; here the pixels are the caller's own.
  const pixels = { ...source.pixels, data: source.pixels.data.slice() };
  return runJob({ ...job, source: { kind: 'pixels', pixels } }, { decoders, onStep });
}
