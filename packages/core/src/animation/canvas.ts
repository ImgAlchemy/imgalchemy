import type { Pixels } from '../pipeline/pixels.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const blank = (width: number, height: number): Pixels => ({
  data: new Uint8ClampedArray(width * height * 4),
  width,
  height,
});

export const copy = (img: Pixels): Pixels => ({ ...img, data: img.data.slice() });

/** The part of `rect` that is inside the picture. */
function clip(canvas: Pixels, rect: Rect): Rect {
  const x = Math.min(canvas.width, Math.max(0, rect.x));
  const y = Math.min(canvas.height, Math.max(0, rect.y));
  return {
    x,
    y,
    width: Math.max(0, Math.min(canvas.width, rect.x + rect.width) - x),
    height: Math.max(0, Math.min(canvas.height, rect.y + rect.height) - y),
  };
}

export function clear(canvas: Pixels, rect: Rect): void {
  const { x, y, width, height } = clip(canvas, rect);
  for (let row = y; row < y + height; row++) {
    const at = (row * canvas.width + x) * 4;
    canvas.data.fill(0, at, at + width * 4);
  }
}

/** Draws `img` at (x, y): replacing the pixels below, or over them (`blend`). */
export function draw(canvas: Pixels, img: Pixels, x: number, y: number, blend: boolean): void {
  const part = clip(canvas, { x, y, width: img.width, height: img.height });
  const to = canvas.data;
  const from = img.data;
  for (let row = 0; row < part.height; row++) {
    let t = ((part.y + row) * canvas.width + part.x) * 4;
    let f = row * img.width * 4;
    if (!blend) {
      to.set(from.subarray(f, f + part.width * 4), t);
      continue;
    }
    for (let i = 0; i < part.width; i++, t += 4, f += 4) {
      const alpha = from[f + 3] ?? 0;
      if (alpha === 0) continue;
      const below = to[t + 3] ?? 0;
      if (alpha === 255 || below === 0) {
        to[t] = from[f] ?? 0;
        to[t + 1] = from[f + 1] ?? 0;
        to[t + 2] = from[f + 2] ?? 0;
        to[t + 3] = alpha;
        continue;
      }
      const under = (below * (255 - alpha)) / 255;
      const total = alpha + under;
      for (let c = 0; c < 3; c++) {
        to[t + c] = ((from[f + c] ?? 0) * alpha + (to[t + c] ?? 0) * under) / total;
      }
      to[t + 3] = total;
    }
  }
}

/** The smallest rectangle holding every pixel that differs; null when the pictures are the same. */
export function changedRect(before: Pixels, after: Pixels): Rect | null {
  const { width, height } = after;
  const a = new Uint32Array(before.data.buffer, before.data.byteOffset, width * height);
  const b = new Uint32Array(after.data.buffer, after.data.byteOffset, width * height);
  let top = 0;
  while (top < height && sameRow(a, b, top, width)) top++;
  if (top === height) return null;
  let bottom = height - 1;
  while (sameRow(a, b, bottom, width)) bottom--;
  let left = width;
  let right = -1;
  for (let y = top; y <= bottom; y++) {
    const row = y * width;
    for (let x = 0; x < left; x++) if (a[row + x] !== b[row + x]) left = x;
    for (let x = width - 1; x > right; x--) if (a[row + x] !== b[row + x]) right = x;
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function sameRow(a: Uint32Array, b: Uint32Array, y: number, width: number): boolean {
  for (let i = y * width, end = i + width; i < end; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function crop(img: Pixels, rect: Rect): Pixels {
  const out = blank(rect.width, rect.height);
  for (let row = 0; row < rect.height; row++) {
    const at = ((rect.y + row) * img.width + rect.x) * 4;
    out.data.set(img.data.subarray(at, at + rect.width * 4), row * rect.width * 4);
  }
  return out;
}
