import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { displayP3 } from '../../../imgalchemy/test/helpers.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { decodeCmykJpeg, readCmykProfile } from './cmyk.ts';
import { decodeTiff } from './tiff.ts';

const read = (name: string) => {
  const file = readFileSync(new URL(`../../../../fixtures/${name}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
};

const [W, H] = [64, 48];

/** The inks of the fixtures (fixtures/make/cmyk.py), from 0 to 1. */
const inksAt = (x: number, y: number) => [
  Math.round((255 * x) / (W - 1)) / 255,
  Math.round((255 * y) / (H - 1)) / 255,
  ((Math.floor(x / 8) * 36) % 256) / 255,
  (Math.floor(y / 12) * 60) / 255,
];

const TO_XYZ = [
  [0.4360747, 0.3850649, 0.1430804],
  [0.2225045, 0.7168786, 0.0606169],
  [0.0139322, 0.0971045, 0.7141733],
];
const TO_SRGB = [
  [3.1338561, -1.6168667, -0.4906146],
  [-0.9787684, 1.9161415, 0.033454],
  [0.0719453, -0.2289914, 1.4052427],
];
const times = (m: number[][], v: number[]) =>
  m.map((row) => row.reduce((sum, value, i) => sum + value * (v[i] ?? 0), 0));
const encode = (v: number) =>
  v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** The colors the profiles were built from: inks on paper, with a dot gain. */
function expected(inks: number[]): number[] {
  const [c = 0, m = 0, y = 0, k = 0] = inks.map((v) => v ** 0.8);
  const paper = 0.92 * (1 - 0.93 * k);
  const rgb = [
    (1 - 0.95 * c) * (1 - 0.15 * m) * (1 - 0.05 * y),
    (1 - 0.2 * c) * (1 - 0.95 * m) * (1 - 0.1 * y),
    (1 - 0.1 * c) * (1 - 0.25 * m) * (1 - 0.95 * y),
  ].map((v) => v * paper);
  return times(TO_SRGB, times(TO_XYZ, rgb)).map(encode);
}

/** Mean and largest gap between the decoded colors and the ones wanted. */
function gaps(pixels: Pixels | null, wanted: (inks: number[]) => number[]) {
  if (!pixels) throw new Error('not decoded');
  expect([pixels.width, pixels.height]).toEqual([W, H]);
  let sum = 0;
  let max = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const want = wanted(inksAt(x, y));
      for (let c = 0; c < 3; c++) {
        const gap = Math.abs((pixels.data[(y * W + x) * 4 + c] ?? 0) - (want[c] ?? 0));
        sum += gap;
        max = Math.max(max, gap);
      }
      expect(pixels.data[(y * W + x) * 4 + 3]).toBe(255);
    }
  }
  return { mean: sum / (W * H * 3), max };
}

describe('CMYK JPEG', () => {
  // The JPEG compression alone moves inks a little: hence not exactly 0.
  it('goes through an ICC v2 profile (lut16, Lab)', () => {
    const { mean, max } = gaps(decodeCmykJpeg(read('cmyk.jpg'), 1e8), expected);
    expect(mean).toBeLessThan(1);
    expect(max).toBeLessThanOrEqual(4);
  });

  it('goes through an ICC v4 profile (lutAtoB, XYZ)', () => {
    const { mean, max } = gaps(decodeCmykJpeg(read('cmyk-v4.jpg'), 1e8), expected);
    expect(mean).toBeLessThan(1);
    expect(max).toBeLessThanOrEqual(4);
  });

  it('uses the plain formula of browsers without a profile', () => {
    const plain = ([c = 0, m = 0, y = 0, k = 0]: number[]) =>
      [c, m, y].map((v) => 255 * (1 - v) * (1 - k));
    const { mean } = gaps(decodeCmykJpeg(read('cmyk-no-profile.jpg'), 1e8), plain);
    expect(mean).toBeLessThan(2);
  });

  it('reads CMYK profiles only, and whole ones', () => {
    const jpeg = new Uint8Array(read('cmyk.jpg'));
    const at = new TextDecoder('latin1').decode(jpeg).indexOf('ICC_PROFILE') + 14;
    const size = new DataView(jpeg.buffer, at).getUint32(0);
    const icc = jpeg.slice(at, at + size);
    expect(readCmykProfile(icc)).toBeTypeOf('function');
    expect(readCmykProfile(displayP3())).toBeNull();
    expect(readCmykProfile(icc.slice(0, 2000))).toBeNull();
    expect(readCmykProfile(icc.slice(0, 100))).toBeNull();
  });

  it('gives null for what jpeg-js cannot read', () => {
    expect(decodeCmykJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer, 1e8)).toBeNull();
    expect(decodeCmykJpeg(read('sunset.jpg').slice(0, 300), 1e8)).toBeNull();
  });
});

describe('CMYK TIFF', () => {
  it('goes through its profile', async () => {
    const { mean, max } = gaps(await decodeTiff(read('cmyk.tif'), 1e8), expected);
    expect(mean).toBeLessThan(1);
    expect(max).toBeLessThanOrEqual(3);
  });

  it('refuses inks compressed as JPEG, which would have wrong colors', async () => {
    const tiff = read('cmyk.tif');
    const view = new DataView(tiff);
    const directory = view.getUint32(4, true);
    for (let i = 0; i < view.getUint16(directory, true); i++) {
      const at = directory + 2 + i * 12;
      if (view.getUint16(at, true) === 259) view.setUint16(at + 8, 7, true);
    }
    await expect(decodeTiff(tiff, 1e8)).rejects.toMatchObject({ code: 'CORRUPT_FILE' });
  });
});
