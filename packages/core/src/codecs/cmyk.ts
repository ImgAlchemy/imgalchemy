import { type Bytes, ascii, viewOf } from '../metadata/bytes.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { TO_SRGB, iccOfJpeg, readCurve } from './color.ts';
import JpegImage from './jpeg-decoder.js';

/**
 * JPEG and TIFF files for printing, in CMYK. Browsers don't agree on them: Chrome applies their profile,
 * Firefox ignores it, Safari uses one of macOS's. Here, the same colors everywhere: the inks (of a
 * JPEG, read with jpeg-js) are brought to sRGB through the file's own profile, as LittleCMS would do.
 * Without a profile, the plain formula of Chrome and Firefox.
 */

type Curve = (value: number) => number;

/** Inks (0 to 1, in this order: C, M, Y, K) to colors of the profile's connection space. */
type Transform = (inks: readonly number[]) => [number, number, number];

/** D50 white, which the connection space of profiles is in. */
const WHITE = [0.9642, 1, 0.8249] as const;

/** Lab or XYZ of the connection space to XYZ. */
function toXyz(lab: boolean, [a, b, c]: readonly number[]): [number, number, number] {
  if (!lab) return [a ?? 0, b ?? 0, c ?? 0];
  const fy = ((a ?? 0) + 16) / 116;
  const fx = fy + (b ?? 0) / 500;
  const fz = fy - (c ?? 0) / 200;
  const f = (t: number) => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  return [WHITE[0] * f(fx), WHITE[1] * f(fy), WHITE[2] * f(fz)];
}

/** Values of a table between corners: the inputs are in 0 to 1. */
function lookup(
  table: (index: number) => number,
  grid: readonly number[],
  outputs: number,
  inputs: readonly number[],
): number[] {
  const n = grid.length;
  const low: number[] = [];
  const part: number[] = [];
  for (let d = 0; d < n; d++) {
    const g = (grid[d] ?? 2) - 1;
    const place = Math.min(Math.max(inputs[d] ?? 0, 0), 1) * g;
    const l = Math.min(g - 1, Math.floor(place));
    low.push(Math.max(0, l));
    part.push(g === 0 ? 0 : place - Math.max(0, l));
  }
  const result = new Array<number>(outputs).fill(0);
  // Every corner of the cell, weighted: 16 of them for 4 inks.
  for (let corner = 0; corner < 1 << n; corner++) {
    let weight = 1;
    let index = 0;
    for (let d = 0; d < n; d++) {
      const up = (corner >> (n - 1 - d)) & 1;
      weight *= up ? (part[d] ?? 0) : 1 - (part[d] ?? 0);
      index = index * (grid[d] ?? 1) + Math.min((low[d] ?? 0) + up, (grid[d] ?? 1) - 1);
    }
    if (weight === 0) continue;
    for (let o = 0; o < outputs; o++)
      result[o] = (result[o] ?? 0) + weight * table(index * outputs + o);
  }
  return result;
}

/** Values from 0 to 1 to Lab, or to XYZ written as 1.15 fixed-point numbers. */
function pcsValues(lab: boolean, a: number, b: number, c: number): [number, number, number] {
  if (lab) return [a * 100, b * 255 - 128, c * 255 - 128];
  const xyz = 65535 / 32768;
  return [a * xyz, b * xyz, c * xyz];
}

/** A table of values between 0 and 1, read with `read(i)`, as a curve. */
function tableCurve(count: number, read: (i: number) => number): Curve {
  return (v) => {
    const place = Math.min(Math.max(v, 0), 1) * (count - 1);
    const low = Math.min(count - 2, Math.floor(place));
    const a = read(low);
    return a + (read(low + 1) - a) * (place - low);
  };
}

/** lut8 and lut16 (ICC v2): input curves, a grid, output curves. */
function readLut(icc: Bytes, at: number, wide: boolean, lab: boolean): Transform | null {
  const view = viewOf(icc);
  const inputs = icc[at + 8] ?? 0;
  const outputs = icc[at + 9] ?? 0;
  const points = icc[at + 10] ?? 0;
  if (inputs !== 4 || outputs !== 3 || points < 2) return null;
  const size = wide ? 2 : 1;
  const max = wide ? 65535 : 255;
  const inCount = wide ? view.getUint16(at + 48) : 256;
  const outCount = wide ? view.getUint16(at + 50) : 256;
  if (inCount < 2 || outCount < 2) return null;
  const read = (offset: number) => (wide ? view.getUint16(offset) : (icc[offset] ?? 0)) / max;
  const tables = at + (wide ? 52 : 48);
  const grid = tables + inputs * inCount * size;
  const outTables = grid + points ** inputs * outputs * size;
  if (outTables + outputs * outCount * size > icc.length) return null;
  const inCurves = Array.from({ length: inputs }, (_, c) =>
    tableCurve(inCount, (i) => read(tables + (c * inCount + i) * size)),
  );
  const outCurves = Array.from({ length: outputs }, (_, c) =>
    tableCurve(outCount, (i) => read(outTables + (c * outCount + i) * size)),
  );
  const sides = new Array<number>(inputs).fill(points);
  // Lab in lut16 is the old encoding, where 0xff00 is 100.
  const scale = wide && lab ? 65535 / 65280 : 1;
  return (inks) => {
    const v = lookup(
      (i) => read(grid + i * size),
      sides,
      outputs,
      inks.map((x, c) => inCurves[c]?.(x) ?? x),
    );
    const [a = 0, b = 0, c = 0] = v.map((x, o) => (outCurves[o]?.(x) ?? x) * scale);
    return pcsValues(lab, a, b, c);
  };
}

/** Curves one after the other, each padded to 4 bytes. */
function readCurves(icc: Bytes, at: number, count: number): Curve[] | null {
  const view = viewOf(icc);
  const curves: Curve[] = [];
  for (let i = 0; i < count; i++) {
    const curve = readCurve(icc, at);
    if (!curve) return null;
    curves.push(curve);
    const type = ascii(icc, at, 4);
    const length =
      type === 'curv'
        ? 12 + view.getUint32(at + 8) * 2
        : 12 + ([1, 3, 4, 5, 7][view.getUint16(at + 8)] ?? 0) * 4;
    at += Math.ceil(length / 4) * 4;
  }
  return curves;
}

/** lutAtoB (ICC v4): curves A, a grid, curves M, a matrix, curves B. */
function readLutAtoB(icc: Bytes, at: number, lab: boolean): Transform | null {
  const view = viewOf(icc);
  const inputs = icc[at + 8] ?? 0;
  const outputs = icc[at + 9] ?? 0;
  if (inputs !== 4 || outputs !== 3) return null;
  const offset = (n: number) => view.getUint32(at + n);
  const [bAt = 0, matrixAt = 0, mAt = 0, gridAt = 0, aAt = 0] = [12, 16, 20, 24, 28].map(offset);
  if (!gridAt || !aAt || !bAt) return null;
  const aCurves = readCurves(icc, at + aAt, inputs);
  const bCurves = readCurves(icc, at + bAt, outputs);
  const mCurves = mAt ? readCurves(icc, at + mAt, outputs) : null;
  if (!aCurves || !bCurves || (mAt && !mCurves)) return null;
  const sides = Array.from({ length: inputs }, (_, d) => icc[at + gridAt + d] ?? 0);
  const size = icc[at + gridAt + 16] ?? 0;
  const data = at + gridAt + 20;
  const count = sides.reduce((p, s) => p * s, 1) * outputs;
  if (sides.some((s) => s < 2) || ![1, 2].includes(size) || data + count * size > icc.length) {
    return null;
  }
  const read = (i: number) =>
    size === 2 ? view.getUint16(data + i * 2) / 65535 : (icc[data + i] ?? 0) / 255;
  const fixed = (n: number) => view.getInt32(at + matrixAt + n * 4) / 65536;
  const matrix = matrixAt ? Array.from({ length: 12 }, (_, n) => fixed(n)) : null;
  return (inks) => {
    let v = lookup(
      read,
      sides,
      outputs,
      inks.map((x, c) => aCurves[c]?.(x) ?? x),
    );
    if (mCurves) v = v.map((x, o) => mCurves[o]?.(x) ?? x);
    if (matrix) {
      const [r = 0, g = 0, b = 0] = v;
      v = [0, 1, 2].map(
        (o) =>
          (matrix[o * 3] ?? 0) * r +
          (matrix[o * 3 + 1] ?? 0) * g +
          (matrix[o * 3 + 2] ?? 0) * b +
          (matrix[9 + o] ?? 0),
      );
    }
    const [a = 0, b = 0, c = 0] = v.map((x, o) => bCurves[o]?.(x) ?? x);
    return pcsValues(lab, a, b, c);
  };
}

/** The way a CMYK profile goes to the connection space (perceptual intent), or null. */
export function readCmykProfile(
  icc: Bytes,
): ((inks: readonly number[]) => [number, number, number]) | null {
  if (icc.length < 132 || ascii(icc, 16, 4) !== 'CMYK') return null;
  const pcs = ascii(icc, 20, 4);
  if (pcs !== 'Lab ' && pcs !== 'XYZ ') return null;
  const lab = pcs === 'Lab ';
  const view = viewOf(icc);
  for (let i = 0, count = view.getUint32(128); i < count && i < 100; i++) {
    if (ascii(icc, 132 + i * 12, 4) !== 'A2B0') continue;
    const at = view.getUint32(136 + i * 12);
    const type = ascii(icc, at, 4);
    const transform =
      type === 'mft2'
        ? readLut(icc, at, true, lab)
        : type === 'mft1'
          ? readLut(icc, at, false, lab)
          : type === 'mAB '
            ? readLutAtoB(icc, at, lab)
            : null;
    return transform && ((inks) => toXyz(lab, transform(inks)));
  }
  return null;
}

/** Nodes of the table that the pixels go through, along each ink. */
const NODES = 17;

/** Inks to sRGB bytes (as numbers with decimals), on a grid of NODES⁴ points. */
function buildGrid(toPcs: (inks: readonly number[]) => [number, number, number]): Float32Array {
  const grid = new Float32Array(NODES ** 4 * 3);
  const encode = (v: number) =>
    v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  let at = 0;
  for (let c = 0; c < NODES; c++) {
    for (let m = 0; m < NODES; m++) {
      for (let y = 0; y < NODES; y++) {
        for (let k = 0; k < NODES; k++) {
          const [x = 0, yy = 0, z = 0] = toPcs([c, m, y, k].map((v) => v / (NODES - 1)));
          for (const row of TO_SRGB) grid[at++] = encode(row[0] * x + row[1] * yy + row[2] * z);
        }
      }
    }
  }
  return grid;
}

/** Pixels from inks: in the grid, between the 16 nodes around each color. */
function throughGrid(inks: Uint8Array, grid: Float32Array, data: Uint8ClampedArray): void {
  const scale = (NODES - 1) / 255;
  const strides = [NODES ** 3 * 3, NODES ** 2 * 3, NODES * 3, 3];
  const low = [0, 0, 0, 0];
  const part = [0, 0, 0, 0];
  for (let i = 0, o = 0; i < inks.length; i += 4, o += 4) {
    for (let d = 0; d < 4; d++) {
      const place = (inks[i + d] ?? 0) * scale;
      const l = Math.min(NODES - 2, Math.floor(place));
      low[d] = l;
      part[d] = place - l;
    }
    const base =
      (low[0] ?? 0) * (strides[0] ?? 0) +
      (low[1] ?? 0) * (strides[1] ?? 0) +
      (low[2] ?? 0) * (strides[2] ?? 0) +
      (low[3] ?? 0) * (strides[3] ?? 0);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let corner = 0; corner < 16; corner++) {
      let weight = 1;
      let at = base;
      for (let d = 0; d < 4; d++) {
        const up = (corner >> (3 - d)) & 1;
        weight *= up ? (part[d] ?? 0) : 1 - (part[d] ?? 0);
        if (up) at += strides[d] ?? 0;
      }
      if (weight === 0) continue;
      r += weight * (grid[at] ?? 0);
      g += weight * (grid[at + 1] ?? 0);
      b += weight * (grid[at + 2] ?? 0);
    }
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  }
}

/** With no profile: what Chrome and Firefox do. */
function plain(inks: Uint8Array, data: Uint8ClampedArray): void {
  for (let i = 0; i < inks.length; i += 4) {
    const white = 255 - (inks[i + 3] ?? 0);
    data[i] = ((255 - (inks[i] ?? 0)) * white) / 255;
    data[i + 1] = ((255 - (inks[i + 1] ?? 0)) * white) / 255;
    data[i + 2] = ((255 - (inks[i + 2] ?? 0)) * white) / 255;
    data[i + 3] = 255;
  }
}

/** Pixels from inks (C, M, Y, K, a byte each), through the file's profile when it is one for CMYK. */
export function inksToPixels(
  inks: Uint8Array,
  { width, height }: { width: number; height: number },
  icc?: Bytes | null,
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  const profile = icc && readCmykProfile(icc);
  if (profile) throughGrid(inks, buildGrid(profile), data);
  else plain(inks, data);
  return { data, width, height };
}

/** A JPEG in CMYK (4 components), not yet turned as its EXIF says. Null: one jpeg-js can't read. */
export function decodeCmykJpeg(input: ArrayBuffer, maxPixels: number): Pixels | null {
  const file = new Uint8Array(input);
  const jpeg = new JpegImage();
  jpeg.opts = { tolerantDecoding: true, maxResolutionInMP: maxPixels / 1e6 };
  JpegImage.resetMaxMemoryUsage(maxPixels * 8);
  try {
    jpeg.parse(file);
    const { width, height } = jpeg;
    const inks = jpeg.getData(width, height);
    if (inks.length !== width * height * 4) return null;
    return inksToPixels(inks, { width, height }, iccOfJpeg(file));
  } catch {
    return null;
  }
}
