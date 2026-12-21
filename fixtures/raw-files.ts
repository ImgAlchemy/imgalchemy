import { type Bytes, concat, fromAscii, u16, u32 } from '../packages/core/src/metadata/bytes.ts';

/**
 * Small camera RAW files for the tests, built here so no third-party photo is needed: the real
 * containers (TIFF, CR3 boxes, RAF header) with made-up sensor data around a JPEG.
 */

type Value = number | number[] | Bytes | string;
/** Tag → value. Numbers are LONGs, text is ASCII, bytes are UNDEFINED. */
export type Tags = Record<number, Value>;

/** Sensor data: never a JPEG marker. */
const sensor = (length: number): Bytes => new Uint8Array(length).map((_, i) => (i * 7) % 251);

function ifd(tags: Tags, at: number, next: number, little: boolean): Bytes {
  const rows = Object.entries(tags);
  const table: Bytes[] = [u16(rows.length, little)];
  const values: Bytes[] = [];
  let valueAt = at + 2 + rows.length * 12 + 4;
  for (const [tag, value] of rows) {
    const [type, count, data] =
      typeof value === 'number'
        ? [4, 1, u32(value, little)]
        : typeof value === 'string'
          ? [2, value.length + 1, fromAscii(`${value}\0`)]
          : Array.isArray(value)
            ? [4, value.length, concat(...value.map((v) => u32(v, little)))]
            : [7, value.length, value];
    table.push(u16(Number(tag), little), u16(type, little), u32(count, little));
    if (data.length <= 4) {
      table.push(concat(data, new Uint8Array(4 - data.length)));
    } else {
      table.push(u32(valueAt, little));
      values.push(data);
      valueAt += data.length;
    }
  }
  return concat(...table, u32(next, little), ...values);
}

interface TiffOptions {
  little?: boolean;
  /** In place of TIFF's 42 (ORF, RW2). */
  version?: number;
}

/**
 * IFDs one after the other, each linked to the next one, then `blocks`. The tags are given the
 * position of each IFD and each block.
 */
export function tiffFile(
  ifds: Array<(ifdAt: number[], blockAt: number[]) => Tags>,
  blocks: Bytes[],
  { little = true, version = 42 }: TiffOptions = {},
): Bytes {
  const build = (ifdAt: number[], blockAt: number[]) =>
    ifds.map((tags, i) => ifd(tags(ifdAt, blockAt), ifdAt[i] ?? 0, ifdAt[i + 1] ?? 0, little));
  const positions = (parts: Bytes[], from: number) => {
    let at = from;
    return parts.map((part) => (at += part.length) - part.length);
  };
  // Sizes don't depend on the positions: measure, then write.
  const measured = build(
    ifds.map(() => 0),
    blocks.map(() => 0),
  );
  const ifdAt = positions(measured, 8);
  const end = 8 + measured.reduce((sum, part) => sum + part.length, 0);
  return concat(
    fromAscii(little ? 'II' : 'MM'),
    u16(version, little),
    u32(8, little),
    ...build(ifdAt, positions(blocks, end)),
    ...blocks,
  );
}

const CAMERA: Tags = { 0x010f: 'TestCam', 0x0110: 'TestCam One', 0x0132: '2024:07:14 18:30:05' };

/** Nikon: big-endian, the large JPEG in a sub-IFD next to the sensor data. */
export const nef = (jpeg: Bytes, small: Bytes, orientation = 1): Bytes =>
  tiffFile(
    [
      (at) => ({ ...CAMERA, 0x0112: orientation, 0x014a: [at[1] ?? 0, at[2] ?? 0] }),
      (_, block) => ({ 0x0103: 6, 0x0201: block[0] ?? 0, 0x0202: jpeg.length }),
      (_, block) => ({ 0x0103: 34713, 0x0106: 32803, 0x0111: block[2] ?? 0, 0x0117: 5000 }),
      (_, block) => ({ 0x0201: block[1] ?? 0, 0x0202: small.length }),
    ],
    [jpeg, small, sensor(5000)],
    { little: false },
  );

/** Canon CR2: the JPEG is the strip of the first IFD; the sensor data is a lossless JPEG. */
export const cr2 = (jpeg: Bytes, lossless: Bytes): Bytes =>
  tiffFile(
    [
      (_, block) => ({
        ...CAMERA,
        0x0103: 6,
        0x0111: block[0] ?? 0,
        0x0112: 1,
        0x0117: jpeg.length,
      }),
      (_, block) => ({ 0x0103: 6, 0x0111: block[1] ?? 0, 0x0117: lossless.length }),
    ],
    [jpeg, lossless],
  );

/** DNG: `tile` is sensor data compressed as JPEG, `preview` may be missing. */
export const dng = (preview: Bytes | null, tile: Bytes): Bytes =>
  tiffFile(
    [
      (at) => ({ ...CAMERA, 0x0112: 1, 0x014a: at.slice(1), 0xc612: Uint8Array.of(1, 4, 0, 0) }),
      (_, block) => ({
        0x0103: 7,
        0x0106: 34892,
        0x0111: block[0] ?? 0,
        0x0117: tile.length,
      }),
      ...(preview
        ? [
            (_: number[], block: number[]): Tags => ({
              0x0103: 7,
              0x0106: 6,
              0x0111: block[1] ?? 0,
              0x0117: preview.length,
            }),
          ]
        : []),
    ],
    [tile, ...(preview ? [preview] : [])],
  );

/** Panasonic: the JPEG is the value of a tag. */
export const rw2 = (jpeg: Bytes): Bytes =>
  tiffFile([() => ({ 0x002e: jpeg, 0x0112: 1 })], [sensor(3000)], { version: 0x55 });

/** Olympus: the JPEG is only known to the maker note, which points to it in its own way. */
export const orf = (jpeg: Bytes): Bytes =>
  tiffFile([() => ({ ...CAMERA, 0x0112: 8 })], [sensor(700), jpeg, sensor(3000)], {
    version: 0x4f52,
  });

/** Fujifilm: big-endian header of its own. */
export const raf = (jpeg: Bytes): Bytes => {
  const head = new Uint8Array(148);
  head.set(fromAscii('FUJIFILMCCD-RAW 0201'));
  head.set(u32(148), 84);
  head.set(u32(jpeg.length), 88);
  return concat(head, jpeg, sensor(3000));
};

const box = (type: string, ...parts: Bytes[]): Bytes => {
  const body = concat(...parts);
  return concat(u32(body.length + 8), fromAscii(type), body);
};

/** Canon CR3: MP4 boxes, the metadata in three small TIFF structures, the JPEG in `mdat`. */
export const cr3 = (jpeg: Bytes, orientation = 1): Bytes => {
  const uuid = Uint8Array.from('85c0b687820f11e08111f4ce462b6a48'.match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
  const canon = box(
    'uuid',
    uuid,
    box('CMT1', tiffFile([() => ({ ...CAMERA, 0x0112: orientation })], [])),
    box('CMT2', tiffFile([() => ({ 0x9003: '2024:07:14 18:30:05' })], [])),
  );
  return concat(
    box('ftyp', fromAscii('crx \0\0\0\x01crx isom')),
    box('moov', canon),
    box('mdat', jpeg, sensor(3000)),
  );
};

/** Only the header of a JPEG, for tests that never show it. `sof` 0xc3: lossless. */
export const jpegHeader = (width: number, height: number, sof = 0xc0): Bytes =>
  concat(
    Uint8Array.of(0xff, 0xd8, 0xff, sof, 0, 11, 8),
    u16(height),
    u16(width),
    Uint8Array.of(
      1,
      1,
      0x11,
      0,
      0xff,
      0xda,
      0,
      8,
      1,
      1,
      0,
      0,
      63,
      0,
      1,
      2,
      3,
      0xff,
      0,
      4,
      0xff,
      0xd9,
    ),
  );
