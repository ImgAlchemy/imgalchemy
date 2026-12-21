import type { Pixels } from '../pipeline/pixels.ts';
import type { Rectangle } from '../pipeline/resize.ts';

/** Resizing without a canvas: Lanczos, on colors multiplied by their alpha. */

const LOBES = 3;

function lanczos(x: number): number {
  if (x === 0) return 1;
  if (Math.abs(x) >= LOBES) return 0;
  const p = Math.PI * x;
  return (LOBES * Math.sin(p) * Math.sin(p / LOBES)) / (p * p);
}

interface Share {
  /** First pixel read. */
  from: number;
  /** How much of each pixel, from this one on. Adds up to 1. */
  weights: Float32Array;
}

/** What each pixel of the output takes from the input, along one axis. */
function shares(start: number, length: number, limit: number, size: number): Share[] {
  const ratio = length / size;
  // Reduced, every pixel of the input counts; enlarged, the filter keeps its own width.
  const stretch = Math.max(1, ratio);
  const first = Math.max(0, Math.floor(start));
  const last = Math.min(limit, Math.ceil(start + length)) - 1;
  return Array.from({ length: size }, (_, i) => {
    const center = start + (i + 0.5) * ratio - 0.5;
    const from = Math.min(last, Math.max(first, Math.ceil(center - LOBES * stretch)));
    const to = Math.max(from, Math.min(last, Math.floor(center + LOBES * stretch)));
    const weights = new Float32Array(to - from + 1);
    let sum = 0;
    for (let j = 0; j < weights.length; j++) {
      sum += weights[j] = lanczos((from + j - center) / stretch);
    }
    for (let j = 0; j < weights.length; j++) weights[j] = (weights[j] ?? 0) / sum;
    return { from, weights };
  });
}

/** A part of the picture, at another size. */
export function scale(img: Pixels, [x, y, w, h]: Rectangle, width: number, height: number): Pixels {
  const columns = shares(x, w, img.width, width);
  const rows = shares(y, h, img.height, height);
  const top = Math.min(...rows.map((row) => row.from));
  const bottom = Math.max(...rows.map((row) => row.from + row.weights.length));
  const source = img.data;

  const wide = new Float32Array(width * (bottom - top) * 4);
  for (let row = top, to = 0; row < bottom; row++) {
    for (const { from, weights } of columns) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0, at = (row * img.width + from) * 4; j < weights.length; j++, at += 4) {
        const alpha = (source[at + 3] as number) * (weights[j] as number);
        r += (source[at] as number) * alpha;
        g += (source[at + 1] as number) * alpha;
        b += (source[at + 2] as number) * alpha;
        a += alpha;
      }
      wide[to++] = r;
      wide[to++] = g;
      wide[to++] = b;
      wide[to++] = a;
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const line = new Float32Array(width * 4);
  rows.forEach(({ from, weights }, row) => {
    line.fill(0);
    weights.forEach((weight, j) => {
      const start = (from - top + j) * width * 4;
      for (let i = 0; i < line.length; i++) {
        line[i] = (line[i] as number) + (wide[start + i] as number) * weight;
      }
    });
    for (let i = 0, to = row * width * 4; i < line.length; i += 4, to += 4) {
      const alpha = line[i + 3] as number;
      if (alpha <= 0) continue;
      data[to] = (line[i] as number) / alpha;
      data[to + 1] = (line[i + 1] as number) / alpha;
      data[to + 2] = (line[i + 2] as number) / alpha;
      data[to + 3] = alpha;
    }
  });
  return { data, width, height };
}
