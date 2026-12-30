import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type Converter,
  type ConverterOptions,
  createConverter,
  isImgAlchemyError,
  pdf,
} from '../dist/index.js';
import * as tools from '../dist/tools.js';
import { createConverter as createCoreConverter } from '@imgalchemy/core';
import {
  INPUTS,
  IN_NODE,
  colorAt,
  convert,
  decode,
  displayP3,
  encode,
  expectGradient,
  fixture,
  gradient,
  readBack,
} from './helpers.ts';

const made: Converter[] = [];
/** Says when workers don't start, which nothing else shows. */
const warn = vi.spyOn(console, 'warn');
function make(options?: ConverterOptions): Converter {
  const converter = createConverter(options);
  made.push(converter);
  return converter;
}
afterEach(() => {
  const warnings = warn.mock.calls.splice(0);
  vi.unstubAllGlobals();
  for (const converter of made.splice(0)) converter.destroy();
  expect(warnings).toEqual([]);
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: unknown) => (isImgAlchemyError(error) ? error.code : (error as Error).name),
  );

/** Number of a property of a HEIF file (AVIF, HEIC), from 1: its place in the list. */
function propertyIndex(file: Uint8Array<ArrayBuffer>, type: string): number {
  const text = new TextDecoder('latin1').decode(file);
  const at = text.indexOf(type);
  let index = 1;
  for (let box = text.indexOf('ipco') + 4; box + 4 < at; index++) {
    box += new DataView(file.buffer).getUint32(box);
  }
  return index;
}

/** An AVIF file whose color property, which readers do without, becomes another one. */
function withProperty(avif: Uint8Array<ArrayBuffer>, type: string, value: number): Blob {
  const file = avif.slice();
  const text = new TextDecoder('latin1').decode(file);
  const at = text.indexOf('colr');
  const index = propertyIndex(file, 'colr');
  file.set(new TextEncoder().encode(type), at);
  file.fill(0, at + 4, at + 15).set([value], at + 4);
  // The item has to say that it can't be shown without this property.
  const links = text.indexOf('ipma') + 4 + 4 + 4 + 2;
  for (let i = 1; i <= (file[links] ?? 0); i++) {
    if (((file[links + i] ?? 0) & 0x7f) === index) file[links + i] = 0x80 | index;
  }
  return new Blob([file]);
}

describe('convert', () => {
  it('goes by the content, not by the name', async () => {
    const photo = new File([await fixture('sunset.jpg')], 'photo.png', { type: 'image/png' });
    const steps: string[] = [];
    const result = await convert(photo, 'webp', {
      metadata: 'keep-safe',
      onProgress: (step) => steps.push(step),
    });
    expect(result).toMatchObject({ format: 'webp', mime: 'image/webp', width: 64, height: 48 });
    expect(steps).toEqual(['read', 'decode', 'encode', 'metadata']);
  });

  it('crops the original, then resizes', async () => {
    const file = await encode(gradient(200, 100), 'png');
    const right = await convert(file, 'png', {
      transform: { crop: { x: 100, y: 0, width: 100, height: 100 } },
      resize: { width: 50 },
    });
    expect([right.width, right.height]).toEqual([50, 50]);
    const [red = 0] = colorAt(await readBack(right), 0.1, 0.5);
    expect(red).toBeGreaterThan(120);
    const turned = await convert(file, 'png', { transform: { rotate: 90 } });
    expect([turned.width, turned.height]).toEqual([100, 200]);
    // The left side of the original is now on top.
    const [top = 0] = colorAt(await readBack(turned), 0.5, 0.05);
    expect(top).toBeLessThan(30);
  });

  it('hides areas and draws a watermark, which can serve again', async () => {
    const file = await encode(gradient(), 'png');
    const white = { data: new Uint8ClampedArray(20 * 20 * 4).fill(255), width: 20, height: 20 };
    const image = IN_NODE
      ? white
      : await createImageBitmap(new ImageData(white.data, white.width, white.height));
    const options = {
      hide: { areas: [{ x: 0, y: 0, width: 0.25, height: 0.25 }], mode: 'cover' },
      watermark: { image, place: 'bottomRight', size: 25, margin: 0, opacity: 100 },
    } as const;
    for (let i = 0; i < 2; i++) {
      const pixels = await readBack(await convert(file, 'png', options));
      expect(colorAt(pixels, 0.1, 0.1)).toEqual([0, 0, 0, 255]);
      expect(colorAt(pixels, 0.9, 0.9)).toEqual([255, 255, 255, 255]);
    }
  });

  it.skipIf(IN_NODE)('shows a watermark and hidden areas as they will be', async () => {
    const file = await encode(gradient(), 'png');
    const image = await createImageBitmap(new ImageData(gradient(20, 10).data, 20, 10));
    const areas = [{ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }];
    const layout = { ...tools.DEFAULT_MARK, place: 'tiled', rotation: 30 } as const;
    const made = await readBack(
      await convert(file, 'png', {
        hide: { areas, ...tools.DEFAULT_HIDE },
        watermark: { image, ...layout },
      }),
    );
    const preview = gradient();
    tools.hideAreas(preview, areas, tools.DEFAULT_HIDE);
    const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No canvas.');
    ctx.putImageData(preview, 0, 0);
    tools.drawWatermark(ctx, 64, 48, image, layout);
    const shown = ctx.getImageData(0, 0, 64, 48).data;
    expect(shown.every((value, i) => Math.abs(value - (made.data[i] ?? 0)) <= 2)).toBe(true);
  });

  it('joins the PDF files it made', async () => {
    const page = async (name: string) =>
      new Uint8Array(await (await convert(await fixture(name), 'pdf')).blob.arrayBuffer());
    const files = [await page('sunset.jpg'), await page('sunset.bmp')];
    const merged = tools.mergePdfs(files);
    if (!merged) throw new Error('Not joined.');
    const { info } = await decode(merged as Uint8Array<ArrayBuffer>, { page: 2 });
    expect(info.pages).toBe(2);
    expect(tools.mergePdfs([new TextEncoder().encode('%PDF-1.7')])).toBeNull();
  });

  it('refuses a watermark whose pixels are not RGBA', async () => {
    const image = { data: new Uint8Array(12), width: 2, height: 2 };
    expect(await code(convert(await fixture('sunset.jpg'), 'png', { watermark: { image } }))).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('turns AVIF files as they say, the same way everywhere', async () => {
    const corner = async (blob: Blob) => {
      const { pixels } = await decode(blob);
      const [red = 0, green = 0] = colorAt(pixels, 0.05, 0.05);
      return [pixels.width, pixels.height, red > 128, green > 128];
    };
    const file = new Uint8Array(await (await encode(gradient(), 'avif')).arrayBuffer());
    expect(await corner(new Blob([file]))).toEqual([64, 48, false, false]);
    // A quarter turn to the left puts the right side, red, on top.
    expect(await corner(withProperty(file, 'irot', 1))).toEqual([48, 64, true, false]);
    expect(await corner(withProperty(file, 'irot', 3))).toEqual([48, 64, false, true]);
    // Mirrored: the bottom, green, goes on top; the right goes to the left.
    expect(await corner(withProperty(file, 'imir', 0))).toEqual([64, 48, false, true]);
    expect(await corner(withProperty(file, 'imir', 1))).toEqual([64, 48, true, false]);
  });

  it('brings Display P3 to sRGB, the same way everywhere', async () => {
    const [width, height] = [16, 16];
    const color = [200, 100, 60, 255];
    const data = new Uint8Array(Array.from({ length: width * height }, () => color).flat());
    const icc = displayP3();
    const jpg = new Uint8Array(
      await (await encode({ data, width, height }, 'jpg', { quality: 100 })).arrayBuffer(),
    );
    const segment = [0xff, 0xe2, (icc.length + 16) >> 8, (icc.length + 16) & 255];
    const name = [...new TextEncoder().encode('ICC_PROFILE\0'), 1, 1];
    const photo = new Blob([
      jpg.slice(0, 2),
      new Uint8Array([...segment, ...name]),
      icc,
      jpg.slice(2),
    ]);
    const { pixels } = await decode(photo);
    // Computed from the primaries of both spaces.
    const expected = [215, 93, 47, 255];
    colorAt(pixels, 0.5, 0.5).forEach((value, i) =>
      expect(Math.abs(value - (expected[i] ?? 0)), `${i}: ${value}`).toBeLessThanOrEqual(3),
    );
  });

  it('brings CMYK JPEG and TIFF to sRGB with their profile, the same way everywhere', async () => {
    // Inks of fixtures/make/cmyk.py and colors of its model, checked in cmyk.test.ts.
    const spots: Array<[number, number, number[]]> = [
      [0, 0, [246, 246, 246]], // No ink: the paper.
      [63, 0, [59, 213, 62]], // Cyan and yellow.
      [0, 47, [132, 31, 125]], // Magenta and black.
    ];
    for (const name of ['cmyk.jpg', 'cmyk-v4.jpg', 'cmyk.tif']) {
      const { pixels } = await decode(await fixture(name));
      expect([pixels.width, pixels.height]).toEqual([64, 48]);
      for (const [x, y, wanted] of spots) {
        const at = (y * pixels.width + x) * 4;
        wanted.forEach((value, i) =>
          expect(
            Math.abs((pixels.data[at + i] ?? 0) - value),
            `${name} ${x},${y}`,
          ).toBeLessThanOrEqual(3),
        );
      }
    }
  });

  it('turns HEIC files as their EXIF says only when no box does', async () => {
    const file = new Uint8Array(await (await fixture('photo-gps.heic')).arrayBuffer());
    const text = new TextDecoder('latin1').decode(file);
    // The orientation entry of the EXIF: tag 0x0112, a short, then its value.
    const entry = text.indexOf('\x01\x12\x00\x03', text.indexOf('MM\x00*'));
    file[entry + 9] = 6;
    const size = async (bytes: Uint8Array<ArrayBuffer>) => {
      const { pixels } = await decode(new Blob([bytes]));
      const [red = 0, green = 0] = colorAt(pixels, 0.05, 0.05);
      return [pixels.width, pixels.height, red > 128, green > 128];
    };
    expect(await size(file)).toEqual([64, 48, false, false]);
    // Without its rotation box, a quarter turn to the right: the bottom left goes on top.
    const index = propertyIndex(file, 'irot');
    const links = text.indexOf('ipma') + 4 + 4 + 4 + 2;
    for (let i = 1; i <= (file[links] ?? 0); i++) {
      if (((file[links + i] ?? 0) & 0x7f) === index) file[links + i] = 0;
    }
    file.set(new TextEncoder().encode('free'), text.indexOf('irot'));
    expect(await size(file)).toEqual([48, 64, false, true]);
  });

  it('fits in a size, or says that it cannot', async () => {
    const file = await encode(gradient(800, 600), 'png');
    const small = await convert(file, 'jpg', { maxBytes: 12_000 });
    expect(small.blob.size).toBeLessThanOrEqual(12_000);
    expect(small.info.targetMissed).toBeUndefined();
    const missed = await convert(file, 'jpg', { maxBytes: 50 });
    expect(missed.info.targetMissed).toBe(true);
  });

  it('keeps metadata only when asked to', async () => {
    const photo = await fixture('photo-gps.jpg');
    const text = async (blob: Blob) => new TextDecoder('latin1').decode(await blob.arrayBuffer());
    const none = await convert(photo, 'webp');
    expect(none.info.kept).toBeUndefined();
    expect(await text(none.blob)).not.toMatch(/TestPhone|Lisbon|2024/);
    const safe = await convert(photo, 'webp', { metadata: 'keep-safe' });
    expect(safe.info.kept).toEqual(['date']);
    expect(await text(safe.blob)).toContain('2024:07:14');
    expect(await text(safe.blob)).not.toMatch(/TestPhone|Lisbon/);
    const all = await convert(photo, 'webp', { metadata: 'all' });
    expect(all.info.kept).toContain('location');
  });

  it('keeps animations, or takes their first frame', async () => {
    const gif = await fixture('animated.gif');
    for (const to of ['webp', 'png', 'gif'] as const) {
      expect((await convert(gif, to)).info.animatedFrames, to).toBe(2);
    }
    expect((await convert(gif, 'jpg')).info).toEqual({ frames: 2 });
  });

  it('converts the page it is asked for', async () => {
    const tiff = await fixture('two-pages.tif');
    expect((await convert(tiff, 'png', { page: 2 })).info.pages).toBe(2);
    expect(await code(convert(tiff, 'png', { page: 3 }))).toBe('INVALID_ARGUMENT');
    expect(await code(convert(await fixture('sunset.pdf'), 'png', { page: 9 }))).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('draws PDF pages at the size that is wanted', async () => {
    const file = await fixture('sunset.pdf');
    const coarse = await make({ plugins: [pdf({ dpi: 36 })], workers: 0 }).convert(file, 'png');
    const fine = await convert(file, 'png');
    expect(fine.width / coarse.width).toBeCloseTo(4, 0);
    expect((await convert(file, 'png', { resize: { width: 900 } })).width).toBe(900);
  });

  it('takes the bytes of a file, and pixels of other libraries', async () => {
    const bytes = new Uint8Array(await (await fixture('sunset.jpg')).arrayBuffer());
    expect((await convert(bytes, 'webp')).width).toBe(64);
    expect((await convert(bytes.buffer, 'webp')).width).toBe(64);
    expect(bytes.length).toBeGreaterThan(0);
    const { data, width, height } = gradient();
    const png = await encode({ data: new Uint8Array(data), width, height }, 'png');
    expectGradient((await decode(png)).pixels);
    expect(await code(encode({ data: new Uint8Array(9), width, height }, 'png'))).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('runs many conversions at once', async () => {
    const file = await fixture('sunset.jpg');
    const results = await Promise.all(Array.from({ length: 12 }, () => convert(file, 'webp')));
    expect(new Set(results.map((result) => result.blob.size)).size).toBe(1);
  });
});

describe('decode and encode', () => {
  it('gives pixels, reduced when asked to', async () => {
    const open = INPUTS.heic;
    if (!open) throw new Error('No HEIC.');
    const image = await decode(await open(), { maxSide: 32 });
    if (!IN_NODE) expect(image.pixels).toBeInstanceOf(ImageData);
    expect(image).toMatchObject({ format: 'heic', width: 32, height: 24 });
    expectGradient(image.pixels);
    expect((await decode(await open(), { maxSide: 500 })).width).toBe(64);
  });

  it('keeps every pixel in lossless formats, transparency included', async () => {
    const source = gradient(64, 48, 120);
    const before = source.data.slice();
    const webp = await encode(source, 'webp', { lossless: true });
    const { pixels } = await decode(webp);
    expect([...source.data]).toEqual([...before]);
    for (const [x, y] of [
      [0.1, 0.1],
      [0.9, 0.5],
    ] as const) {
      colorAt(pixels, x, y).forEach((value, i) =>
        expect(Math.abs(value - (colorAt(source, x, y)[i] ?? 0))).toBeLessThanOrEqual(2),
      );
    }
  });

  it.skipIf(IN_NODE)('takes bitmaps and canvases, and leaves them usable', async () => {
    const bitmap = await createImageBitmap(gradient());
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    for (const source of [bitmap, canvas]) {
      expectGradient((await decode(await encode(source, 'jpg'))).pixels);
      expect(source.width).toBe(64);
    }
  });
});

describe.skipIf(IN_NODE)('SVG files', () => {
  // Red on the left half, blue on the right one.
  const svg = (root: string) =>
    new Blob([
      `<svg xmlns="http://www.w3.org/2000/svg" ${root}><rect width="100" height="100" fill="#f00"/><rect x="100" width="100" height="100" fill="#00f"/></svg>`,
    ]);

  it.each([
    ['both sides', 'width="200" height="100" viewBox="0 0 200 100"', 200, 100],
    ['sides in its style', 'style="width:200px;height:100px" viewBox="0 0 200 100"', 1024, 512],
    ['only a viewBox', 'viewBox="0 0 200 100"', 1024, 512],
    ['a viewBox with commas', 'viewBox="0,0,200,100"', 1024, 512],
    ['sides in percents', 'width="100%" height="100%" viewBox="0 0 200 100"', 1024, 512],
    ['only a width', 'width="400" viewBox="0 0 200 100"', 400, 200],
    ['only a height', 'height="50" viewBox="0 0 200 100"', 100, 50],
  ])('are drawn with %s', async (_, root, width, height) => {
    for (const to of ['png', 'jpg'] as const) {
      const { pixels } = await decode((await convert(svg(root), to)).blob);
      expect([pixels.width, pixels.height]).toEqual([width, height]);
      const at = (x: number) => {
        const start = (Math.floor(height / 2) * width + Math.floor(width * x)) * 4;
        return [...pixels.data.subarray(start, start + 4)].map((value) => Math.round(value / 16));
      };
      expect(at(0.25)).toEqual([16, 0, 0, 16]);
      expect(at(0.75)).toEqual([0, 0, 16, 16]);
    }
  });

  it('are drawn without any size', async () => {
    const { pixels } = await decode(svg(''));
    expect([pixels.width, pixels.height]).toEqual([300, 150]);
    expect([...pixels.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
  });
});

describe('errors', () => {
  it('have a code', async () => {
    const jpg = await fixture('sunset.jpg');
    expect(await code(convert(new Blob(['hello']), 'png'))).toBe('UNSUPPORTED_PAIR');
    expect(await code(convert(jpg, 'svg'))).toBe('UNSUPPORTED_PAIR');
    expect(await code(convert(jpg, 'jxl'))).toBe('NEEDS_SERVER');
    expect(await code(convert(jpg, 'jpeg' as 'jpg'))).toBe('INVALID_ARGUMENT');
    expect(await code(convert(jpg.slice(0, 200), 'png'))).toBe('CORRUPT_FILE');
    expect(await code(convert((await fixture('sunset.pdf')).slice(0, 200), 'png'))).toBe(
      'CORRUPT_FILE',
    );
    expect(await code(convert(new Blob(['<svg broken']), 'png'))).toBe(
      IN_NODE ? 'UNSUPPORTED_PAIR' : 'CORRUPT_FILE',
    );
  });

  it('says when a side is too long for the format', async () => {
    const wide = { data: new Uint8Array(17_000 * 4), width: 17_000, height: 1 };
    expect(await code(encode(wide, 'webp'))).toBe('TOO_MANY_PIXELS');
    expect(
      (await convert(await encode(wide, 'png'), 'webp', { resize: { width: 900 } })).width,
    ).toBe(900);
  });

  it('is an AbortError when cancelled, and the next conversion works', async () => {
    const converter = make({ workers: 1 });
    const file = await encode(gradient(1500, 1200), 'png');
    const controller = new AbortController();
    const slow = converter.convert(file, 'avif', {
      signal: controller.signal,
      onProgress: (step) => step === 'encode' && controller.abort(),
    });
    expect(await code(slow)).toBe('AbortError');
    expect(await code(converter.convert(file, 'png', { signal: controller.signal }))).toBe(
      'AbortError',
    );
    expect((await converter.convert(file, 'webp')).width).toBe(1500);
  });
});

describe('createConverter', () => {
  it('works on the page alone, plugins included', async () => {
    const heic = await fixture('sunset.heic');
    const converter = make({ workers: 0 });
    expectGradient(await readBack(await converter.convert(heic, 'png')));
    const pixels = gradient(64, 48, 0);
    await converter.encode(pixels, 'jpg');
    expect(pixels.data[3]).toBe(0);
  });

  it('works on the page when workers cannot start', async () => {
    warn.mockImplementation(() => undefined);
    const converter = make({ worker: () => new Worker('/nowhere.js', { type: 'module' }) });
    expect((await converter.convert(await fixture('sunset.jpg'), 'webp')).width).toBe(64);
    const refused = make({
      worker: () => {
        throw new Error('Refused.');
      },
    });
    expect((await refused.convert(await fixture('sunset.jpg'), 'webp')).width).toBe(64);
    expect(warn.mock.calls.splice(0)).toHaveLength(2);
  });

  it('takes the WebAssembly files from where it is told', async () => {
    const base = `${new URL('../../core/dist/wasm', import.meta.url).href}/`;
    const file = await fixture('sunset.jpg');
    expect((await make({ assetsBase: base.slice(0, -1) }).convert(file, 'avif')).width).toBe(64);
    const asked: string[] = [];
    const converter = make({
      wasm: {
        resolve: (asset) => {
          asked.push(asset);
          return base + asset;
        },
      },
    });
    for (const options of [{ lossless: true }, {}]) {
      await converter.convert(file, 'webp', options);
    }
    await converter.convert(file, 'png', { optimize: true });
    await converter.convert(file, 'jpg', { progressive: true });
    expect(asked.map((name) => name.replace('_simd', '')).sort()).toEqual([
      // A browser reads JPEG by itself.
      ...(IN_NODE ? ['mozjpeg_dec.wasm'] : []),
      'mozjpeg_enc.wasm',
      'squoosh_oxipng_bg.wasm',
      'squoosh_png_bg.wasm',
      'webp_enc.wasm',
    ]);
    const lost = make({ assetsBase: '/nowhere/' });
    expect(await code(lost.convert(file, 'avif'))).toBe('INTERNAL');
  });

  it('says which plugin is missing', async () => {
    const core = createCoreConverter();
    made.push(core);
    expect(core.canConvert('heic', 'png')).toBe('needs-plugin');
    expect(core.canConvert('pdf', 'png')).toBe('needs-plugin');
    expect(await code(core.convert(await fixture('sunset.pdf'), 'png'))).toBe('NEEDS_PLUGIN');
    expect((await core.convert(await fixture('sunset.jpg'), 'png')).width).toBe(64);
    // Safari reads HEIC without the plugin.
    expect(['NEEDS_PLUGIN', 'resolved']).toContain(
      await code(core.convert(await fixture('sunset.heic'), 'png')),
    );
  });
});
