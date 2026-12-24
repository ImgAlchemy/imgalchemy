import { ownWasm, readAddress } from '#runtime/engine';

import { ImgAlchemyError } from '../errors.ts';

/** The WebAssembly files of the codecs, also copied to `dist/wasm/` to be self-hosted. */
export const WASM_ASSETS = [
  'avif_dec.wasm',
  'avif_enc.wasm',
  'jxl_dec.wasm',
  'mozjpeg_dec.wasm',
  'mozjpeg_enc.wasm',
  'squoosh_oxipng_bg.wasm',
  'squoosh_png_bg.wasm',
  'webp_dec.wasm',
  'webp_enc.wasm',
  'webp_enc_simd.wasm',
] as const;

export type WasmAsset = (typeof WASM_ASSETS)[number];

/** Gives the address of a file, or its bytes. */
export type WasmResolver = (
  asset: WasmAsset,
) => string | URL | BufferSource | Promise<string | URL | BufferSource>;

/** Where the files are: `resolve` first, then `baseUrl`, then the installed package. */
export interface WasmSettings {
  resolve?: WasmResolver;
  baseUrl?: string;
}

let settings: WasmSettings = {};

export function setWasmSettings(value: WasmSettings): void {
  settings = value;
}

async function download(url: string | URL, asset: WasmAsset): Promise<BufferSource> {
  return readAddress(url).catch((cause: unknown) => {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new ImgAlchemyError('INTERNAL', `Cannot load ${asset} from ${url}: ${reason}.`, {
      cause,
    });
  });
}

/** The compiled file, or undefined to let the codec use its `new URL(…, import.meta.url)`. */
async function locate(asset: WasmAsset): Promise<WebAssembly.Module | undefined> {
  const { resolve, baseUrl } = settings;
  let found: Awaited<ReturnType<WasmResolver>> | undefined;
  if (resolve) found = await resolve(asset);
  else if (baseUrl === undefined) found = await ownWasm(asset);
  else found = `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}${asset}`;
  if (found === undefined) return undefined;
  const isAddress = typeof found === 'string' || found instanceof URL;
  return WebAssembly.compile(
    isAddress ? await download(found as string | URL, asset) : (found as BufferSource),
  );
}

const ready = new Map<string, Promise<unknown>>();

/**
 * Prepares a codec once. `init` receives the compiled file when the application says where it is.
 * A failure (network) isn't remembered: the next conversion tries again.
 */
export function prepare<T>(
  codec: string,
  asset: WasmAsset,
  init: (module: WebAssembly.Module | undefined) => T | Promise<T>,
): Promise<T> {
  let pending = ready.get(codec) as Promise<T> | undefined;
  if (!pending) {
    pending = locate(asset).then(init);
    ready.set(codec, pending);
    pending.catch(() => ready.delete(codec));
  }
  return pending;
}
