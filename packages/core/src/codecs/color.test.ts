import { describe, expect, it } from 'vitest';

import { concat, fromAscii, u16, u32 } from '../metadata/bytes.ts';
import { displayP3 } from '../../../imgalchemy/test/helpers.ts';
import { applyProfile, readProfile, toSrgb } from './color.ts';

const pixel = (...data: number[]) => ({ width: 1, height: 1, data: new Uint8ClampedArray(data) });
const P3 = [215, 93, 47, 255];

async function deflate(data: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const box = (type: string, ...content: Uint8Array[]) => {
  const body = concat(...content);
  return concat(u32(body.length + 8), fromAscii(type), body);
};
const heif = (colr: Uint8Array) => box('meta', u32(0), box('iprp', box('ipco', box('colr', colr))));

describe('toSrgb', () => {
  it('finds the profile of each format', async () => {
    const icc = displayP3();
    const half = 200;
    const part = (n: number, data: Uint8Array) => {
      const body = concat(fromAscii('ICC_PROFILE\0'), Uint8Array.of(n, 2), data);
      return concat(Uint8Array.of(0xff, 0xe2), u16(body.length + 2), body);
    };
    const iccp = concat(fromAscii('P3\0\0'), await deflate(icc));
    const files = {
      // In two parts, the second one first.
      jpg: concat(
        Uint8Array.of(0xff, 0xd8),
        part(2, icc.subarray(half)),
        part(1, icc.subarray(0, half)),
      ),
      png: concat(new Uint8Array(8), u32(iccp.length), fromAscii('iCCP'), iccp, u32(0)),
      webp: concat(fromAscii('RIFF'), u32(0), fromAscii('WEBPICCP'), u32(icc.length, true), icc),
      heic: heif(concat(fromAscii('prof'), icc)),
      avif: heif(concat(fromAscii('nclx'), u16(12), u16(13), u16(1), Uint8Array.of(0x80))),
      psd: concat(
        new Uint8Array(26),
        u32(0),
        u32(icc.length + 12),
        fromAscii('8BIM'),
        u16(1039),
        u16(0),
        u32(icc.length),
        icc,
      ),
      tiff: concat(
        fromAscii('MM'),
        u16(42),
        u32(8),
        u16(1),
        u16(0x8773),
        u16(7),
        u32(icc.length),
        u32(26),
        u32(0),
        icc,
      ),
    } as const;
    for (const [from, file] of Object.entries(files)) {
      const img = await toSrgb(
        pixel(200, 100, 60, 255),
        file.slice().buffer,
        from as keyof typeof files,
      );
      [...img.data].forEach((v, i) =>
        expect(Math.abs(v - (P3[i] ?? 0)), `${from} ${img.data}`).toBeLessThanOrEqual(1),
      );
    }
  });

  it('leaves the colors alone without a profile that it can read', async () => {
    const cmyk = displayP3();
    cmyk.set(fromAscii('CMYK'), 16);
    for (const file of [
      heif(concat(fromAscii('prof'), cmyk)),
      heif(concat(fromAscii('prof'), displayP3().subarray(0, 180))),
      heif(concat(fromAscii('nclx'), u16(1), u16(13), u16(1))),
      new Uint8Array(3),
    ]) {
      const img = await toSrgb(pixel(200, 100, 60, 90), file.slice().buffer, 'heic');
      expect([...img.data]).toEqual([200, 100, 60, 90]);
    }
  });
});

describe('applyProfile', () => {
  it('keeps grays and transparency', () => {
    const profile = readProfile(displayP3());
    if (!profile) throw new Error('No profile.');
    for (const gray of [0, 3, 20, 128, 254, 255]) {
      const { data } = pixel(gray, gray, gray, 77);
      applyProfile(data, profile);
      for (const value of data.subarray(0, 3))
        expect(Math.abs(value - gray)).toBeLessThanOrEqual(1);
      expect(data[3]).toBe(77);
    }
  });
});
