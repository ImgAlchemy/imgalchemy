import type { FormatId } from '@imgalchemy/formats';

import { type Bytes, ascii, concat, viewOf } from '../metadata/bytes.ts';
import { find, parseExif } from '../metadata/exif.ts';
import { readBoxes } from '../metadata/isobmff.ts';
import { jpegSegments, pngChunks, psdResources, riffChunks } from '../metadata/walk.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/**
 * Colors of a file brought to sRGB, as browsers do with what they decode themselves. Phones take
 * their photos in Display P3: read as sRGB, they look dull. RGB profiles made of three primaries
 * and their curves (ICC.1, "matrix/TRC") are applied; the others, for printers, are not.
 */

const JPEG_ICC = 'ICC_PROFILE\0';
const TIFF_ICC = 0x8773;
const PSD_ICC = 1039;

/** XYZ (D50) to linear sRGB. */
export const TO_SRGB = [
  [3.1338561, -1.6168667, -0.4906146],
  [-0.9787684, 1.9161415, 0.033454],
  [0.0719453, -0.2289914, 1.4052427],
] as const;

/** Display P3 to XYZ (D50), one primary after the other: AVIF and HEIC may only give its number. */
const P3_PRIMARIES = [
  [0.515102, 0.241182, -0.00105],
  [0.291965, 0.692236, 0.041882],
  [0.157153, 0.066582, 0.784378],
];

type Curve = (value: number) => number;

/** Three primaries in XYZ, and the curve of each. */
interface Profile {
  primaries: readonly (readonly number[])[];
  curves: readonly Curve[];
}

const srgbCurve: Curve = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

async function inflate(data: Bytes): Promise<Bytes> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** AVIF and HEIC: a profile, or numbers that stand for well-known colors (ISO/IEC 23091-2). */
function heifColors(file: Bytes): Bytes | Profile | null {
  const inside = (body: Bytes | undefined, type: string, from = 0) =>
    body && readBoxes(body, from).find((box) => box.type === type)?.body;
  const list = inside(inside(inside(file, 'meta'), 'iprp', 4), 'ipco');
  const colors = list ? readBoxes(list).filter((box) => box.type === 'colr') : [];
  const profile = colors.find(({ body }) => ['prof', 'rICC'].includes(ascii(body, 0, 4)));
  if (profile) return profile.body.subarray(4);
  const numbers = colors[0] && viewOf(colors[0].body);
  // Primaries 12: Display P3. Curve 13: the one of sRGB.
  const isP3 = numbers && numbers.getUint16(4) === 12 && numbers.getUint16(6) === 13;
  return isP3 ? { primaries: P3_PRIMARIES, curves: [srgbCurve, srgbCurve, srgbCurve] } : null;
}

/** The profile of a JPEG: in parts when it is long, each with its number. */
export function iccOfJpeg(file: Bytes): Bytes | null {
  const parts = [...jpegSegments(file)]
    .filter(({ marker, body }) => marker === 0xe2 && ascii(body, 0, 12) === JPEG_ICC)
    .sort((a, b) => (a.body[12] ?? 0) - (b.body[12] ?? 0));
  return parts.length > 0 ? concat(...parts.map(({ body }) => body.subarray(14))) : null;
}

/** The colors that a file says its pixels are in, or null. */
async function colorsOf(file: Bytes, from: FormatId): Promise<Bytes | Profile | null> {
  switch (from) {
    case 'jpg':
      return iccOfJpeg(file);
    case 'png': {
      for (const { type, body } of pngChunks(file)) {
        // Its name, then the compression method.
        if (type === 'iCCP') return inflate(body.subarray(body.indexOf(0) + 2));
        if (type === 'IDAT') break;
      }
      return null;
    }
    case 'webp':
      return [...riffChunks(file)].find(({ type }) => type === 'ICCP')?.body ?? null;
    case 'avif':
    case 'heic':
      return heifColors(file);
    case 'psd':
      return [...psdResources(file)].find(({ id }) => id === PSD_ICC)?.body ?? null;
    case 'tiff': {
      const tiff = parseExif(file);
      return (tiff && find(tiff.ifd0, TIFF_ICC)?.data) ?? null;
    }
    default:
      return null;
  }
}

/** Reads an ICC profile. Null when it isn't a matrix/TRC profile for RGB. */
export function readProfile(icc: Bytes): Profile | null {
  if (ascii(icc, 16, 4) !== 'RGB ' || ascii(icc, 20, 4) !== 'XYZ ') return null;
  const view = viewOf(icc);
  const tags = new Map<string, number>();
  for (let i = 0, count = view.getUint32(128); i < count && i < 100; i++) {
    tags.set(ascii(icc, 132 + i * 12, 4), view.getUint32(136 + i * 12));
  }
  const fixed = (at: number) => view.getInt32(at) / 65536;
  const primaries: number[][] = [];
  const curves: Curve[] = [];
  for (const color of ['r', 'g', 'b']) {
    const xyz = tags.get(`${color}XYZ`);
    const trc = tags.get(`${color}TRC`);
    if (xyz === undefined || trc === undefined) return null;
    const curve = readCurve(icc, trc);
    if (!curve) return null;
    primaries.push([fixed(xyz + 8), fixed(xyz + 12), fixed(xyz + 16)]);
    curves.push(curve);
  }
  return { primaries, curves };
}

export function readCurve(icc: Bytes, at: number): Curve | null {
  const view = viewOf(icc);
  const type = ascii(icc, at, 4);
  if (type === 'curv') {
    const count = view.getUint32(at + 8);
    if (count === 0) return (v) => v;
    if (count === 1) {
      const gamma = view.getUint16(at + 12) / 256;
      return (v) => v ** gamma;
    }
    return (v) => {
      const place = v * (count - 1);
      const low = Math.min(count - 2, Math.floor(place));
      const a = view.getUint16(at + 12 + low * 2);
      const b = view.getUint16(at + 14 + low * 2);
      return (a + (b - a) * (place - low)) / 65535;
    };
  }
  if (type !== 'para') return null;
  const kind = view.getUint16(at + 8);
  const length = [1, 3, 4, 5, 7][kind];
  if (!length) return null;
  const p = Array.from({ length }, (_, i) => view.getInt32(at + 12 + i * 4) / 65536);
  const [g = 1, a = 1, b = 0] = p;
  const power: Curve = (v) => Math.max(0, a * v + b) ** g;
  const [, , , c = 0, d = 0, e = 0, f = 0] = p;
  if (kind === 0) return (v) => v ** g;
  if (kind === 1) return (v) => (v >= -b / a ? power(v) : 0);
  if (kind === 2) return (v) => (v >= -b / a ? power(v) + c : c);
  return (v) => (v >= d ? power(v) + e : c * v + f);
}

/** Linear light to a byte, in steps small enough for the darkest colors. */
const STEPS = 16384;
let encoded: Uint8ClampedArray | undefined;
function encodeTable(): Uint8ClampedArray {
  encoded ??= Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => {
    const v = i / STEPS;
    return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  });
  return encoded;
}

/** Changes RGBA pixels in place. */
export function applyProfile(data: Uint8ClampedArray, { primaries, curves }: Profile): void {
  const table = encodeTable();
  const linear = curves.map((curve) =>
    Float32Array.from({ length: 256 }, (_, i) => curve(i / 255)),
  );
  const [red, green, blue] = linear as [Float32Array, Float32Array, Float32Array];
  const m = TO_SRGB.flatMap((row) =>
    primaries.map((xyz) => STEPS * row.reduce((sum, v, i) => sum + v * (xyz[i] ?? 0), 0)),
  );
  const [rr = 0, rg = 0, rb = 0, gr = 0, gg = 0, gb = 0, br = 0, bg = 0, bb = 0] = m;
  const byte = (v: number) => table[v <= 0 ? 0 : v >= STEPS ? STEPS : Math.round(v)] as number;
  for (let i = 0; i < data.length; i += 4) {
    const r = red[data[i] as number] as number;
    const g = green[data[i + 1] as number] as number;
    const b = blue[data[i + 2] as number] as number;
    data[i] = byte(rr * r + rg * g + rb * b);
    data[i + 1] = byte(gr * r + gg * g + gb * b);
    data[i + 2] = byte(br * r + bg * g + bb * b);
  }
}

/** Most profiles are sRGB itself: a few colors tell, instead of going through every pixel. */
function changesColors(profile: Profile): boolean {
  const colors = [
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 128, 128, 128, 255, 40, 90, 200, 255,
  ];
  const after = Uint8ClampedArray.from(colors);
  applyProfile(after, profile);
  return colors.some((value, i) => Math.abs(value - (after[i] ?? 0)) > 2);
}

/** The pixels of a file, in sRGB. Changed in place. */
export async function toSrgb(img: Pixels, input: ArrayBuffer, from: FormatId): Promise<Pixels> {
  try {
    const found = await colorsOf(new Uint8Array(input), from);
    const profile = found instanceof Uint8Array ? readProfile(found) : found;
    if (profile && changesColors(profile)) applyProfile(img.data, profile);
  } catch {
    // A damaged profile: the colors stay as they are.
  }
  return img;
}
