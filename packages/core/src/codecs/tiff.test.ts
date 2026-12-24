import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { decodeTiff } from './tiff.ts';

const fixture = async (name: string) => {
  const buf = await readFile(new URL(`../../../../fixtures/${name}`, import.meta.url));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};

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
