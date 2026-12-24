import { placeMark } from '../edit/place.ts';
import type { MarkLayout } from '../edit/settings.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import type { Picture } from '../types.ts';
import { scale } from './scale.ts';

/** Draws a mark without a canvas: brought to its size, then turned and laid over, in place. */
export function drawMark(img: Pixels, picture: Picture, layout: MarkLayout): Pixels {
  const mark = picture as Pixels;
  const {
    width: w,
    height: h,
    ...placed
  } = placeMark(img.width, img.height, mark.width / mark.height, layout);
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  const small = scale(mark, [0, 0, mark.width, mark.height], width, height);
  const cos = Math.cos(placed.angle);
  const sin = Math.sin(placed.angle);
  const halfW = (Math.abs(width * cos) + Math.abs(height * sin)) / 2 + 1;
  const halfH = (Math.abs(width * sin) + Math.abs(height * cos)) / 2 + 1;
  const color = new Float64Array(4);
  for (const { x, y } of placed.centers) {
    const right = Math.min(img.width, Math.ceil(x + halfW));
    const bottom = Math.min(img.height, Math.ceil(y + halfH));
    for (let row = Math.max(0, Math.floor(y - halfH)); row < bottom; row++) {
      for (let column = Math.max(0, Math.floor(x - halfW)); column < right; column++) {
        const dx = column + 0.5 - x;
        const dy = row + 0.5 - y;
        sample(small, dx * cos + dy * sin + width / 2, dy * cos - dx * sin + height / 2, color);
        const alpha = ((color[3] as number) * layout.opacity) / 100;
        if (alpha <= 0) continue;
        blend(img.data, (row * img.width + column) * 4, color, alpha);
      }
    }
  }
  return img;
}

/** The color at a point, between pixels too, and the alpha from 0 to 1. Nothing outside. */
function sample({ data, width, height }: Pixels, x: number, y: number, out: Float64Array): void {
  const left = Math.floor(x - 0.5);
  const top = Math.floor(y - 0.5);
  out.fill(0);
  for (let row = top; row <= top + 1; row++) {
    if (row < 0 || row >= height) continue;
    for (let column = left; column <= left + 1; column++) {
      if (column < 0 || column >= width) continue;
      const at = (row * width + column) * 4;
      const near = (1 - Math.abs(x - 0.5 - column)) * (1 - Math.abs(y - 0.5 - row));
      const alpha = ((data[at + 3] as number) / 255) * near;
      for (let c = 0; c < 3; c++) out[c] = (out[c] as number) + (data[at + c] as number) * alpha;
      out[3] = (out[3] as number) + alpha;
    }
  }
  const alpha = out[3] as number;
  if (alpha > 0) for (let c = 0; c < 3; c++) out[c] = (out[c] as number) / alpha;
}

function blend(to: Uint8ClampedArray, at: number, color: Float64Array, alpha: number): void {
  const below = ((to[at + 3] as number) / 255) * (1 - alpha);
  const total = alpha + below;
  for (let c = 0; c < 3; c++) {
    to[at + c] = ((color[c] as number) * alpha + (to[at + c] as number) * below) / total;
  }
  to[at + 3] = total * 255;
}
