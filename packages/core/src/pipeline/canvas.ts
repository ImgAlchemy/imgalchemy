import { ImgAlchemyError } from '../errors.ts';
import type { Pixels } from './pixels.ts';

/** The only place that creates canvases: a runtime without `OffscreenCanvas` replaces this file. */

export function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ImgAlchemyError('INTERNAL', 'No 2D canvas context available.');
  return ctx;
}

export function canvasFor(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  return { canvas, ctx: context(canvas) };
}

/** A canvas showing the picture. */
export function toCanvas(img: Pixels): OffscreenCanvas {
  const { canvas, ctx } = canvasFor(img.width, img.height);
  ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return canvas;
}
