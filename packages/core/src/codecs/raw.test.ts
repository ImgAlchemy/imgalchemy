import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import {
  cr2,
  cr3,
  dng,
  jpegHeader,
  nef,
  orf,
  raf,
  rw2,
  tiffFile,
} from '../../../../fixtures/raw-files.ts';
import type { Bytes } from '../metadata/bytes.ts';
import { selectMetadata } from '../metadata/index.ts';
import { findPreview, readJpegInfo } from './raw.ts';
import { orient } from '../pipeline/orient.ts';

const LARGE = jpegHeader(6000, 4000);
const SMALL = jpegHeader(160, 120);
const LOSSLESS = jpegHeader(6100, 4100, 0xc3);

const photo = async (): Promise<Bytes> =>
  new Uint8Array(await readFile(new URL('../../../../fixtures/photo-gps.jpg', import.meta.url)));

describe('findPreview', () => {
  it.each([
    ['NEF', nef(LARGE, SMALL, 6), 6],
    ['CR2', cr2(LARGE, LOSSLESS), 1],
    ['DNG', dng(LARGE, jpegHeader(8000, 6000)), 1],
    ['RW2', rw2(LARGE), 1],
    ['ORF', orf(LARGE), 8],
    ['RAF', raf(LARGE), 1],
    ['CR3', cr3(LARGE, 3), 3],
  ])('takes the largest JPEG of a %s, and the orientation', (_, file, orientation) => {
    const found = findPreview(file);
    expect(found?.jpeg).toEqual(LARGE);
    expect(found?.orientation).toBe(orientation);
  });

  it('never takes sensor data for a picture', () => {
    expect(findPreview(dng(null, jpegHeader(8000, 6000)))).toBeNull();
    expect(findPreview(cr2(LOSSLESS, LOSSLESS))).toBeNull();
  });

  it('leaves the orientation to a JPEG that has its own', async () => {
    const jpeg = await photo();
    expect(readJpegInfo(jpeg)).toMatchObject({ width: 64, height: 48 });
    const own = readJpegInfo(jpeg)?.orientation;
    expect(own).not.toBeNull();
    expect(findPreview(nef(jpeg, SMALL.slice(0, 10), 6))?.orientation).toBe(1);
  });

  it('survives damaged files', () => {
    const loop = tiffFile([(at) => ({ 0x014a: [at[0] ?? 0, 999_999] })], []);
    expect(findPreview(loop)).toBeNull();
    for (const file of [nef(LARGE, SMALL), cr3(LARGE), raf(LARGE), rw2(LARGE)]) {
      for (let length = 0; length < file.length; length += 13) {
        expect(() => findPreview(file.slice(0, length))).not.toThrow();
      }
    }
  });

  it('reads a large file quickly', () => {
    // Worst case: nothing is documented and 0xff bytes are everywhere.
    const noise = new Uint8Array(30_000_000).map((_, i) => (i * 2654435761) >>> 24);
    const file = tiffFile([() => ({ 0x0112: 1 })], [noise]);
    const before = performance.now();
    expect(findPreview(file)).toBeNull();
    expect(performance.now() - before).toBeLessThan(2000);
  });
});

describe('orient', () => {
  // a b c
  // d e f
  const image = () => ({
    data: new Uint8ClampedArray(new Uint32Array([1, 2, 3, 4, 5, 6]).buffer),
    width: 3,
    height: 2,
  });

  it.each([
    [1, 3, [1, 2, 3, 4, 5, 6]],
    [2, 3, [3, 2, 1, 6, 5, 4]],
    [3, 3, [6, 5, 4, 3, 2, 1]],
    [4, 3, [4, 5, 6, 1, 2, 3]],
    [5, 2, [1, 4, 2, 5, 3, 6]],
    [6, 2, [4, 1, 5, 2, 6, 3]],
    [7, 2, [6, 3, 5, 2, 4, 1]],
    [8, 2, [3, 6, 2, 5, 1, 4]],
  ])('applies orientation %i', (orientation, width, expected) => {
    const out = orient(image(), orientation);
    expect([out.width, out.height]).toEqual([width, 6 / width]);
    expect([...new Uint32Array(out.data.buffer)]).toEqual(expected);
  });
});

describe('metadata of a RAW file', () => {
  const kept = (file: Bytes) =>
    selectMetadata(
      file.slice().buffer,
      'raw',
      { keep: 'all', location: false },
      { width: 10, height: 10 },
    )?.kept;

  it('comes from the file itself', () => {
    expect(kept(nef(LARGE, SMALL))).toEqual(['date', 'camera']);
    expect(kept(cr3(LARGE))).toEqual(['date', 'camera']);
    expect(kept(orf(LARGE))).toEqual(['date', 'camera']);
  });

  it('comes from the embedded JPEG of a RAF', async () => {
    expect(kept(raf(await photo()))).toEqual(expect.arrayContaining(['date', 'camera']));
    expect(kept(raf(LARGE))).toBeUndefined();
  });
});
