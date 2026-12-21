import { ImgAlchemyError } from '../errors.ts';
import type { Picture } from '../types.ts';
import type { Connection, StartedWorker } from './types.ts';

/** What the calling side needs from a browser. Node has its own version: page-node.ts. */

export const READS_SVG = true;

export const canStartWorkers = (): boolean => typeof Worker !== 'undefined';

/** Literal `new Worker(new URL(…, import.meta.url))`: how bundlers find the file. */
export const defaultWorker = (): Worker =>
  new Worker(new URL('./default-worker.js', import.meta.url), {
    type: 'module',
    name: 'imgalchemy',
  });

export function connect(started: StartedWorker): Connection {
  const worker = started as Worker;
  return {
    endpoint: worker,
    onFailure: (fail) =>
      worker.addEventListener('error', (event) => {
        event.preventDefault();
        fail(new Error(event.message || 'The worker script failed to load.'));
      }),
    stop: () => worker.terminate(),
    // A page doesn't wait for its workers to end.
    hold: () => undefined,
  };
}

/** What relative addresses start from. */
export const baseAddress = (): string => document.baseURI;

/** A picture that can go to a worker. The one it is given stays usable. */
export async function toPicture(source: Picture | CanvasImageSource): Promise<Picture> {
  if (!('data' in source)) return createImageBitmap(source as ImageBitmapSource);
  const { width, height } = source;
  return createImageBitmap(new ImageData(new Uint8ClampedArray(source.data), width, height));
}

/** The browser's own decoder on the page, when it reads this file. */
export const openBitmap = (file: Blob): Promise<ImageBitmap | null> =>
  createImageBitmap(file).catch(() => null);

export const imageData = ({ data, width, height }: ImageData | Pixelated): ImageData =>
  new ImageData(data, width, height);

type Pixelated = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

/**
 * SVG can only be drawn on the page (no DOM in workers). It goes through an <img>, where scripts
 * never run and external resources are never loaded.
 */
export async function rasterizeSvg(file: Blob): Promise<ImageBitmap> {
  // An <img> only takes an SVG that says it is one.
  const url = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    // SVGs without intrinsic size get a sensible default width.
    const width = img.naturalWidth || 1024;
    const height = img.naturalHeight || Math.round(width * 0.75);
    return await createImageBitmap(img, { resizeWidth: width, resizeHeight: height });
  } catch (cause) {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not draw this SVG file.', { cause });
  } finally {
    URL.revokeObjectURL(url);
  }
}
