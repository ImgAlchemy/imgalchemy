import type { Turn } from '../types.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/**
 * Cuts a box out of a picture once it is rotated by quarter turns, then flipped. Same result as
 * the canvas of the crop editor, for the frames of an animation.
 */
export function turnPixels(img: Pixels, { angle, flipX, flipY, box }: Turn): Pixels {
  const cos = Math.round(Math.cos((angle * Math.PI) / 180));
  const sin = Math.round(Math.sin((angle * Math.PI) / 180));
  const [w, h] = cos ? [img.width, img.height] : [img.height, img.width];
  const width = Math.min(w, Math.max(1, Math.round(box.w)));
  const height = Math.min(h, Math.max(1, Math.round(box.h)));
  const left = Math.min(w - width, Math.max(0, Math.round(box.x)));
  const top = Math.min(h - height, Math.max(0, Math.round(box.y)));
  const data = new Uint8ClampedArray(width * height * 4);
  let to = 0;
  for (let y = 0; y < height; y++) {
    const v = (top + y + 0.5 - h / 2) * (flipY ? -1 : 1);
    for (let x = 0; x < width; x++) {
      const u = (left + x + 0.5 - w / 2) * (flipX ? -1 : 1);
      const column = Math.floor(u * cos + v * sin + img.width / 2);
      const row = Math.floor(v * cos - u * sin + img.height / 2);
      const from = (row * img.width + column) * 4;
      data[to++] = img.data[from] ?? 0;
      data[to++] = img.data[from + 1] ?? 0;
      data[to++] = img.data[from + 2] ?? 0;
      data[to++] = img.data[from + 3] ?? 0;
    }
  }
  return { width, height, data };
}
