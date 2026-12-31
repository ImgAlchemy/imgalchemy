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

/** The longer side given to an SVG that only has proportions. */
const SVG_SIDE = 1024;

/**
 * SVG can only be drawn on the page (no DOM in workers). It goes through an <img>, where scripts
 * never run and external resources are never loaded.
 */
export async function rasterizeSvg(file: Blob): Promise<ImageBitmap> {
  // An <img> only takes an SVG that says it is one.
  const type = 'image/svg+xml';
  const url = URL.createObjectURL(new Blob([file], { type }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let { naturalWidth: width, naturalHeight: height } = img;
    const root = new DOMParser().parseFromString(await file.text(), type).documentElement;
    const sides = ['width', 'height'].filter((side) =>
      /^\s*[+.\d][^%]*$/.test(root.getAttribute(side) ?? ''),
    );
    if (sides.length === 2) {
      return await createImageBitmap(img, { resizeWidth: width, resizeHeight: height });
    }
    const [, , boxWidth = 0, boxHeight = 0] = (root.getAttribute('viewBox') ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    // Browsers don't agree on the size of an SVG that only has a viewBox.
    if (!sides.length && boxWidth > 0 && boxHeight > 0) {
      const scale = SVG_SIDE / Math.max(boxWidth, boxHeight);
      width = Math.max(1, Math.round(boxWidth * scale));
      height = Math.max(1, Math.round(boxHeight * scale));
    }
    // Without both sides, createImageBitmap() draws nothing in Chromium: a canvas does.
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    context.drawImage(img, 0, 0, width, height);
    return canvas.transferToImageBitmap();
  } catch (cause) {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not draw this SVG file.', { cause });
  } finally {
    URL.revokeObjectURL(url);
  }
}
