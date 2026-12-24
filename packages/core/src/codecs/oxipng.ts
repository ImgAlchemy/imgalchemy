import type * as OxipngCodec from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';

import { prepare } from './wasm.ts';

/**
 * Single-threaded OxiPNG. We don't use `@jsquash/oxipng/optimise`: it can load the
 * wasm-bindgen-rayon build (pkg-parallel), whose worker helper spawns itself. Turbopack never
 * finishes building that circular worker graph, so `next build` hangs. Threads need
 * crossOriginIsolated (COOP/COEP) anyway, which few sites enable.
 */
type Oxipng = typeof OxipngCodec;

async function load(wasm: WebAssembly.Module | undefined): Promise<Oxipng> {
  const oxipng = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
  await oxipng.default(wasm);
  return oxipng;
}

export interface OxipngOptions {
  level: number;
  interlace: boolean;
  optimiseAlpha: boolean;
}

export default async function optimisePng(
  png: ArrayBuffer,
  { level, interlace, optimiseAlpha }: OxipngOptions,
): Promise<ArrayBuffer> {
  const { optimise } = await prepare('oxipng', 'squoosh_oxipng_bg.wasm', load);
  return optimise(new Uint8Array(png), level, interlace, optimiseAlpha).buffer as ArrayBuffer;
}
