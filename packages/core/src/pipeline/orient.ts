import type { Pixels } from './pixels.ts';

/** Pixels turned and mirrored as an EXIF orientation (1–8) says. */
export function orient(img: Pixels, orientation: number): Pixels {
  if (orientation < 2 || orientation > 8) return img;
  const { width: w, height: h } = img;
  const swap = orientation >= 5;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const from = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h);
  const data = new Uint8ClampedArray(w * h * 4);
  const to = new Uint32Array(data.buffer);
  // For each output pixel, where it comes from: start + x · stepX + y · stepY.
  const [start, stepX, stepY] = (
    {
      2: [w - 1, -1, w],
      3: [w * h - 1, -1, -w],
      4: [(h - 1) * w, 1, -w],
      5: [0, w, 1],
      6: [(h - 1) * w, -w, 1],
      7: [w * h - 1, -w, -1],
      8: [w - 1, w, -1],
    } as Record<number, [number, number, number]>
  )[orientation] as [number, number, number];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0, at = start + y * stepY; x < width; x++, at += stepX) to[i++] = from[at] ?? 0;
  }
  return { data, width, height };
}
