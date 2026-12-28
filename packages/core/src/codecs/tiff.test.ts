import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { decodeTiff } from './tiff.ts';

const fixture = async (name: string) => {
  const buf = await readFile(new URL(`../../../../fixtures/${name}`, import.meta.url));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};

/** An uncompressed RGB file, one strip for each row (of each plane), from RGB samples. */
function rgbTiff(
  { width, height, samples }: { width: number; height: number; samples: number[] },
  { bits = 8, planar = false, orientation = 1 } = {},
): ArrayBuffer {
  const rows = planar ? 3 * height : height;
  const rowBytes = (width * (planar ? 1 : 3) * bits) / 8;
  const tags: [id: number, type: 3 | 4, values: number[]][] = [
    [256, 3, [width]],
    [257, 3, [height]],
    [258, 3, [bits, bits, bits]],
    [259, 3, [1]],
    [262, 3, [2]],
    [273, 4, Array.from({ length: rows }, (_, row) => 1024 + row * rowBytes)],
    [274, 3, [orientation]],
    [277, 3, [3]],
    [278, 3, [1]],
    [279, 4, Array.from({ length: rows }, () => rowBytes)],
    [284, 3, [planar ? 2 : 1]],
  ];
  const buffer = new ArrayBuffer(1024 + rows * rowBytes);
  const view = new DataView(buffer);
  view.setUint32(0, 0x49492a00);
  view.setUint32(4, 8, true);
  view.setUint16(8, tags.length, true);
  let free = 512;
  tags.forEach(([id, type, values], i) => {
    const at = 10 + i * 12;
    const size = type === 3 ? 2 : 4;
    view.setUint16(at, id, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, values.length, true);
    let to = at + 8;
    if (values.length * size > 4) {
      view.setUint32(to, free, true);
      to = free;
      free += values.length * size;
    }
    for (const [n, value] of values.entries()) {
      if (type === 3) view.setUint16(to + n * size, value, true);
      else view.setUint32(to + n * size, value, true);
    }
  });
  samples.forEach((sample, i) => {
    const at = planar ? (i % 3) * width * height + Math.floor(i / 3) : i;
    if (bits === 16) view.setUint16(1024 + at * 2, sample * 257, true);
    else view.setUint8(1024 + at, sample);
  });
  return buffer;
}

/** 3 × 2 pixels, all different. */
const PICTURE = { width: 3, height: 2, samples: Array.from({ length: 18 }, (_, i) => i * 14) };
/** The red of each pixel, row by row: enough to tell where it went. */
const reds = (data: Uint8ClampedArray) => Array.from(data).filter((_, i) => i % 4 === 0);

describe('decodeTiff', () => {
  it('decodes an uncompressed TIFF to RGBA', async () => {
    const { pixels, pages } = await decodeTiff(await fixture('sunset.tif'), 1e8);
    expect([pixels.width, pixels.height, pages]).toEqual([64, 48, 1]);
    expect(pixels.data).toHaveLength(64 * 48 * 4);
    // Gradient: red grows left to right (first pixel dark, last pixel of the row bright).
    expect(pixels.data[0]).toBeLessThan(20);
    expect(pixels.data[63 * 4]).toBeGreaterThan(230);
  });

  it('decodes LZW and counts the pages of a multi-page TIFF', async () => {
    expect((await decodeTiff(await fixture('sunset-lzw.tif'), 1e8)).pixels.width).toBe(64);
    expect((await decodeTiff(await fixture('two-pages.tif'), 1e8)).pages).toBe(2);
  });

  it.each([8, 16])('reads colors stored in separate planes, in %i bits', async (bits) => {
    const together = await decodeTiff(rgbTiff(PICTURE, { bits }), 1e8);
    const separate = await decodeTiff(rgbTiff(PICTURE, { bits, planar: true }), 1e8);
    expect(Array.from(together.pixels.data.subarray(0, 8))).toEqual([
      0, 14, 28, 255, 42, 56, 70, 255,
    ]);
    expect(separate).toEqual(together);
  });

  it('turns the picture as its orientation says', async () => {
    const decoded = async (orientation: number) =>
      (await decodeTiff(rgbTiff(PICTURE, { orientation }), 1e8)).pixels;
    const [a, b, c, d, e, f] = reds((await decoded(1)).data);
    const turned = await decoded(6);
    expect([turned.width, turned.height]).toEqual([2, 3]);
    expect(reds(turned.data)).toEqual([d, a, e, b, f, c]);
    expect(reds((await decoded(3)).data)).toEqual([f, e, d, c, b, a]);
  });

  it('refuses images over the pixel limit before decoding', async () => {
    await expect(decodeTiff(await fixture('sunset.tif'), 100)).rejects.toMatchObject({
      code: 'TOO_MANY_PIXELS',
    });
  });

  it('reports a damaged file', async () => {
    await expect(
      decodeTiff(new Uint8Array([0x49, 0x49, 0x2a, 0]).buffer, 1e8),
    ).rejects.toMatchObject({ code: 'CORRUPT_FILE' });
  });
});
