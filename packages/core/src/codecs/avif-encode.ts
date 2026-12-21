import type { EncodeOptions } from '@jsquash/avif/meta.js';

import { prepare } from './wasm.ts';

/**
 * Single-threaded AVIF encoder. We don't use `@jsquash/avif/encode`: it picks the pthreads
 * build (avif_enc_mt), whose worker imports itself back. Turbopack never finishes building
 * that circular worker graph, so `next build` hangs. The threaded build needs
 * crossOriginIsolated (COOP/COEP) anyway, which few sites enable.
 */
type AvifModule = {
  encode(
    data: BufferSource,
    width: number,
    height: number,
    options: EncodeOptions,
  ): Uint8Array | null;
};

async function load(wasm: WebAssembly.Module | undefined): Promise<AvifModule> {
  const [{ default: factory }, { initEmscriptenModule }] = await Promise.all([
    import('@jsquash/avif/codec/enc/avif_enc.js'),
    import('@jsquash/avif/utils.js'),
  ]);
  return initEmscriptenModule(factory, wasm) as Promise<AvifModule>;
}

export default async function encodeAvif(
  data: ImageData,
  options: Partial<EncodeOptions> = {},
): Promise<ArrayBuffer> {
  const { defaultOptions } = await import('@jsquash/avif/meta.js');
  const codec = await prepare('avif-encode', 'avif_enc.wasm', load);
  const output = codec.encode(new Uint8Array(data.data.buffer), data.width, data.height, {
    ...defaultOptions,
    ...options,
  });
  if (!output) throw new Error('AVIF encoding error.');
  return output.buffer as ArrayBuffer;
}
