import { readFile } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';

import type { Endpoint } from 'comlink';

import type { WasmAsset } from '../codecs/wasm.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import type { Picture } from '../types.ts';
import { portEndpoint } from './port.ts';

export { drawMark } from './mark.ts';
export { scale } from './scale.ts';

/**
 * What the engine needs from Node, in a worker or not: files are read from the disk, and pictures
 * are drawn by our own code. Browsers have their own version: engine-web.ts.
 */

// The codecs give their pixels in an `ImageData`, which Node doesn't have.
globalThis.ImageData ??= class {
  readonly colorSpace = 'srgb';
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
    if (typeof data === 'number') {
      // Only a size is given: (width, height).
      this.data = new Uint8ClampedArray(data * width * 4);
      this.width = data;
      this.height = width;
    } else {
      this.data = data;
      this.width = width;
      this.height = height ?? data.length / 4 / width;
    }
  }
} as unknown as typeof ImageData;

/** The other side of a worker. */
export function callerEndpoint(): Endpoint {
  if (!parentPort) throw new Error('serve() is for workers.');
  return portEndpoint(parentPort);
}

/** Apart from its use, for bundlers not to take the files that are found from it. */
const here = import.meta.url;

/** From the installed package. */
export const ownWasm = async (asset: WasmAsset): Promise<BufferSource | undefined> =>
  readFile(new URL(`./wasm/${asset}`, here));

export async function readAddress(address: string | URL): Promise<BufferSource> {
  const url = new URL(address);
  if (url.protocol === 'file:') return readFile(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}

export const toPixels = (picture: Picture): Pixels => picture as Pixels;

/** There is no codec in Node: always ours. */
export async function decodeNative(): Promise<ImageBitmap> {
  throw new Error('No image decoder in Node.');
}

export const encodeNative = async (): Promise<ArrayBuffer | null> => null;
