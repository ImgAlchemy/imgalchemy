import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { checkTiff, decodeTiff } from './tiff.ts';

const fixture = async (name: string) => {
  const buf = await readFile(new URL(`../../../../fixtures/${name}`, import.meta.url));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};

/** An uncompressed file, RGB or CMYK (4 samples a pixel, 5 with opacity), one strip a row. */
function rgbTiff(
  { width, height, samples }: { width: number; height: number; samples: number[] },
  { bits = 8, planar = false, orientation = 1 } = {},
): ArrayBuffer {
  const colors = samples.length / (width * height);
  const rows = planar ? colors * height : height;
  const rowBytes = (width * (planar ? 1 : colors) * bits) / 8;
  const tags: [id: number, type: 3 | 4, values: number[]][] = [
    [256, 3, [width]],
    [257, 3, [height]],
    [258, 3, Array.from({ length: colors }, () => bits)],
    [259, 3, [1]],
    [262, 3, [colors > 3 ? 5 : 2]],
    [273, 4, Array.from({ length: rows }, (_, row) => 1024 + row * rowBytes)],
    [274, 3, [orientation]],
    [277, 3, [colors]],
    [278, 3, [1]],
    [279, 4, Array.from({ length: rows }, () => rowBytes)],
    [284, 3, [planar ? 2 : 1]],
    ...(colors > 4 ? [[338, 3, [2]] as [number, 3, number[]]] : []),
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
    const at = planar ? (i % colors) * width * height + Math.floor(i / colors) : i;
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
    const pixels = await decodeTiff(await fixture('sunset.tif'), 1e8);
    expect([pixels.width, pixels.height]).toEqual([64, 48]);
    expect(pixels.data).toHaveLength(64 * 48 * 4);
    // Gradient: red grows left to right (first pixel dark, last pixel of the row bright).
    expect(pixels.data[0]).toBeLessThan(20);
    expect(pixels.data[63 * 4]).toBeGreaterThan(230);
  });

  it('decodes LZW', async () => {
    expect((await decodeTiff(await fixture('sunset-lzw.tif'), 1e8)).width).toBe(64);
  });

  it.each([8, 16])('reads colors stored in separate planes, in %i bits', async (bits) => {
    const together = await decodeTiff(rgbTiff(PICTURE, { bits }), 1e8);
    const separate = await decodeTiff(rgbTiff(PICTURE, { bits, planar: true }), 1e8);
    expect(Array.from(together.data.subarray(0, 8))).toEqual([0, 14, 28, 255, 42, 56, 70, 255]);
    expect(separate).toEqual(together);
  });

  it.each([
    [8, false],
    [8, true],
    [16, false],
    [16, true],
  ])('reads CMYK without a profile, in %i bits, separate planes: %s', async (bits, planar) => {
    // Paper, cyan, black, half magenta under half black, then the same with opacities.
    const inks = [0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 0, 128, 0, 128];
    const colors = [255, 255, 255, 255, 0, 255, 255, 255, 0, 0, 0, 255, 127, 63, 127, 255];
    const picture = { width: 2, height: 2, samples: inks };
    const { data } = await decodeTiff(rgbTiff(picture, { bits, planar }), 1e8);
    expect(Array.from(data)).toEqual(colors);

    const samples = inks.flatMap((ink, i) => (i % 4 === 3 ? [ink, i] : [ink]));
    const seen = await decodeTiff(rgbTiff({ ...picture, samples }, { bits, planar }), 1e8);
    expect(Array.from(seen.data)).toEqual(colors.map((v, i) => (i % 4 === 3 ? i : v)));
  });

  it('turns the picture as its orientation says', async () => {
    const decoded = async (orientation: number) =>
      await decodeTiff(rgbTiff(PICTURE, { orientation }), 1e8);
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

describe('checkTiff', () => {
  it('counts the pages', async () => {
    expect(checkTiff(await fixture('sunset.tif'))).toBe(1);
    expect(checkTiff(await fixture('two-pages.tif'), 2)).toBe(2);
    expect(() => checkTiff(rgbTiff(PICTURE), 2)).toThrow('1 page');
  });

  it('never takes a file cut anywhere for a whole one', async () => {
    const file = await fixture('two-pages.tif');
    const readAll = (cut: ArrayBuffer) => {
      const pages = checkTiff(cut);
      for (let page = 2; page <= pages; page++) checkTiff(cut, page);
    };
    expect(() => readAll(file)).not.toThrow();
    for (let length = 0; length < file.byteLength; length++) {
      expect(() => readAll(file.slice(0, length)), `${length} bytes`).toThrow('cut short');
    }
  });

  it('accepts an uncompressed strip said to be larger than it is', () => {
    const file = rgbTiff(PICTURE);
    // The size of the last strip, the last value written before the pixels.
    const view = new DataView(file);
    const at = Array.from({ length: 256 }, (_, i) => i * 2).findLast(
      (i) => view.getUint32(512 + i, true) === 9,
    );
    view.setUint32(512 + (at ?? 0), 900, true);
    expect(checkTiff(file)).toBe(1);
    expect(() => checkTiff(file.slice(0, -1))).toThrow('cut short');
  });

  it('refuses pages that lead back to each other', () => {
    const file = rgbTiff(PICTURE);
    const view = new DataView(file);
    view.setUint32(10 + view.getUint16(8, true) * 12, 8, true);
    expect(() => checkTiff(file)).toThrow('circles');
  });
});
