import { deflateSync, inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { editor } from '../edit/edit.ts';
import { readBlocks, writeBlocks } from '../metadata/containers.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { ApngWriter, readApng } from './apng.ts';
import { changedRect, crop } from './canvas.ts';
import { mayBeAnimated } from './detect.ts';
import { writeGif } from './gif-write.ts';
import { readGif } from './gif.ts';
import { encodeAnimation, openAnimation } from './index.ts';
import type { Animation, Bytes, DecodeStill, Frame } from './types.ts';
import { WebpWriter, readWebp } from './webp.ts';

type Color = [number, number, number, number];
const RED: Color = [255, 0, 0, 255];
const GREEN: Color = [0, 200, 0, 255];
const BLUE: Color = [0, 0, 255, 255];
const CLEAR: Color = [0, 0, 0, 0];

/** A picture whose color depends on the position. */
function picture(width: number, height: number, color: (x: number, y: number) => Color): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(color(x, y), (y * width + x) * 4);
  }
  return { data, width, height };
}

/** A square that moves over a background, one step per frame. */
const moving = (count: number, background: Color, delay = 100): Frame[] =>
  Array.from({ length: count }, (_, i) => ({
    ...picture(12, 8, (x, y) => (x >= i && x < i + 3 && y > 2 && y < 6 ? RED : background)),
    delay,
  }));

const stream = (frames: Frame[]) =>
  async function* () {
    yield* frames;
  };

const animationOf = (frames: Frame[], plays = 0): Animation => ({
  width: frames[0]?.width ?? 0,
  height: frames[0]?.height ?? 0,
  plays,
  delays: frames.map((f) => f.delay),
  frames: stream(frames),
});

const gif = async (frames: Frame[], plays = 0, colors = 256, dither = false) =>
  new Uint8Array(
    await writeGif(stream(frames), { total: 96 * frames.length, colors, dither, plays }),
  );

async function pictures(animation: Animation | null): Promise<number[][]> {
  const list: number[][] = [];
  if (animation) for await (const frame of animation.frames()) list.push([...frame.data]);
  return list;
}

const dataOf = (frames: Pixels[]) => frames.map((f) => [...f.data]);

describe('animated GIF', () => {
  it('gives back the same frames, delays and loop count', async () => {
    const frames = moving(6, GREEN);
    const read = readGif(await gif(frames, 3));
    expect(read).toMatchObject({ width: 12, height: 8, plays: 3 });
    expect(read?.delays).toEqual([100, 100, 100, 100, 100, 100]);
    expect(await pictures(read)).toEqual(dataOf(frames));
  });

  it('keeps pixels that turn transparent', async () => {
    const frames = moving(4, CLEAR);
    expect(await pictures(readGif(await gif(frames)))).toEqual(dataOf(frames));
  });

  it('reads "forever" and "once"', async () => {
    expect(readGif(await gif(moving(2, GREEN), 0))?.plays).toBe(0);
    expect(readGif(await gif(moving(2, GREEN), 1))?.plays).toBe(1);
  });

  it('spreads the rounding of delays, which GIF stores in hundredths of a second', async () => {
    const read = readGif(await gif(moving(6, GREEN, 33)));
    expect(read?.delays.reduce((a, b) => a + b, 0)).toBeCloseTo(6 * 33, -1);
  });

  it('decodes long codes: noise fills the LZW table several times', async () => {
    let seed = 7;
    const noise = () => (seed = (seed * 16_807) % 2_147_483_647) % 200;
    const frames = [0, 1].map(() => {
      const img = picture(160, 120, () => [noise(), 0, 0, 255]);
      return { ...img, delay: 50 };
    });
    expect(await pictures(readGif(await gif(frames)))).toEqual(dataOf(frames));
  });

  it('survives a cut-off file and refuses what is not an animated GIF', async () => {
    const bytes = await gif(moving(6, GREEN));
    const read = readGif(bytes.slice(0, bytes.length - 30));
    expect((await pictures(read)).length).toBeGreaterThanOrEqual(2);
    expect(readGif(await gif(moving(1, GREEN)))).toBeNull();
    expect(readGif(new Uint8Array(40))).toBeNull();
  });

  it('uses at most the chosen number of colors, dithered or not', async () => {
    const gradient = [0, 1].map((i) => ({
      ...picture(64, 8, (x) => [x * 4, i * 9, 255 - x * 4, 255]),
      delay: 100,
    }));
    for (const dither of [true, false]) {
      const bytes = await gif(gradient, 0, 8, dither);
      expect(2 ** (((bytes[10] ?? 0) & 7) + 1)).toBe(8);
      const colors = new Set<string>();
      for (const data of await pictures(readGif(bytes))) {
        for (let i = 0; i < data.length; i += 4) colors.add(data.slice(i, i + 3).join());
      }
      expect(colors.size).toBeLessThanOrEqual(8);
      expect(colors.size).toBeGreaterThan(3);
    }
  });
});

/** Still PNG files, RGBA and unfiltered, for tests. */
function pngOf(img: Pixels): ArrayBuffer {
  const raw = Buffer.alloc(img.height * (img.width * 4 + 1));
  for (let y = 0; y < img.height; y++) {
    raw.set(
      img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4),
      y * (img.width * 4 + 1) + 1,
    );
  }
  const part = (type: string, body: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr.set([8, 6], 8);
  const file = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', ihdr),
    part('IDAT', deflateSync(raw)),
    part('IEND', Buffer.alloc(0)),
  ]);
  return Uint8Array.from(file).buffer;
}

const decodePng: DecodeStill = async (file) => {
  const b = Buffer.from(file);
  const [width, height] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  const at = b.indexOf('IDAT');
  const raw = inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4)));
  return picture(width, height, (x, y) => {
    const i = y * (width * 4 + 1) + 1 + x * 4;
    return [...raw.subarray(i, i + 4)] as Color;
  });
};

/** Stands in for the WebP codec: the "pixels" are stored as they are in a VP8L chunk. */
const stillWebp = (img: Pixels): ArrayBuffer => {
  const body = Buffer.concat([Buffer.from([img.width, img.height]), Buffer.from(img.data)]);
  const head = Buffer.from('RIFF\0\0\0\0WEBPVP8L\0\0\0\0', 'latin1');
  head.writeUInt32LE(body.length, 16);
  return Uint8Array.from(Buffer.concat([head, body])).buffer;
};

const decodeWebp: DecodeStill = async (file) => {
  const body = file.subarray(file.indexOf(0x4c) + 5); // After "VP8L" and its size.
  const [width = 0, height = 0] = body;
  return { width, height, data: Uint8ClampedArray.from(body.subarray(2, 2 + width * height * 4)) };
};

/** Writes the frames with only what changed, at even positions, like the converter does. */
function write(
  writer: WebpWriter | ApngWriter,
  frames: Frame[],
  still: (i: Pixels) => ArrayBuffer,
) {
  let previous: Frame | null = null;
  for (const frame of frames) {
    const whole = { x: 0, y: 0, width: frame.width, height: frame.height };
    const r = (previous && changedRect(previous, frame)) ?? whole;
    const [x, y] = [r.x & ~1, r.y & ~1];
    const rect = { x, y, width: r.x + r.width - x, height: r.y + r.height - y };
    writer.add(still(crop(frame, rect)), rect, frame.delay);
    previous = frame;
  }
  return new Uint8Array(writer.finish(12, 8, 2));
}

describe.each([
  ['webp', () => new WebpWriter(), stillWebp, decodeWebp, readWebp],
  ['png', () => new ApngWriter(), pngOf, decodePng, readApng],
] as const)('animated %s', (format, writer, still, decode, read) => {
  it.each([
    ['opaque', GREEN],
    ['transparent', CLEAR],
  ] as const)('gives back the same frames (%s)', async (_, background) => {
    const frames = moving(5, background, 70);
    const bytes: Bytes = write(writer(), frames, still);
    expect(mayBeAnimated(bytes, format)).toBe(true);
    const animation = read(bytes, decode);
    expect(animation).toMatchObject({ width: 12, height: 8, plays: 2 });
    expect(animation?.delays).toEqual([70, 70, 70, 70, 70]);
    expect(await pictures(animation)).toEqual(dataOf(frames));
  });

  it('leaves still images alone', () => {
    const bytes = new Uint8Array(still(picture(4, 4, () => BLUE)));
    expect(mayBeAnimated(bytes, format)).toBe(false);
    expect(read(bytes, decode)).toBeNull();
    expect(openAnimation(bytes.slice(0, 18).buffer, format, decode)).toBeNull();
  });
});

describe('encodeAnimation', () => {
  const convert = async (frames: Frame[], options = {}) => {
    const result = await encodeAnimation(animationOf(frames), 'gif', options, 1_000_000);
    const read = readGif(new Uint8Array(result.output));
    return { result, read };
  };

  it('hides an area on every frame', async () => {
    const corner = { x: 0, y: 0, width: 0.5, height: 0.5 };
    const hide = { areas: [corner], spec: { mode: 'cover', strength: 1 } } as const;
    const { output } = await encodeAnimation(
      animationOf(moving(4, GREEN)),
      'gif',
      {},
      1_000_000,
      undefined,
      editor({ hide }),
    );
    const read = readGif(new Uint8Array(output));
    const shown = await pictures(read);
    expect(shown.length).toBeGreaterThan(0);
    for (const data of shown) expect([...data.slice(0, 4)]).toEqual([0, 0, 0, 255]);
  });

  it('changes the speed and the loop count', async () => {
    const { read } = await convert(moving(4, GREEN), { speed: '2', loop: '5' });
    expect(read?.plays).toBe(5);
    expect(read?.delays).toEqual([50, 50, 50, 50]);
    expect((await convert(moving(4, GREEN), { speed: '0.5' })).read?.delays[0]).toBe(200);
  });

  it('drops every other frame without changing how long it lasts', async () => {
    const frames = moving(5, GREEN);
    const { result, read } = await convert(frames, { dropFrames: true });
    expect(result.frames).toBe(3);
    expect(read?.delays).toEqual([200, 200, 100]);
    expect(await pictures(read)).toEqual(dataOf(frames.filter((_, i) => i % 2 === 0)));
  });

  it('merges frames that show the same thing', async () => {
    const [a, b] = moving(2, GREEN) as [Frame, Frame];
    const { result, read } = await convert([a, { ...a }, b]);
    expect(result.frames).toBe(2);
    expect(read?.delays).toEqual([200, 100]);
  });

  it('aims for a size with fewer colors, then fewer frames', async () => {
    // Few shades (steps of 32) and few colors to start from: choosing a palette stays quick.
    const colors = 32;
    const photo = Array.from({ length: 8 }, (_, i) => ({
      ...picture(20, 20, (x, y) => [
        (x * 6 + i * 20) & 0xe0,
        (y * 12) & 0xe0,
        ((x * y + i) * 16) & 0xe0,
        255,
      ]),
      delay: 100,
    }));
    const full = (await convert(photo, { colors })).result.output.byteLength;
    const fewer = (await convert(photo, { colors, maxBytes: Math.round(full * 0.8) })).result;
    expect(fewer.missed).toBe(false);
    expect(fewer.output.byteLength).toBeLessThanOrEqual(full * 0.8);
    expect(fewer.frames).toBe(8);
    const tight = (await convert(photo, { colors, maxBytes: Math.round(full * 0.4) })).result;
    expect(tight.missed).toBe(false);
    expect(tight.frames).toBeLessThan(8);
    expect((await convert(photo, { colors, maxBytes: 100 })).result.missed).toBe(true);
  });

  it('never makes a GIF larger than the original just to dither it', async () => {
    const photo = Array.from({ length: 3 }, (_, i) => ({
      ...picture(40, 40, (x, y) => [x * 6, y * 6, i * 30 + ((x + y) >> 1), 255]),
      delay: 100,
    }));
    const size = async (options: object, source?: number) =>
      (await encodeAnimation(animationOf(photo), 'gif', { colors: 32, ...options }, 1e6, source))
        .output.byteLength;
    const plain = await size({ dithering: false });
    expect(await size({})).toBeGreaterThan(plain);
    expect(await size({}, plain)).toBe(plain);
  });

  it('refuses an animation that is too large, before decoding anything', async () => {
    const huge: Animation = {
      width: 4000,
      height: 4000,
      plays: 0,
      delays: Array.from({ length: 200 }, () => 40),
      frames: () => {
        throw new Error('decoded');
      },
    };
    await expect(encodeAnimation(huge, 'gif', {}, 268_435_456)).rejects.toMatchObject({
      code: 'ANIMATION_TOO_LARGE',
    });
  });
});

describe('metadata of an animation', () => {
  it.each([
    ['webp', () => new WebpWriter(), stillWebp, decodeWebp, readWebp],
    ['png', () => new ApngWriter(), pngOf, decodePng, readApng],
  ] as const)(
    'is added to a %s without touching the frames',
    async (to, writer, still, decode, read) => {
      const frames = moving(3, GREEN, 70);
      const bytes: Bytes = write(writer(), frames, still);
      const xmp = new TextEncoder().encode('<x:xmpmeta/>');
      const tagged = writeBlocks(bytes, to, { exif: null, xmp }, { width: 12, height: 8 });
      expect(readBlocks(tagged, to).xmp).toEqual(xmp);
      expect(await pictures(read(tagged, decode))).toEqual(dataOf(frames));
    },
  );
});
