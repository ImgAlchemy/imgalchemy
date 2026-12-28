import type * as Utif from 'utif2';

import { ImgAlchemyError } from '../errors.ts';
import { orient } from '../pipeline/orient.ts';
import type { Pixels } from '../pipeline/pixels.ts';

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  orientation: 274,
  samplesPerPixel: 277,
  planarConfiguration: 284,
} as const;
/** Where the strips or the tiles are, and their sizes. */
const CHUNK_TAGS = ['t273', 't279', 't324', 't325'] as const;
/** Planar configuration: all the reds, then all the greens, then all the blues. */
const SEPARATE_PLANES = 2;

/** First number of a TIFF tag (UTIF gives every tag as an array). */
const tag = (ifd: Utif.IFD, id: number): number => {
  const value = ifd[`t${id}`];
  return Array.isArray(value) && typeof value[0] === 'number' ? value[0] : 0;
};

/**
 * UTIF only reads samples stored together (RGB RGB…). When each color has a plane of its own, this
 * decodes the planes as gray images, and puts their samples together where UTIF expects them.
 */
function decodePlanes(UTIF: typeof Utif, input: ArrayBuffer, ifd: Utif.IFD): void {
  const samples = tag(ifd, TAG.samplesPerPixel);
  const bytes = tag(ifd, TAG.bitsPerSample) / 8;
  if (!Number.isInteger(bytes) || bytes < 1) throw new Error('unsupported planes');
  const width = tag(ifd, TAG.width);
  const height = tag(ifd, TAG.height);
  const data = new Uint8Array(width * height * samples * bytes);
  for (let sample = 0; sample < samples; sample++) {
    const plane: Utif.IFD = {
      ...ifd,
      t258: [bytes * 8],
      t262: [1], // Gray, 0 is black: nothing to convert yet.
      t277: [1],
      t284: [1],
    };
    for (const id of CHUNK_TAGS) {
      const chunks = ifd[id];
      if (!Array.isArray(chunks)) continue;
      const count = chunks.length / samples;
      plane[id] = chunks.slice(sample * count, (sample + 1) * count);
    }
    UTIF.decodeImage(input, plane);
    const decoded = plane.data;
    if (decoded.length < width * height * bytes) {
      throw new Error('unexpected plane');
    }
    for (let pixel = 0; pixel < width * height; pixel++) {
      const to = (pixel * samples + sample) * bytes;
      for (let byte = 0; byte < bytes; byte++) data[to + byte] = decoded[pixel * bytes + byte] ?? 0;
    }
  }
  Object.assign(ifd, { width, height, data });
}

/**
 * TIFF with utif2 (MIT), loaded on first use. Reads one page, turned as its orientation says;
 * `pages` tells the caller when the file holds more (multi-page TIFF).
 */
export async function decodeTiff(
  input: ArrayBuffer,
  maxPixels: number,
  /** From 1. */
  page = 1,
): Promise<{ pixels: Pixels; pages: number }> {
  const { default: UTIF } = await import('utif2');
  let ifds: ReturnType<typeof UTIF.decode>;
  try {
    ifds = UTIF.decode(input);
  } catch {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not read this TIFF file.');
  }
  const first = ifds[page - 1];
  if (!first && ifds.length > 0) {
    throw new ImgAlchemyError('INVALID_ARGUMENT', `This file has ${ifds.length} page(s).`);
  }
  if (!first) throw new ImgAlchemyError('CORRUPT_FILE', 'This TIFF file has no image.');
  const width = tag(first, TAG.width);
  const height = tag(first, TAG.height);
  if (width * height > maxPixels) {
    throw new ImgAlchemyError('TOO_MANY_PIXELS', `Image too large: ${width}×${height}.`);
  }
  try {
    if (
      tag(first, TAG.planarConfiguration) === SEPARATE_PLANES &&
      tag(first, TAG.samplesPerPixel) > 1
    ) {
      decodePlanes(UTIF, input, first);
    } else {
      UTIF.decodeImage(input, first);
    }
    const rgba = UTIF.toRGBA8(first);
    if (!first.width || !first.height || rgba.length !== first.width * first.height * 4) {
      throw new Error('unexpected pixel data');
    }
    const data = new Uint8ClampedArray(first.width * first.height * 4);
    data.set(rgba);
    const pixels = { data, width: first.width, height: first.height };
    return { pixels: orient(pixels, tag(first, TAG.orientation)), pages: ifds.length };
  } catch {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not decode this TIFF file.');
  }
}
