import { describe, expect, it } from 'vitest';

import { orient } from '../pipeline/orient.ts';
import { concat, fromAscii, u32 } from '../metadata/bytes.ts';
import { encodeBmp } from './bmp.ts';
import { orientationOf } from './orientation.ts';
import { decodeBmp, decodeIco } from './still.ts';

const picture = {
  width: 3,
  height: 2,
  data: new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90,
    255,
  ]),
};

/** A bitmap with a 40-byte header, as they are in BMP and ICO files. */
function dib(
  [width, height, depth, compression]: [number, number, number, number],
  ...rest: number[][]
): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(40));
  header.setUint32(0, 40, true);
  header.setInt32(4, width, true);
  header.setInt32(8, height, true);
  header.setUint16(12, 1, true);
  header.setUint16(14, depth, true);
  header.setUint32(16, compression, true);
  return new Uint8Array([...new Uint8Array(header.buffer), ...rest.flat()]);
}
function bmp(content: Uint8Array, pixelsAt: number) {
  const file = new Uint8Array(14 + content.length);
  file.set([0x42, 0x4d]);
  new DataView(file.buffer).setUint32(10, 14 + pixelsAt, true);
  file.set(content, 14);
  return file.buffer;
}

describe('decodeBmp', () => {
  it('reads what we write', async () => {
    expect(await decodeBmp(encodeBmp(picture).buffer)).toEqual(picture);
  });

  it('reads palettes, from the top down', async () => {
    const palette = [new Array(256).fill([9, 8, 7, 0]).flat()];
    palette[0]?.splice(4, 4, 3, 2, 1, 0);
    const file = bmp(dib([2, -2, 8, 0], ...palette, [1, 0, 0, 0], [0, 1, 0, 0]), 40 + 1024);
    const read = await decodeBmp(file);
    expect([...(read?.data ?? [])]).toEqual([
      1, 2, 3, 255, 7, 8, 9, 255, 7, 8, 9, 255, 1, 2, 3, 255,
    ]);
  });

  it('reads 16 bits with their masks', async () => {
    const masks = [0, 0xf8, 0, 0, 0xe0, 7, 0, 0, 0x1f, 0, 0, 0];
    const read = await decodeBmp(bmp(dib([1, 1, 16, 3], masks, [0, 0xf8, 0, 0]), 52));
    expect([...(read?.data ?? [])]).toEqual([255, 0, 0, 255]);
  });

  it('refuses damaged files', async () => {
    expect(await decodeBmp(encodeBmp(picture).buffer.slice(0, 60))).toBeNull();
    expect(await decodeBmp(bmp(dib([90000, 90000, 24, 0]), 40))).toBeNull();
    expect(await decodeBmp(new ArrayBuffer(4))).toBeNull();
  });
});

describe('decodeIco', () => {
  const ico = (content: Uint8Array) => {
    const head = new DataView(new ArrayBuffer(22));
    head.setUint16(2, 1, true);
    head.setUint16(4, 1, true);
    head.setUint8(6, 2);
    head.setUint8(7, 1);
    head.setUint32(14, content.length, true);
    head.setUint32(18, 22, true);
    return concat(new Uint8Array(head.buffer), content).buffer;
  };

  it('uses the mask when there is no alpha', async () => {
    const pixels = [1, 2, 3, 0, 4, 5, 6, 0];
    const read = await decodeIco(ico(dib([2, 2, 32, 0], pixels, [0b01000000, 0, 0, 0])));
    expect(read).toMatchObject({ width: 2, height: 1 });
    expect([...(read?.data ?? [])]).toEqual([3, 2, 1, 255, 6, 5, 4, 0]);
  });

  it('prefers the alpha channel', async () => {
    const pixels = [1, 2, 3, 128, 4, 5, 6, 255];
    const read = await decodeIco(ico(dib([2, 2, 32, 0], pixels, [0, 0, 0, 0])));
    expect([...(read?.data ?? [])]).toEqual([3, 2, 1, 128, 6, 5, 4, 255]);
  });
});

describe('orientationOf', () => {
  const box = (type: string, ...content: Uint8Array[]) => {
    const body = concat(...content);
    return concat(u32(body.length + 8), fromAscii(type), body);
  };
  const avif = (...properties: Uint8Array[]) =>
    concat(
      box('ftyp', fromAscii('avif')),
      box('meta', u32(0), box('iprp', box('ipco', ...properties))),
    );
  const turn = (value: number) => box('irot', new Uint8Array([value]));
  const mirror = (value: number) => box('imir', new Uint8Array([value]));

  it('reads the turns and mirrors of AVIF', () => {
    expect(orientationOf(avif(), 'avif')).toBe(1);
    expect(orientationOf(avif(turn(1)), 'avif')).toBe(8);
    expect(orientationOf(avif(turn(3)), 'avif')).toBe(6);
    expect(orientationOf(avif(mirror(1)), 'avif')).toBe(2);
    expect(orientationOf(avif(mirror(0)), 'avif')).toBe(4);
  });

  it('gives the same picture as turning to the left, then mirroring', () => {
    const left = orient(picture, 8);
    for (const [axis, flip] of [
      [0, 4],
      [1, 2],
    ] as const) {
      const both = orient(picture, orientationOf(avif(turn(1), mirror(axis)), 'avif'));
      expect(both).toEqual(orient(left, flip));
    }
  });

  it('gives up on damaged files', () => {
    expect(orientationOf(new Uint8Array(30), 'jpg')).toBe(1);
    expect(orientationOf(new Uint8Array(0), 'avif')).toBe(1);
  });
});
