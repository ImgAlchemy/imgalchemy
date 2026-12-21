import type { Endpoint } from 'comlink';
import { type FormatId, getFormat } from '@imgalchemy/formats';

import type { WasmAsset } from '../codecs/wasm.ts';
import { placeMark } from '../edit/place.ts';
import type { MarkLayout } from '../edit/settings.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import type { Rectangle } from '../pipeline/resize.ts';
import type { Picture } from '../types.ts';
import { canvasFor, context, toCanvas } from './canvas.ts';

/** What the engine needs from a browser, in a worker or not. Node's version: engine-node.ts. */

/** The other side of a worker. */
export const callerEndpoint = (): Endpoint => self as Endpoint;

/** Undefined: codecs find their own file, with `new URL(…, import.meta.url)`. */
export const ownWasm = async (_asset: WasmAsset): Promise<BufferSource | undefined> => undefined;

export async function readAddress(url: string | URL): Promise<BufferSource> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}

export function toPixels(picture: Picture): Pixels {
  if ('data' in picture) return picture;
  const { ctx } = canvasFor(picture.width, picture.height);
  ctx.drawImage(picture, 0, 0);
  picture.close();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** The browser's own decoder: fast, and applies the EXIF orientation. */
export async function decodeNative(input: ArrayBuffer, from: FormatId): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([input], { type: getFormat(from).mime[0] ?? '' }), {
    // The canvas multiplies colors by alpha in any case, and Safari does it a second time to a
    // bitmap that isn't: semi-transparent pixels come out too light.
    premultiplyAlpha: 'premultiply',
    colorSpaceConversion: 'default',
  });
}

/**
 * The browser's own encoder. Returns null when it can't write this type (Safari silently
 * writes PNG instead of WebP, for instance), so the caller falls back to our wasm encoder.
 */
export async function encodeNative(
  img: Pixels,
  type: string,
  quality?: number,
): Promise<ArrayBuffer | null> {
  const blob = await toCanvas(img).convertToBlob(
    quality === undefined ? { type } : { type, quality: quality / 100 },
  );
  return blob.type === type ? blob.arrayBuffer() : null;
}

/** A part of the picture, at another size. */
export function scale(img: Pixels, [x, y, w, h]: Rectangle, width: number, height: number): Pixels {
  const { ctx } = canvasFor(width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(toCanvas(img), x, y, w, h, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/** Halves a large mark until it is close to its final size: shrunk at once, it looks jagged. */
function shrink(mark: ImageBitmap | OffscreenCanvas, width: number) {
  let current = mark;
  while (current.width > 2 * width && current.width > 2 && current.height > 2) {
    const { canvas: next, ctx }: ReturnType<typeof canvasFor> = canvasFor(
      Math.ceil(current.width / 2),
      Math.ceil(current.height / 2),
    );
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, next.width, next.height);
    current = next;
  }
  return current;
}

export function drawMark(img: Pixels, mark: Picture, layout: MarkLayout): Pixels {
  const ctx = context(toCanvas(img));
  const placed = placeMark(img.width, img.height, mark.width / mark.height, layout);
  const picture = shrink('data' in mark ? toCanvas(mark) : mark, placed.width);
  ctx.globalAlpha = layout.opacity / 100;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const { x, y } of placed.centers) {
    ctx.setTransform(1, 0, 0, 1, x, y);
    ctx.rotate(placed.angle);
    ctx.drawImage(picture, -placed.width / 2, -placed.height / 2, placed.width, placed.height);
  }
  return ctx.getImageData(0, 0, img.width, img.height);
}
