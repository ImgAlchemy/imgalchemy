import { placeMark } from './place.ts';
import type { MarkLayout } from './settings.ts';

type Mark = ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

/** Halves a large mark until it is close to its final size: shrunk at once, it looks jagged. */
function shrink(mark: Mark, width: number): Mark {
  let current = mark;
  while (current.width > 2 * width && current.width > 2 && current.height > 2) {
    const next: OffscreenCanvas = new OffscreenCanvas(
      Math.ceil(current.width / 2),
      Math.ceil(current.height / 2),
    );
    const ctx = next.getContext('2d');
    if (!ctx) break;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, next.width, next.height);
    current = next;
  }
  return current;
}

/**
 * Draws a watermark over a canvas of this size, exactly as a conversion does: for a preview.
 * Browsers only.
 */
export function drawWatermark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  image: Mark,
  layout: MarkLayout,
): void {
  const placed = placeMark(width, height, image.width / image.height, layout);
  const picture = shrink(image, placed.width);
  ctx.save();
  ctx.globalAlpha = layout.opacity / 100;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const { x, y } of placed.centers) {
    ctx.setTransform(1, 0, 0, 1, x, y);
    ctx.rotate(placed.angle);
    ctx.drawImage(picture, -placed.width / 2, -placed.height / 2, placed.width, placed.height);
  }
  ctx.restore();
}
