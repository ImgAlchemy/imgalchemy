import { type FormatId, getFormat } from '@imgalchemy/formats';

import { ImgAlchemyError, isImgAlchemyError } from '../errors.ts';
import { encodeBmp } from './bmp.ts';
import { encodeGif } from './gif.ts';
import { buildIco, parseIcoSizes } from './ico.ts';
import { canvasFor, toCanvas } from '../pipeline/canvas.ts';
import { type Pixels, flattenAlpha } from '../pipeline/pixels.ts';
import type { EngineOptions } from '../types.ts';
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
import { decodeTiff } from './tiff.ts';

/**
 * File bytes to pixels, and back. Codecs are loaded on first use only (see jsquash.ts).
 */

/** Reads a format the core can't, given by a plugin. */
export type Decoder = (input: ArrayBuffer, limits: { maxPixels: number }) => Promise<Pixels>;
export type Decoders = Partial<Record<FormatId, Decoder>>;

/** Formats read with WebAssembly when the browser can't. */
const WASM_DECODERS: Partial<Record<FormatId, (input: ArrayBuffer) => Promise<Pixels | null>>> = {
  jpg: decodeJpeg,
  png: decodePng,
  webp: decodeWebp,
  avif: decodeAvif,
  jxl: decodeJxl,
};

/** Read by plugins only, when the browser itself can't. */
const PLUGIN_FORMATS: ReadonlySet<FormatId> = new Set(['heic', 'pdf']);

/** Above this, decoding could exhaust the device's memory. */
export const MAX_PIXELS = 268_435_456; // 16384²: canvas limit in most browsers

export function bitmapToPixels(bitmap: ImageBitmap): Pixels {
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    throw new ImgAlchemyError(
      'TOO_MANY_PIXELS',
      `Image too large: ${bitmap.width}×${bitmap.height}.`,
    );
  }
  const { ctx } = canvasFor(bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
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
    try {
      return await decodeTiff(input, MAX_PIXELS, page);
    } catch (error) {
      if (!isImgAlchemyError(error, 'CORRUPT_FILE')) throw error;
      // e.g. a compression utif2 doesn't know: Safari may still read it.
      return { pixels: await decodeNative(input, from) };
    }
  }
  if (from === 'psd') {
    const { decodePsd } = await import('./psd.ts');
    return { pixels: await decodePsd(input, MAX_PIXELS) };
  }
  if (from === 'raw') {
    const { findPreview, orient } = await import('./raw.ts');
    const found = findPreview(new Uint8Array(input));
    if (!found) throw new ImgAlchemyError('NO_PREVIEW', 'No JPEG preview in this RAW file.');
    const jpeg = await decode(found.jpeg.slice().buffer, 'jpg');
    const pixels = orient(jpeg.pixels, found.orientation);
    return { pixels, preview: { width: pixels.width, height: pixels.height } };
  }
  try {
    return { pixels: await decodeNative(input, from) };
  } catch (error) {
    if (!isImgAlchemyError(error, 'CORRUPT_FILE')) throw error;
    const plugin = plugins[from];
    if (plugin) return { pixels: await plugin(input, { maxPixels: MAX_PIXELS }) };
    if (PLUGIN_FORMATS.has(from)) {
      throw new ImgAlchemyError('NEEDS_PLUGIN', `Reading ${from} needs @imgalchemy/${from}.`);
    }
    const pixels = await WASM_DECODERS[from]?.(input).catch((cause: unknown) => {
      if (isImgAlchemyError(cause)) throw cause;
      return null;
    });
    if (!pixels) throw new ImgAlchemyError('CORRUPT_FILE', `Could not decode this ${from} file.`);
    return { pixels };
  }
}

async function decodeNative(input: ArrayBuffer, from: FormatId): Promise<Pixels> {
  try {
    const bitmap = await createImageBitmap(
      new Blob([input], { type: getFormat(from).mime[0] ?? '' }),
      {
        // The canvas multiplies colors by alpha in any case, and Safari does it a second time to a
        // bitmap that isn't: semi-transparent pixels come out too light.
        premultiplyAlpha: 'premultiply',
        colorSpaceConversion: 'default',
      },
    );
    return bitmapToPixels(bitmap);
  } catch (error) {
    if (error instanceof ImgAlchemyError) throw error;
    throw new ImgAlchemyError('CORRUPT_FILE', `The browser could not decode this ${from} file.`);
  }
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

/**
 * The browser's own encoder. Returns null when it can't write this type (Safari silently
 * writes PNG instead of WebP, for instance), so the caller falls back to our wasm encoder.
 */
async function nativeEncode(
  img: Pixels,
  type: string,
  quality?: number,
): Promise<ArrayBuffer | null> {
  const canvas = toCanvas(img);
  const blob = await canvas.convertToBlob(
    quality === undefined ? { type } : { type, quality: quality / 100 },
  );
  return blob.type === type ? blob.arrayBuffer() : null;
}

/** JPEG quality inside PDFs: documents are read and printed, so detail matters more than size. */
const PDF_JPEG_QUALITY = 92;

const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

async function encodeIco(img: Pixels, options: EngineOptions): Promise<ArrayBuffer> {
  const source = toCanvas(img);
  const entries = await Promise.all(
    parseIcoSizes(options.sizes).map(async (size) => {
      // Fit the image in a transparent square, keeping its aspect ratio.
      const { canvas, ctx } = canvasFor(size, size);
      const scale = Math.min(size / img.width, size / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, Math.floor((size - w) / 2), Math.floor((size - h) / 2), w, h);
      const png = new Uint8Array(
        await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
      );
      return { size, png };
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
  switch (to) {
    case 'jpg': {
      flattenAlpha(img, options.background);
      const quality = num(options.quality, 82);
      const native = engine === 'native' ? await nativeEncode(img, 'image/jpeg', quality) : null;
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
        (engine === 'native' ? await nativeEncode(img, 'image/png') : null) ??
        (await encodePng(img));
      if (options.optimize !== true) return png;
      const { default: optimise } = await import('./oxipng.ts');
      return optimise(png, { level: 2, interlace: false, optimiseAlpha: true });
    }
    case 'webp': {
      const quality = num(options.quality, 80);
      const native = engine === 'native' ? await nativeEncode(img, 'image/webp', quality) : null;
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
        (await nativeEncode(img, 'image/jpeg', PDF_JPEG_QUALITY)) ??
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
