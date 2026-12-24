import { readFile } from 'node:fs/promises';

import { type Psd, writePsdUint8Array } from 'ag-psd';
import { describe, expect, it } from 'vitest';

import { type Bytes, concat, fromAscii, u16, u32 } from '../metadata/bytes.ts';
import { readBlocks } from '../metadata/containers.ts';
import { decodePsd, toBytes } from './psd.ts';

const picture = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(at(i % width, Math.floor(i / width)), i * 4);
  return { width, height, data } as ImageData;
};

/** One layer over a composite, like Photoshop saves it. */
const layered = (composite: ImageData, hasRealMergedData: boolean) => {
  const psd: Psd = {
    width: composite.width,
    height: composite.height,
    imageData: composite,
    children: [{ name: 'Layer', imageData: picture(4, 4, () => [200, 0, 0, 255]) }],
    imageResources: {
      versionInfo: { hasRealMergedData, writerName: 'test', readerName: 'test', fileVersion: 1 },
    },
  };
  return writePsdUint8Array(psd).slice().buffer as ArrayBuffer;
};

/** Header, empty sections (or `resources`), then the composite, not compressed. */
const flat = (
  { channels, depth, mode }: { channels: number; depth: number; mode: number },
  pixels: Bytes,
  resources: Bytes = new Uint8Array(0),
  size = 2,
): Bytes =>
  concat(
    fromAscii('8BPS'),
    u16(1),
    new Uint8Array(6),
    u16(channels),
    u32(1),
    u32(size),
    u16(depth),
    u16(mode),
    u32(0),
    u32(resources.length),
    resources,
    u32(0),
    u16(0),
    pixels,
  );

describe('decodePsd', () => {
  it('reads the flattened image', async () => {
    const file = await readFile(new URL('../../../../fixtures/sunset.psd', import.meta.url));
    const { width, height, data } = await decodePsd(new Uint8Array(file).buffer, 1e8);
    expect([width, height, data.length]).toEqual([64, 48, 64 * 48 * 4]);
    // Gradient: red grows left to right.
    expect(data[0]).toBeLessThan(20);
    expect(data[63 * 4]).toBeGreaterThan(230);
    expect(data[3]).toBe(255);
  });

  it('keeps transparency', async () => {
    const composite = picture(4, 4, (x) => (x < 2 ? [0, 120, 0, 255] : [0, 0, 0, 0]));
    const { data } = await decodePsd(layered(composite, true), 1e8);
    expect([...data.slice(0, 4)]).toEqual([0, 120, 0, 255]);
    expect(data[3 * 4 + 3]).toBe(0);
  });

  it('refuses a file saved without its flattened image', async () => {
    const white = picture(4, 4, () => [255, 255, 255, 255]);
    await expect(decodePsd(layered(white, false), 1e8)).rejects.toMatchObject({
      code: 'NO_COMPOSITE',
    });
    // White, but real.
    expect((await decodePsd(layered(white, true), 1e8)).data[0]).toBe(255);
  });

  it('reads CMYK and 16 bits per channel', async () => {
    // Inks are stored inverted: 255 is none. First pixel: no ink; second: black only.
    const cmyk = flat(
      { channels: 4, depth: 8, mode: 4 },
      new Uint8Array([255, 255, 255, 255, 255, 255, 255, 0]),
    );
    const inks = (await decodePsd(cmyk.slice().buffer, 1e8)).data;
    expect(inks[0]).toBe(255);
    expect(inks[4]).toBeLessThan(60);

    const deep = flat(
      { channels: 3, depth: 16, mode: 3 },
      concat(...[0xffff, 0, 0x8080, 0, 0, 0xffff].map((v) => u16(v))),
    );
    expect([...(await decodePsd(deep.slice().buffer, 1e8)).data]).toEqual([
      255, 128, 0, 255, 0, 0, 255, 255,
    ]);
  });

  it('says why it cannot read a file', async () => {
    const lab = flat({ channels: 3, depth: 8, mode: 9 }, new Uint8Array(6));
    await expect(decodePsd(lab.slice().buffer, 1e8)).rejects.toMatchObject({ code: 'COLOR_MODE' });
    const huge = flat({ channels: 3, depth: 8, mode: 3 }, new Uint8Array(6), undefined, 30000);
    await expect(decodePsd(huge.slice().buffer, 1e4)).rejects.toMatchObject({
      code: 'TOO_MANY_PIXELS',
    });
    for (const length of [4, 30, 36]) {
      const cut = flat({ channels: 3, depth: 8, mode: 3 }, new Uint8Array(6)).slice(0, length);
      await expect(decodePsd(cut.buffer, 1e8)).rejects.toMatchObject({ code: 'CORRUPT_FILE' });
    }
  });
});

it('brings 32-bit linear light to 8-bit sRGB', () => {
  expect([...toBytes(new Float32Array([0, 0.2158605, 1, 0.5]))]).toEqual([0, 128, 255, 128]);
});

it('finds EXIF and XMP among the image resources', () => {
  const resource = (id: number, data: Bytes) =>
    concat(
      fromAscii('8BIM'),
      u16(id),
      u16(0),
      u32(data.length),
      data,
      new Uint8Array(data.length % 2),
    );
  const xmp = fromAscii('<x:xmpmeta/> ');
  const exif = fromAscii('II*\0');
  const file = flat(
    { channels: 3, depth: 8, mode: 3 },
    new Uint8Array(6),
    concat(resource(1005, new Uint8Array(3)), resource(1060, xmp), resource(1058, exif)),
  );
  expect(readBlocks(file, 'psd')).toEqual({ exif, xmp });
});
