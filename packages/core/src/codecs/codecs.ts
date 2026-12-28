import { decodeNative, encodeNative, scale, toPixels } from '#runtime/engine';
import type { FormatId } from '@imgalchemy/formats';

import { ImgAlchemyError, isImgAlchemyError } from '../errors.ts';
import { encodeBmp } from './bmp.ts';
import { encodeGif } from './gif.ts';
import { buildIco, parseIcoSizes } from './ico.ts';
import { blank, draw } from '../animation/canvas.ts';
import { orient } from '../pipeline/orient.ts';
import { type Pixels, flattenAlpha } from '../pipeline/pixels.ts';
import type { EngineOptions, Picture } from '../types.ts';
import {
  decodeAvif,
  decodeJpeg,
  decodeJxl,
  decodePng,
  decodeWebp,
  encodeJpeg,
  encodePng,
  encodeWebp,
} from './jsquash.ts';
import { checkSides } from './limits.ts';
import { jpegSegments } from '../metadata/walk.ts';

/**
 * File bytes to pixels, and back. Codecs are loaded on first use only (see jsquash.ts).
 */

/** Reads a format the core can't, given by a plugin. */
export type Decoder = (input: ArrayBuffer, limits: { maxPixels: number }) => Promise<Pixels>;
export type Decoders = Partial<Record<FormatId, Decoder>>;

/** The right way up: browsers turn a photo as its file says, the codecs don't. */
const upright =
  (decoder: (input: ArrayBuffer) => Promise<Pixels | null>, from: FormatId) =>
  async (input: ArrayBuffer): Promise<Pixels | null> => {
    const pixels = await decoder(input);
    const { orientationOf } = await import('./orientation.ts');
    return pixels && orient(pixels, orientationOf(new Uint8Array(input), from));
  };

/** Formats that we read when the browser can't, or when there is none. */
const OWN_DECODERS: Partial<Record<FormatId, (input: ArrayBuffer) => Promise<Pixels | null>>> = {
  jpg: upright(decodeJpeg, 'jpg'),
  png: upright(decodePng, 'png'),
  webp: upright(decodeWebp, 'webp'),
  avif: upright(decodeAvif, 'avif'),
  jxl: decodeJxl,
  gif: async (input) => (await import('./still.ts')).decodeGif(input),
  bmp: async (input) => (await import('./still.ts')).decodeBmp(input),
  ico: async (input) => (await import('./still.ts')).decodeIco(input),
};

/** Printing files: 4 components. Their colors need their profile, see cmyk.ts. */
function isCmykJpeg(file: Uint8Array<ArrayBuffer>): boolean {
  for (const { marker, body } of jpegSegments(file)) {
    // Start of frame, of any kind (C4, C8 and CC are other segments).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return body[5] === 4;
    }
  }
  return false;
}

/** Read by plugins only, when the browser itself can't. */
const PLUGIN_FORMATS: ReadonlySet<FormatId> = new Set(['heic', 'pdf']);

/** Above this, decoding could exhaust the device's memory. */
export const MAX_PIXELS = 268_435_456; // 16384²: canvas limit in most browsers

export function pictureToPixels(picture: Picture): Pixels {
  const { width, height } = picture;
  if (width * height > MAX_PIXELS) {
    throw new ImgAlchemyError('TOO_MANY_PIXELS', `Image too large: ${width}×${height}.`);
  }
  return toPixels(picture);
}

export interface Decoded {
  pixels: Pixels;
  /** RAW: size of the camera's JPEG preview the pixels come from. */
  preview?: { width: number; height: number };
  /** Number of pages in the file, when the decoder knows (multi-page TIFF). */
  pages?: number;
}

/**
 * Browser decoder first (fast, applies EXIF orientation), then our wasm decoder. TIFF goes the
 * other way round: utif2 gives the same result in every browser and counts the pages.
 */
export async function decode(
  input: ArrayBuffer,
  from: FormatId,
  { plugins = {}, page = 1 }: { plugins?: Decoders; page?: number } = {},
): Promise<Decoded> {
  if (from === 'tiff') {
    const { checkTiff, decodeTiff } = await import('./tiff.ts');
    // Not left to Safari: it draws what there is of a file cut short.
    const pages = checkTiff(input, page);
    try {
      const pixels = await decodeTiff(input, MAX_PIXELS, page);
      return { pixels: await inSrgb(pixels, input, from), pages };
    } catch (error) {
      // e.g. a compression utif2 doesn't know: Safari may still read it, but only the first page.
      if (page > 1 || !isImgAlchemyError(error, 'CORRUPT_FILE')) throw error;
      return { pixels: await readNative(input, from), pages };
    }
  }
  if (from === 'psd') {
    const { decodePsd } = await import('./psd.ts');
    return { pixels: await inSrgb(await decodePsd(input, MAX_PIXELS), input, from) };
  }
  if (from === 'raw') {
    const { findPreview } = await import('./raw.ts');
    const found = findPreview(new Uint8Array(input));
    if (!found) throw new ImgAlchemyError('NO_PREVIEW', 'No JPEG preview in this RAW file.');
    const jpeg = await decode(found.jpeg.slice().buffer, 'jpg');
    const pixels = orient(jpeg.pixels, found.orientation);
    return { pixels, preview: { width: pixels.width, height: pixels.height } };
  }
  if (from === 'jpg' && isCmykJpeg(new Uint8Array(input))) {
    const { decodeCmykJpeg } = await import('./cmyk.ts');
    const pixels = decodeCmykJpeg(input, MAX_PIXELS);
    if (pixels) {
      const { orientationOf } = await import('./orientation.ts');
      return { pixels: orient(pixels, orientationOf(new Uint8Array(input), 'jpg')) };
    }
  }
  // Safari reads HEIC itself, but draws in the HDR gain map of recent iPhones: brighter than
  // the photo is anywhere else. With the plugin, the same picture in every browser.
  const heic = from === 'heic' ? plugins.heic : undefined;
  if (heic) {
    const pixels = await heic(input, { maxPixels: MAX_PIXELS }).catch(() => null);
    if (pixels) {
      const { heicOrientation } = await import('./orientation.ts');
      const turned = orient(pixels, heicOrientation(new Uint8Array(input)));
      return { pixels: await inSrgb(turned, input, from) };
    }
  }
  try {
    return { pixels: await readNative(input, from) };
  } catch (error) {
    if (!isImgAlchemyError(error, 'CORRUPT_FILE')) throw error;
    const plugin = plugins[from];
    if (plugin) {
      const pixels = await plugin(input, { maxPixels: MAX_PIXELS });
      return { pixels: await inSrgb(pixels, input, from) };
    }
    if (PLUGIN_FORMATS.has(from)) {
      throw new ImgAlchemyError('NEEDS_PLUGIN', `Reading ${from} needs @imgalchemy/${from}.`);
    }
    const pixels = await OWN_DECODERS[from]?.(input).catch((cause: unknown) => {
      if (isImgAlchemyError(cause)) throw cause;
      return null;
    });
    if (!pixels) throw new ImgAlchemyError('CORRUPT_FILE', `Could not decode this ${from} file.`);
    return { pixels: await inSrgb(pixels, input, from) };
  }
}

/** Browsers bring the colors of a file to sRGB by themselves, the other decoders don't. */
async function inSrgb(pixels: Pixels, input: ArrayBuffer, from: FormatId): Promise<Pixels> {
  const { toSrgb } = await import('./color.ts');
  return toSrgb(pixels, input, from);
}

async function readNative(input: ArrayBuffer, from: FormatId): Promise<Pixels> {
  const bitmap = await decodeNative(input, from).catch((cause: unknown) => {
    const message = `The browser could not decode this ${from} file.`;
    throw new ImgAlchemyError('CORRUPT_FILE', message, { cause });
  });
  return pictureToPixels(bitmap);
}

const MIME: Partial<Record<FormatId, string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

export function mimeOf(format: FormatId): string {
  return MIME[format] ?? 'application/octet-stream';
}

/** JPEG quality inside PDFs: documents are read and printed, so detail matters more than size. */
const PDF_JPEG_QUALITY = 92;

const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

async function encodeIco(img: Pixels, options: EngineOptions): Promise<ArrayBuffer> {
  const entries = await Promise.all(
    parseIcoSizes(options.sizes).map(async (size) => {
      // Fit the image in a transparent square, keeping its aspect ratio.
      const ratio = Math.min(size / img.width, size / img.height);
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const square = blank(size, size);
      const fitted = scale(img, [0, 0, img.width, img.height], w, h);
      draw(square, fitted, Math.floor((size - w) / 2), Math.floor((size - h) / 2), false);
      const png = (await encodeNative(square, 'image/png')) ?? (await encodePng(square));
      return { size, png: new Uint8Array(png) };
    }),
  );
  return buildIco(entries).buffer;
}

export async function encode(
  img: Pixels,
  to: FormatId,
  engine: 'native' | 'wasm',
  options: EngineOptions,
): Promise<ArrayBuffer> {
  checkSides(to, img.width, img.height);
  switch (to) {
    case 'jpg': {
      flattenAlpha(img, options.background);
      const quality = num(options.quality, 82);
      const native = engine === 'native' ? await encodeNative(img, 'image/jpeg', quality) : null;
      if (native) return native;
      return encodeJpeg(img, { quality, progressive: options.progressive !== false });
    }
    case 'png': {
      if (options.palette === true) {
        throw new ImgAlchemyError(
          'UNSUPPORTED_PAIR',
          'PNG palette quantization is not available yet.',
        );
      }
      const png =
        (engine === 'native' ? await encodeNative(img, 'image/png') : null) ??
        (await encodePng(img));
      if (options.optimize !== true) return png;
      const { default: optimise } = await import('./oxipng.ts');
      return optimise(png, { level: 2, interlace: false, optimiseAlpha: true });
    }
    case 'webp': {
      const quality = num(options.quality, 80);
      const native = engine === 'native' ? await encodeNative(img, 'image/webp', quality) : null;
      if (native) return native;
      return encodeWebp(img, {
        quality,
        lossless: options.lossless === true ? 1 : 0,
        method: Math.min(6, Math.max(0, num(options.effort, 4))),
      });
    }
    case 'avif': {
      const { default: avif } = await import('./avif-encode.ts');
      return avif(img as ImageData, {
        quality: num(options.quality, 60),
        // libavif speed: 0 = slowest/best, 10 = fastest. Our "effort" goes the other way.
        speed: 10 - Math.min(9, Math.max(0, num(options.effort, 4))),
      });
    }
    case 'gif':
      return encodeGif(img, num(options.colors, 256), options.dithering !== false);
    case 'bmp':
      flattenAlpha(img, options.background);
      return encodeBmp(img).buffer;
    case 'ico':
      return encodeIco(img, options);
    case 'pdf': {
      // A PDF page holds the image as a JPEG, so transparency goes on a white page.
      flattenAlpha(img, options.background);
      const jpeg =
        (await encodeNative(img, 'image/jpeg', PDF_JPEG_QUALITY)) ??
        (await encodeJpeg(img, { quality: PDF_JPEG_QUALITY }));
      const { buildPdf } = await import('./pdf.ts');
      const size =
        options.pageSize === 'a4' || options.pageSize === 'letter' ? options.pageSize : 'fit';
      return buildPdf(new Uint8Array(jpeg), img.width, img.height, size, num(options.margin, 0))
        .buffer as ArrayBuffer;
    }
    default:
      throw new ImgAlchemyError('UNSUPPORTED_PAIR', `No local encoder for ${to}.`);
  }
}
