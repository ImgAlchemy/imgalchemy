import { type Bytes, concat, fromAscii, u16, u32, viewOf } from './bytes.ts';
import type { MetadataKind, MetadataChoice } from './types.ts';

/**
 * EXIF is never copied as a block: it is read tag by tag and a new one is written with the tags
 * that were asked for. Thumbnails (which can show a cropped-out part of the photo), maker notes
 * (undocumented, sometimes with a position) and anything unknown can't slip through.
 */

export interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Raw value, in the byte order of the file. */
  data: Bytes;
}

export interface Exif {
  little: boolean;
  ifd0: Entry[];
  exif: Entry[];
  gps: Entry[];
}

/** Bytes per value, by TIFF type (1 BYTE … 12 DOUBLE, 13 IFD). */
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const IFD = 13;

const TAG = {
  orientation: 0x0112,
  dateTime: 0x0132,
  xmp: 0x02bc,
  exifIfd: 0x8769,
  gpsIfd: 0x8825,
  colorSpace: 0xa001,
  width: 0xa002,
  height: 0xa003,
  latitude: 0x0002,
} as const;

/** Larger values are not details about a photo (embedded files, padding). */
const MAX_VALUE_BYTES = 16 * 1024;
const MAX_ENTRIES = 512;

const DATE_IFD0 = new Set<number>([TAG.dateTime]);
/** Original, digitized, their time zones and fractions of a second. */
const DATE_EXIF = new Set([0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292]);
const TEXT_IFD0 = new Set([
  0x010e, // ImageDescription
  0x013b, // Artist
  0x4746, // Rating
  0x8298, // Copyright
  0x9c9b,
  0x9c9c,
  0x9c9d,
  0x9c9e,
  0x9c9f, // Windows title, comment, author, keywords, subject
]);
const CAMERA_IFD0 = new Set([
  0x010f,
  0x0110, // Make, Model
  0x0131,
  0x013c, // Software, HostComputer
]);
const RESOLUTION_IFD0 = new Set([0x011a, 0x011b, 0x0128]);
/** User comment, camera owner. */
const TEXT_EXIF = new Set([0x9286, 0xa430]);
/** Exif tags that describe the old file, or that can't be checked. */
const DROPPED_EXIF = new Set<number>([
  0x9101,
  0x9102, // JPEG components and compression
  0x927c, // MakerNote
  0xa004,
  0xa005, // Related sound file, interoperability IFD
  TAG.colorSpace,
  TAG.width,
  TAG.height,
]);
/** The standard Exif tags: private ones are left out. */
const isStandardExif = (tag: number) => tag >= 0x829a && tag <= 0xa4ff;

export function readIfd(b: Bytes, offset: number, little: boolean): Entry[] {
  const view = viewOf(b);
  if (offset < 8 || offset + 2 > b.length) return [];
  const count = Math.min(view.getUint16(offset, little), MAX_ENTRIES);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const at = offset + 2 + i * 12;
    if (at + 12 > b.length) break;
    const type = view.getUint16(at + 2, little);
    const n = view.getUint32(at + 4, little);
    const size = (TYPE_SIZE[type] ?? 0) * n;
    if (size === 0) continue;
    const start = size <= 4 ? at + 8 : view.getUint32(at + 8, little);
    if (start + size > b.length) continue;
    entries.push({
      tag: view.getUint16(at, little),
      type,
      count: n,
      data: b.subarray(start, start + size),
    });
  }
  return entries;
}

export const find = (entries: Entry[], tag: number) => entries.find((e) => e.tag === tag);

export function numberOf(entry: Entry | undefined, little: boolean): number | null {
  if (entry?.type === SHORT) return viewOf(entry.data).getUint16(0, little);
  if (entry?.type === LONG || entry?.type === IFD) return viewOf(entry.data).getUint32(0, little);
  return null;
}

/** TIFF's 42, and what Olympus ("RO", "RS") and Panasonic RAW files have in its place. */
const TIFF_VERSIONS = new Set([42, 0x4f52, 0x5352, 0x55]);

/** Reads a TIFF structure: an EXIF block, a TIFF file or most RAW files. Null when it isn't one. */
export function parseExif(bytes: Bytes): Exif | null {
  if (bytes.length < 14) return null;
  const order = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0);
  if (order !== 'II' && order !== 'MM') return null;
  const little = order === 'II';
  const view = viewOf(bytes);
  if (!TIFF_VERSIONS.has(view.getUint16(2, little))) return null;
  const ifd0 = readIfd(bytes, view.getUint32(4, little), little);
  const sub = (tag: number) => {
    const offset = numberOf(find(ifd0, tag), little);
    return offset === null ? [] : readIfd(bytes, offset, little);
  };
  return { little, ifd0, exif: sub(TAG.exifIfd), gps: sub(TAG.gpsIfd) };
}

/** The XMP packet a TIFF file stores as a tag. */
export function xmpOfTiff(exif: Exif): Bytes | null {
  return find(exif.ifd0, TAG.xmp)?.data ?? null;
}

/** "2026:12:18 10:30:00", not the blanks or zeros some cameras write. */
const isRealDate = (e: Entry) => e.type === ASCII && /[1-9]/.test(String.fromCharCode(...e.data));

/**
 * The EXIF block for the converted file, with only what was asked for; null when nothing is left.
 * `rotated`: the pixels already follow the orientation (it is then written as "normal").
 */
export function selectExif(
  source: Exif,
  choice: MetadataChoice,
  output: { width: number; height: number; rotated: boolean },
): { bytes: Bytes; kept: Set<MetadataKind> } | null {
  const { little } = source;
  const kept = new Set<MetadataKind>();
  const all = choice.keep === 'all';
  const pick = (entries: Entry[], kindOf: (tag: number) => MetadataKind | 'silent' | null) =>
    entries.filter((e) => {
      if (e.data.length > MAX_VALUE_BYTES) return false;
      const kind = kindOf(e.tag);
      if (kind === null) return false;
      if (kind === 'date' && !isRealDate(e)) return false;
      if (kind !== 'silent') kept.add(kind);
      return true;
    });

  const ifd0 = pick(source.ifd0, (tag) => {
    if (DATE_IFD0.has(tag)) return 'date';
    if (!all) return null;
    if (TEXT_IFD0.has(tag)) return 'text';
    if (CAMERA_IFD0.has(tag)) return 'camera';
    return RESOLUTION_IFD0.has(tag) ? 'silent' : null;
  });
  const exif = pick(source.exif, (tag) => {
    if (DATE_EXIF.has(tag)) return 'date';
    if (!all || DROPPED_EXIF.has(tag) || !isStandardExif(tag)) return null;
    if (tag === 0x9000) return 'silent'; // ExifVersion
    return TEXT_EXIF.has(tag) ? 'text' : 'camera';
  });
  let gps: Entry[] = [];
  if (all && choice.location && find(source.gps, TAG.latitude)) {
    gps = source.gps.filter((e) => e.data.length <= MAX_VALUE_BYTES);
    kept.add('location');
  }

  const original = numberOf(find(source.ifd0, TAG.orientation), little) ?? 1;
  const orientation = output.rotated || original < 1 || original > 8 ? 1 : original;
  if (kept.size === 0 && orientation === 1) return null;

  const short = (tag: number, value: number): Entry => ({
    tag,
    type: SHORT,
    count: 1,
    data: u16(value, little),
  });
  const long = (tag: number, value: number): Entry => ({
    tag,
    type: LONG,
    count: 1,
    data: u32(value, little),
  });
  ifd0.push(short(TAG.orientation, orientation));
  if (all) {
    exif.push(
      short(TAG.colorSpace, 1), // The encoders write sRGB pixels.
      long(TAG.width, output.width),
      long(TAG.height, output.height),
    );
  }
  return { bytes: writeExif({ little, ifd0, exif, gps }), kept };
}

/** Bytes of an IFD placed at `offset`, its long values right after its entries. */
function writeIfd(entries: Entry[], offset: number, little: boolean): Bytes {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const table: Bytes[] = [u16(sorted.length, little)];
  const values: Bytes[] = [];
  let at = offset + 2 + sorted.length * 12 + 4;
  for (const e of sorted) {
    table.push(u16(e.tag, little), u16(e.type, little), u32(e.count, little));
    if (e.data.length <= 4) {
      table.push(concat(e.data, new Uint8Array(4 - e.data.length)));
    } else {
      table.push(u32(at, little));
      // Values start on an even offset.
      const padded = concat(e.data, new Uint8Array(e.data.length % 2));
      values.push(padded);
      at += padded.length;
    }
  }
  return concat(...table, u32(0, little), ...values);
}

export function writeExif({ little, ifd0, exif, gps }: Exif): Bytes {
  const pointer = (tag: number, value: number): Entry => ({
    tag,
    type: LONG,
    count: 1,
    data: u32(value, little),
  });
  const first = (exifAt: number, gpsAt: number) =>
    writeIfd(
      [
        ...ifd0,
        ...(exif.length > 0 ? [pointer(TAG.exifIfd, exifAt)] : []),
        ...(gps.length > 0 ? [pointer(TAG.gpsIfd, gpsAt)] : []),
      ],
      8,
      little,
    );
  // The size doesn't depend on the pointers' values: measure, then write.
  const exifAt = 8 + first(0, 0).length;
  const exifIfd = exif.length > 0 ? writeIfd(exif, exifAt, little) : new Uint8Array(0);
  const gpsAt = exifAt + exifIfd.length;
  return concat(
    fromAscii(little ? 'II' : 'MM'),
    u16(42, little),
    u32(8, little),
    first(exifAt, gpsAt),
    exifIfd,
    gps.length > 0 ? writeIfd(gps, gpsAt, little) : new Uint8Array(0),
  );
}
