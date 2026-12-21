import type { Area, HideSpec } from './areas.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/** Details left across the short side of an area, from the weakest to the strongest setting. */
const MOST_DETAILS = 10;
const FEWEST_DETAILS = 1.5;

/** Pixels that become one, for an area whose short side is `side` pixels. */
export function blockSize(side: number, strength: number): number {
  const s = (Math.min(100, Math.max(1, strength)) - 1) / 99;
  return Math.max(2, Math.ceil(side / (MOST_DETAILS + (FEWEST_DETAILS - MOST_DETAILS) * s)));
}

interface Grid {
  width: number;
  height: number;
  /** RGBA, colors multiplied by alpha. */
  data: Float32Array<ArrayBuffer>;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Averages of the blocks of a box: what lies between them is lost for good. */
function average(img: Pixels, box: Box, block: number): Grid {
  const width = Math.ceil(box.width / block);
  const height = Math.ceil(box.height / block);
  const data = new Float32Array(width * height * 4);
  const counts = new Uint32Array(width * height);
  for (let y = 0; y < box.height; y++) {
    const row = Math.floor(y / block) * width;
    let from = ((box.top + y) * img.width + box.left) * 4;
    for (let x = 0; x < box.width; x++, from += 4) {
      const cell = row + Math.floor(x / block);
      const alpha = img.data[from + 3] ?? 0;
      const to = cell * 4;
      data[to] = (data[to] ?? 0) + (img.data[from] ?? 0) * (alpha / 255);
      data[to + 1] = (data[to + 1] ?? 0) + (img.data[from + 1] ?? 0) * (alpha / 255);
      data[to + 2] = (data[to + 2] ?? 0) + (img.data[from + 2] ?? 0) * (alpha / 255);
      data[to + 3] = (data[to + 3] ?? 0) + alpha;
      counts[cell] = (counts[cell] ?? 0) + 1;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = (data[i] ?? 0) / (counts[i >> 2] || 1);
  return { width, height, data };
}

/** Each cell mixed with its neighbors (1 2 1), along rows then columns. */
function soften({ width, height, data }: Grid): Grid {
  const pass = (from: Float32Array, step: number, length: number, at: (i: number) => number) => {
    const out = new Float32Array(from.length);
    for (let cell = 0; cell < width * height; cell++) {
      const i = at(cell);
      const before = i > 0 ? cell - step : cell;
      const after = i < length - 1 ? cell + step : cell;
      for (let c = 0; c < 4; c++) {
        out[cell * 4 + c] =
          ((from[before * 4 + c] ?? 0) +
            2 * (from[cell * 4 + c] ?? 0) +
            (from[after * 4 + c] ?? 0)) /
          4;
      }
    }
    return out;
  };
  const rows = pass(data, 1, width, (cell) => cell % width);
  return { width, height, data: pass(rows, width, height, (cell) => Math.floor(cell / width)) };
}

/** Reads a grid at any point, between its cells too. */
function sample({ width, height, data }: Grid, x: number, y: number, out: number[]): void {
  const cx = Math.min(width - 1, Math.max(0, x));
  const cy = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  for (let c = 0; c < 4; c++) {
    const top =
      (data[(y0 * width + x0) * 4 + c] ?? 0) * (1 - fx) +
      (data[(y0 * width + x1) * 4 + c] ?? 0) * fx;
    const low =
      (data[(y1 * width + x0) * 4 + c] ?? 0) * (1 - fx) +
      (data[(y1 * width + x1) * 4 + c] ?? 0) * fx;
    out[c] = top * (1 - fy) + low * fy;
  }
}

/**
 * Hides areas of an image, in place. Only the pixels of an area are used to fill it, averaged in
 * blocks first, so what it showed can't be sharpened back; the rest of the image is untouched.
 */
export function hideAreas(img: Pixels, areas: readonly Area[], spec: HideSpec): Pixels {
  for (const area of areas) {
    // Whole pixels, outwards: no edge of what is hidden stays visible.
    const left = Math.max(0, Math.floor(area.x * img.width));
    const top = Math.max(0, Math.floor(area.y * img.height));
    const right = Math.min(img.width, Math.ceil((area.x + area.width) * img.width));
    const bottom = Math.min(img.height, Math.ceil((area.y + area.height) * img.height));
    const box: Box = { left, top, width: right - left, height: bottom - top };
    if (box.width <= 0 || box.height <= 0) continue;
    const block = blockSize(Math.min(box.width, box.height), spec.strength);
    const grid =
      spec.mode === 'cover'
        ? null
        : spec.mode === 'blur'
          ? soften(average(img, box, block))
          : average(img, box, block);
    const color = [0, 0, 0, 255];
    for (let y = 0; y < box.height; y++) {
      let to = ((top + y) * img.width + left) * 4;
      for (let x = 0; x < box.width; x++, to += 4) {
        if (grid && spec.mode === 'blur') {
          sample(grid, (x + 0.5) / block - 0.5, (y + 0.5) / block - 0.5, color);
        } else if (grid) {
          const cell = (Math.floor(y / block) * grid.width + Math.floor(x / block)) * 4;
          for (let c = 0; c < 4; c++) color[c] = grid.data[cell + c] ?? 0;
        }
        const alpha = color[3] ?? 0;
        const k = alpha > 0 ? 255 / alpha : 0;
        img.data[to] = (color[0] ?? 0) * k;
        img.data[to + 1] = (color[1] ?? 0) * k;
        img.data[to + 2] = (color[2] ?? 0) * k;
        img.data[to + 3] = alpha;
      }
    }
  }
  return img;
}
