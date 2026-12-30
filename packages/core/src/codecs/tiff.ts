import type * as Utif from 'utif2';

import { ImgAlchemyError } from '../errors.ts';
import { TYPE_SIZE } from '../metadata/exif.ts';
import { orient } from '../pipeline/orient.ts';
import type { Pixels } from '../pipeline/pixels.ts';

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  orientation: 274,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planarConfiguration: 284,
  tileOffsets: 324,
  tileByteCounts: 325,
  inkSet: 332,
  extraSamples: 338,
  profile: 34675,
} as const;
/** The tags without which a picture comes out wrong, down to its palette and its color profile. */
const PICTURE_TAGS = new Set<number>([
  ...Object.values(TAG),
  266,
  292,
  317,
  320,
  322,
  323,
  339,
  347,
]);
const SHORT = 3;
/** Where the strips or the tiles are, and their sizes. */
const CHUNK_TAGS = ['t273', 't279', 't324', 't325'] as const;
/** Planar configuration: all the reds, then all the greens, then all the blues. */
const SEPARATE_PLANES = 2;
/** Photometric interpretation: inks. */
const INKS = 5;
const JPEG_COMPRESSIONS = new Set([6, 7]);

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

/** A copy of the ICC profile of a page. */
function profileOf(ifd: Utif.IFD) {
  const icc = ifd[`t${TAG.profile}`];
  return icc instanceof Uint8Array ? new Uint8Array(icc) : null;
}

/** Pixels of a page in CMYK: UTIF only converts them on a page, not in a worker or in Node.js. */
async function fromInks(ifd: Utif.IFD, icc: Uint8Array<ArrayBuffer> | null): Promise<Pixels> {
  const samples = tag(ifd, TAG.samplesPerPixel);
  const bytes = tag(ifd, TAG.bitsPerSample) / 8;
  // UTIF gives RGB for inks compressed as JPEG: the colors would be wrong.
  if (JPEG_COMPRESSIONS.has(tag(ifd, TAG.compression))) throw new Error('unsupported inks');
  // Other inks than C, M, Y and K have an ink set of 2.
  if (samples < 4 || (bytes !== 1 && bytes !== 2) || tag(ifd, TAG.inkSet) > 1) {
    throw new Error('unsupported inks');
  }
  const { width, height, data } = ifd;
  const area = width * height;
  if (!area || data.length < area * samples * bytes) throw new Error('unexpected pixel data');
  // UTIF puts samples of 16 bits in little endian: the last byte is the one that counts.
  const at = (pixel: number, sample: number) =>
    data[(pixel * samples + sample) * bytes + bytes - 1] ?? 0;
  const inks = new Uint8Array(area * 4);
  for (let i = 0; i < inks.length; i++) inks[i] = at(i >> 2, i & 3);
  const { inksToPixels } = await import('./cmyk.ts');
  const pixels = inksToPixels(inks, { width, height }, icc);
  // A fifth sample is the opacity, or another ink, which is left out.
  if (samples > 4 && [1, 2].includes(tag(ifd, TAG.extraSamples))) {
    for (let pixel = 0; pixel < area; pixel++) pixels.data[pixel * 4 + 3] = at(pixel, 4);
  }
  return pixels;
}

const cutShort = () => new ImgAlchemyError('CORRUPT_FILE', 'This TIFF file is cut short.');

/** The numbers of the tags that make the picture. Throws when the file ends before one of them. */
function readPictureTags(view: DataView, at: number, little: boolean): Map<number, number[]> {
  const length = view.byteLength;
  if (at + 2 > length) throw cutShort();
  const count = view.getUint16(at, little);
  // The place of the next directory comes after the tags: without it, pages may be missing.
  if (at + 2 + count * 12 + 4 > length) throw cutShort();
  const tags = new Map<number, number[]>();
  for (let entry = at + 2; entry < at + 2 + count * 12; entry += 12) {
    const id = view.getUint16(entry, little);
    if (!PICTURE_TAGS.has(id)) continue;
    const type = view.getUint16(entry + 2, little);
    const size = TYPE_SIZE[type] ?? 0;
    const values = view.getUint32(entry + 4, little);
    const start = size * values <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
    if (start + size * values > length) throw cutShort();
    if (size !== 2 && size !== 4) continue;
    tags.set(
      id,
      Array.from({ length: values }, (_, i) =>
        type === SHORT
          ? view.getUint16(start + i * 2, little)
          : view.getUint32(start + i * 4, little),
      ),
    );
  }
  return tags;
}

/**
 * Number of pages of a TIFF file. Throws when the file ends before all of the asked page: UTIF reads
 * what is missing as zeros, which gives a black picture, or one page less, without an error.
 */
export function checkTiff(input: ArrayBuffer, page = 1): number {
  const view = new DataView(input);
  if (view.byteLength < 8) throw cutShort();
  const little = view.getUint16(0) === 0x4949;
  // Each directory, one for a page, gives the place of the next one.
  const directories = new Set<number>();
  for (let at = view.getUint32(4, little); at !== 0;) {
    if (directories.has(at)) {
      throw new ImgAlchemyError('CORRUPT_FILE', 'The pages of this TIFF file go round in circles.');
    }
    directories.add(at);
    const end = at + 2 > view.byteLength ? Infinity : at + 2 + view.getUint16(at, little) * 12;
    at = end + 4 > view.byteLength ? 0 : view.getUint32(end, little);
  }
  const directory = [...directories][page - 1];
  if (directory === undefined) {
    if (directories.size === 0) {
      throw new ImgAlchemyError('CORRUPT_FILE', 'This TIFF file has no image.');
    }
    throw new ImgAlchemyError('INVALID_ARGUMENT', `This file has ${directories.size} page(s).`);
  }

  const tags = readPictureTags(view, directory, little);
  const first = (id: number, missing: number) => tags.get(id)?.[0] ?? missing;
  const tiles = tags.get(TAG.tileOffsets);
  const offsets = tiles ?? tags.get(TAG.stripOffsets) ?? [];
  const sizes = tags.get(tiles ? TAG.tileByteCounts : TAG.stripByteCounts) ?? [];
  // Uncompressed strips: some files give the last one a size larger than it is, and UTIF reads a
  // strip that is alone without looking at its size.
  const height = first(TAG.height, 0);
  const rows = Math.min(first(TAG.rowsPerStrip, height), height);
  const samples = first(TAG.samplesPerPixel, 1);
  const separate = first(TAG.planarConfiguration, 1) === SEPARATE_PLANES;
  const rowBits = first(TAG.width, 0) * first(TAG.bitsPerSample, 1) * (separate ? 1 : samples);
  const strips = Math.ceil(height / rows);
  const plain = !tiles && first(TAG.compression, 1) === 1;
  for (const [i, offset] of offsets.entries()) {
    const stripRows = Math.min(rows, height - (i % strips) * rows);
    const real = stripRows * Math.ceil(rowBits / 8);
    const said = sizes[i] ?? 0;
    const size = !plain ? said : offsets.length === 1 ? real : Math.min(said, real);
    if (offset + size > view.byteLength) throw cutShort();
  }
  return directories.size;
}

/**
 * TIFF with utif2 (MIT), loaded on first use. Reads one page, turned as its orientation
 * says, of a file that `checkTiff` accepts.
 */
export async function decodeTiff(
  input: ArrayBuffer,
  maxPixels: number,
  /** From 1. */
  page = 1,
): Promise<Pixels> {
  const { default: UTIF } = await import('utif2');
  let ifds: ReturnType<typeof UTIF.decode>;
  try {
    ifds = UTIF.decode(input);
  } catch {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not read this TIFF file.');
  }
  const first = ifds[page - 1];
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
    if (tag(first, TAG.photometric) === INKS) {
      return orient(await fromInks(first, profileOf(first)), tag(first, TAG.orientation));
    }
    const rgba = UTIF.toRGBA8(first);
    if (!first.width || !first.height || rgba.length !== first.width * first.height * 4) {
      throw new Error('unexpected pixel data');
    }
    const data = new Uint8ClampedArray(first.width * first.height * 4);
    data.set(rgba);
    const pixels = { data, width: first.width, height: first.height };
    return orient(pixels, tag(first, TAG.orientation));
  } catch {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not decode this TIFF file.');
  }
}
