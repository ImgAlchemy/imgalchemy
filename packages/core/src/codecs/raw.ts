import { type Bytes, ascii, viewOf } from '../metadata/bytes.ts';
import { type Entry, type Exif, find, numberOf, parseExif, readIfd } from '../metadata/exif.ts';
import { readBoxes } from '../metadata/isobmff.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/**
 * Camera RAW files, without developing them: nearly every camera stores a JPEG of the photo, as it
 * showed it on its screen, next to the sensor data. This finds the largest one.
 *
 * CR2, NEF, ARW, DNG, ORF and RW2 are TIFF structures, CR3 has the boxes of an MP4 file and RAF
 * its own header.
 */
export interface RawPreview {
  jpeg: Bytes;
  /** EXIF orientation still to apply (1: none, or the JPEG has its own, which decoders follow). */
  orientation: number;
}

const TAG = {
  compression: 0x0103,
  photometric: 0x0106,
  stripOffsets: 0x0111,
  orientation: 0x0112,
  stripByteCounts: 0x0117,
  subIfds: 0x014a,
  jpegOffset: 0x0201,
  jpegLength: 0x0202,
  panasonicJpeg: 0x002e,
  dngVersion: 0xc612,
} as const;

/** Compressions 6 (old JPEG) and 7 (JPEG): previews, but also lossless sensor data. */
const JPEG_COMPRESSIONS = new Set([6, 7]);
/** Color filter array and linear RAW: sensor data, even when compressed as JPEG. */
const SENSOR_DATA = new Set([32803, 34892]);

/** Below one megapixel it may only be a thumbnail: look for a larger JPEG elsewhere in the file. */
const THUMBNAIL_PIXELS = 1_000_000;
/** Smaller than any preview: a JPEG header made up by chance. */
const SCAN_MIN_PIXELS = 32 * 32;
/** A file can't send us around in circles. */
const MAX_IFDS = 32;

interface JpegInfo {
  width: number;
  height: number;
  /** Position of the first scan's data. */
  dataAt: number;
  orientation: number | null;
}

/** The header of a JPEG a browser can show; null for anything else (lossless JPEG included). */
export function readJpegInfo(b: Bytes, start = 0): JpegInfo | null {
  if (b[start] !== 0xff || b[start + 1] !== 0xd8) return null;
  const view = viewOf(b);
  let size: { width: number; height: number } | null = null;
  let orientation: number | null = null;
  let at = start + 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1] ?? 0;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (marker < 0xc0 || length < 2 || at + 2 + length > b.length) return null;
    if (marker >= 0xc0 && marker <= 0xc2) {
      // Baseline, extended or progressive, 8 bits: what browsers decode.
      if (length < 11 || b[at + 4] !== 8) return null;
      size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
      if (size.width === 0 || size.height === 0) return null;
    } else if (marker > 0xc2 && marker < 0xd0 && marker !== 0xc4 && marker !== 0xcc) {
      return null;
    } else if (marker === 0xe1 && ascii(b, at + 4, 6) === 'Exif\0\0') {
      const exif = parseExif(b.subarray(at + 10, at + 2 + length));
      if (exif) orientation = numberOf(find(exif.ifd0, TAG.orientation), exif.little);
    } else if (marker === 0xda) {
      return size && { ...size, dataAt: at + 2 + length, orientation };
    }
    at += 2 + length;
  }
  return null;
}

/** Position after the end marker of a JPEG whose first scan starts at `from`. */
function endOfJpeg(b: Bytes, from: number): number {
  let at = b.indexOf(0xff, from);
  while (at !== -1 && at + 1 < b.length) {
    if (b[at + 1] === 0xd9) return at + 2;
    at = b.indexOf(0xff, at + 1);
  }
  return b.length;
}

/** Every usable JPEG in the file, wherever it is (some cameras only point to it in maker notes). */
function* scanJpegs(b: Bytes): Generator<Bytes> {
  let at = b.indexOf(0xff);
  while (at !== -1) {
    let next = at + 1;
    if (b[at + 1] === 0xd8 && b[at + 2] === 0xff) {
      const info = readJpegInfo(b, at);
      if (info) {
        next = endOfJpeg(b, info.dataAt);
        if (info.width * info.height >= SCAN_MIN_PIXELS) yield b.subarray(at, next);
      }
    }
    at = b.indexOf(0xff, next);
  }
}

const numbersOf = (entry: Entry | undefined, little: boolean): number[] => {
  if (!entry || (entry.type !== 4 && entry.type !== 13)) return [];
  const view = viewOf(entry.data);
  return Array.from({ length: Math.min(entry.count, MAX_IFDS) }, (_, i) =>
    view.getUint32(i * 4, little),
  );
};

/** JPEG files the IFDs of a TIFF structure point to, in IFDs that follow or contain each other. */
function* tiffJpegs(b: Bytes, little: boolean): Generator<Bytes> {
  const view = viewOf(b);
  const queue = [view.getUint32(4, little)];
  const seen = new Set<number>();
  const slice = (offset: number | null, length: number | null) =>
    offset && length && offset + length <= b.length ? b.subarray(offset, offset + length) : null;
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (at < 8 || at + 2 > b.length || seen.has(at) || seen.size >= MAX_IFDS) continue;
    seen.add(at);
    const entries = readIfd(b, at, little);
    const number = (tag: number) => numberOf(find(entries, tag), little);
    const nextAt = at + 2 + view.getUint16(at, little) * 12;
    if (nextAt + 4 <= b.length) queue.push(view.getUint32(nextAt, little));
    queue.push(...numbersOf(find(entries, TAG.subIfds), little));

    const panasonic = find(entries, TAG.panasonicJpeg);
    if (panasonic) yield panasonic.data;
    if (SENSOR_DATA.has(number(TAG.photometric) ?? 0)) continue;
    const jpeg = slice(number(TAG.jpegOffset), number(TAG.jpegLength));
    if (jpeg) yield jpeg;
    // A single strip: numberOf reads the first value only.
    if (
      JPEG_COMPRESSIONS.has(number(TAG.compression) ?? 0) &&
      find(entries, TAG.stripOffsets)?.count === 1
    ) {
      const strip = slice(number(TAG.stripOffsets), number(TAG.stripByteCounts));
      if (strip) yield strip;
    }
  }
}

/** Canon's box for the metadata inside `moov`. */
const CR3_UUID = '85c0b687820f11e08111f4ce462b6a48';

const hexOf = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');

/** CR3 splits EXIF in three small TIFF structures: main tags, Exif tags, position. */
export function readCr3Exif(file: Bytes): Exif | null {
  if (ascii(file, 4, 8) !== 'ftypcrx ') return null;
  const moov = readBoxes(file).find((box) => box.type === 'moov');
  const canon =
    moov &&
    readBoxes(moov.body).find(
      (box) => box.type === 'uuid' && hexOf(box.body.subarray(0, 16)) === CR3_UUID,
    );
  if (!canon) return null;
  const boxes = readBoxes(canon.body, 16);
  const part = (type: string) => {
    const body = boxes.find((box) => box.type === type)?.body;
    return body ? parseExif(body) : null;
  };
  const main = part('CMT1');
  if (!main) return null;
  // Values are copied as they are: parts in another byte order would be misread.
  const same = (exif: Exif | null) => (exif?.little === main.little ? exif.ifd0 : []);
  return {
    little: main.little,
    ifd0: main.ifd0,
    exif: same(part('CMT2')),
    gps: same(part('CMT4')),
  };
}

/** RAF: position and length of the JPEG are in the header, in big-endian order. */
function rafJpeg(b: Bytes): Bytes | null {
  if (ascii(b, 0, 15) !== 'FUJIFILMCCD-RAW' || b.length < 92) return null;
  const view = viewOf(b);
  const offset = view.getUint32(84);
  return b.subarray(offset, offset + view.getUint32(88));
}

export function findPreview(file: Bytes): RawPreview | null {
  let best: { jpeg: Bytes; info: JpegInfo } | null = null;
  const pixels = () => (best ? best.info.width * best.info.height : 0);
  const consider = (jpeg: Bytes) => {
    const info = readJpegInfo(jpeg);
    if (info && info.width * info.height > pixels()) best = { jpeg, info };
  };

  const exif = readCr3Exif(file) ?? parseExif(file);
  const raf = rafJpeg(file);
  if (raf) consider(raf);
  else if (parseExif(file))
    for (const jpeg of tiffJpegs(file, exif?.little ?? true)) consider(jpeg);
  // Not in a DNG, where everything is documented and the sensor data can be made of JPEG tiles.
  if (pixels() < THUMBNAIL_PIXELS && !(exif && find(exif.ifd0, TAG.dngVersion))) {
    for (const jpeg of scanJpegs(file)) consider(jpeg);
  }

  const found = best as { jpeg: Bytes; info: JpegInfo } | null;
  if (!found) return null;
  const own = found.info.orientation;
  const shot = exif ? numberOf(find(exif.ifd0, TAG.orientation), exif.little) : null;
  return { jpeg: found.jpeg, orientation: own === null ? (shot ?? 1) : 1 };
}

/** Pixels turned and mirrored as an EXIF orientation (1–8) says. */
export function orient(img: Pixels, orientation: number): Pixels {
  if (orientation < 2 || orientation > 8) return img;
  const { width: w, height: h } = img;
  const swap = orientation >= 5;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const from = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h);
  const data = new Uint8ClampedArray(w * h * 4);
  const to = new Uint32Array(data.buffer);
  // For each output pixel, where it comes from: start + x · stepX + y · stepY.
  const [start, stepX, stepY] = (
    {
      2: [w - 1, -1, w],
      3: [w * h - 1, -1, -w],
      4: [(h - 1) * w, 1, -w],
      5: [0, w, 1],
      6: [(h - 1) * w, -w, 1],
      7: [w * h - 1, -w, -1],
      8: [w - 1, w, -1],
    } as Record<number, [number, number, number]>
  )[orientation] as [number, number, number];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0, at = start + y * stepY; x < width; x++, at += stepX) to[i++] = from[at] ?? 0;
  }
  return { data, width, height };
}
