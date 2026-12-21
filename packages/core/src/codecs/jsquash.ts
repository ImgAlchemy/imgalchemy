import type { EncodeOptions as JpegOptions } from '@jsquash/jpeg/meta.js';
import type { EncodeOptions as WebpOptions } from '@jsquash/webp/meta.js';
import { simd } from 'wasm-feature-detect';

import type { Pixels } from '../pipeline/pixels.ts';
import { prepare } from './wasm.ts';

/**
 * The jSquash codecs, each imported on first use only: a JPG to PNG conversion never downloads
 * the AVIF encoder. AVIF and OxiPNG encoding are in avif-encode.ts and oxipng.ts.
 */

/** Every `init` accepts a compiled module, which the types of some packages leave out. */
type Init = (module: WebAssembly.Module) => Promise<unknown>;

const start = (init: unknown) => (module: WebAssembly.Module | undefined) =>
  module ? (init as Init)(module).then(() => undefined) : undefined;

export async function decodeJpeg(input: ArrayBuffer): Promise<ImageData> {
  const { default: decode, init } = await import('@jsquash/jpeg/decode.js');
  await prepare('jpeg-decode', 'mozjpeg_dec.wasm', start(init));
  return decode(input);
}

export async function encodeJpeg(img: Pixels, options: Partial<JpegOptions>): Promise<ArrayBuffer> {
  const { default: encode, init } = await import('@jsquash/jpeg/encode.js');
  await prepare('jpeg-encode', 'mozjpeg_enc.wasm', start(init));
  return encode(img as ImageData, options);
}

export async function decodePng(input: ArrayBuffer): Promise<ImageData> {
  const { default: decode, init } = await import('@jsquash/png/decode.js');
  await prepare('png-decode', 'squoosh_png_bg.wasm', start(init));
  return decode(input);
}

export async function encodePng(img: Pixels): Promise<ArrayBuffer> {
  const { default: encode, init } = await import('@jsquash/png/encode.js');
  await prepare('png-encode', 'squoosh_png_bg.wasm', start(init));
  return encode(img as ImageData);
}

export async function decodeWebp(input: ArrayBuffer): Promise<ImageData> {
  const { default: decode, init } = await import('@jsquash/webp/decode.js');
  await prepare('webp-decode', 'webp_dec.wasm', start(init));
  return decode(input);
}

export async function encodeWebp(img: Pixels, options: Partial<WebpOptions>): Promise<ArrayBuffer> {
  const { default: encode, init } = await import('@jsquash/webp/encode.js');
  // The package picks the SIMD build under the same condition.
  const asset = (await simd()) ? 'webp_enc_simd.wasm' : 'webp_enc.wasm';
  await prepare('webp-encode', asset, start(init));
  return encode(img as ImageData, options);
}

export async function decodeAvif(input: ArrayBuffer): Promise<ImageData | null> {
  const { default: decode, init } = await import('@jsquash/avif/decode.js');
  await prepare('avif-decode', 'avif_dec.wasm', start(init));
  return decode(input);
}

/** Decoder only (about 300 KB gzipped): the encoder is too heavy for a browser. */
export async function decodeJxl(input: ArrayBuffer): Promise<ImageData> {
  const { default: decode, init } = await import('@jsquash/jxl/decode.js');
  await prepare('jxl-decode', 'jxl_dec.wasm', start(init));
  return decode(input);
}
