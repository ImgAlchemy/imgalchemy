import { readGif } from '../animation/gif.ts';
import { viewOf } from '../metadata/bytes.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { decodePng } from './jsquash.ts';

/** GIF, BMP and ICO without a browser. Null: damaged, or a variant that isn't read. */

export async function decodeGif(input: ArrayBuffer): Promise<Pixels | null> {
  const animation = readGif(new Uint8Array(input), 1);
  if (!animation) return null;
  for await (const { data, width, height } of animation.frames()) {
    return { data: data.slice(), width, height };
  }
  return null;
}

export async function decodeBmp(input: ArrayBuffer): Promise<Pixels | null> {
  const file = new Uint8Array(input);
  if (file.length < 26 || file[0] !== 0x42 || file[1] !== 0x4d) return null;
  return readDib(file.subarray(14), viewOf(file).getUint32(10, true) - 14);
}

/** Moves the bits of a mask to a byte. */
function channel(mask: number): (value: number) => number {
  if (mask === 0) return () => 0;
  const shift = 31 - Math.clz32(mask & -mask);
  const max = mask >>> shift;
  return (value) => (((value & mask) >>> shift) * 255) / max;
}

/**
 * The picture that BMP and ICO files share: a header, a palette, then rows from the bottom up.
 * `icon`: half of the height is a mask of the transparent pixels, which follows the picture.
 */
function readDib(dib: Uint8Array, pixelsAt: number | null, icon = false): Pixels | null {
  const view = viewOf(dib);
  const header = view.getUint32(0, true);
  // The oldest header is shorter, and its palette has 3 bytes a color.
  const old = header === 12;
  const width = old ? view.getUint16(4, true) : view.getInt32(4, true);
  const rows = old ? view.getInt16(6, true) : view.getInt32(8, true);
  const height = icon ? Math.abs(rows) / 2 : Math.abs(rows);
  const depth = view.getUint16(old ? 10 : 14, true);
  const compression = old ? 0 : view.getUint32(16, true);
  if (width <= 0 || height <= 0 || !Number.isInteger(height) || width * height > 2 ** 28) {
    return null;
  }
  if (![1, 4, 8, 16, 24, 32].includes(depth) || ![0, 3, 6].includes(compression)) return null;

  let paletteAt = header;
  let masks = depth === 16 ? [0x7c00, 0x3e0, 0x1f, 0] : [0xff0000, 0xff00, 0xff, 0];
  if (compression !== 0) {
    masks = [40, 44, 48].map((at) => view.getUint32(at, true));
    masks.push(compression === 6 || header >= 56 ? view.getUint32(52, true) : 0);
    if (header === 40) paletteAt += compression === 6 ? 16 : 12;
  } else if (icon && depth === 32) {
    masks[3] = 0xff000000;
  }
  const colors = depth > 8 ? 0 : (old ? 0 : view.getUint32(32, true)) || 2 ** depth;
  const entry = old ? 3 : 4;
  const start = pixelsAt ?? paletteAt + colors * entry;
  const stride = Math.ceil((width * depth) / 32) * 4;
  if (start + stride * height > dib.length) return null;

  const [red, green, blue, alpha] = masks.map(channel) as [
    (v: number) => number,
    (v: number) => number,
    (v: number) => number,
    (v: number) => number,
  ];
  const opaque = !masks[3];
  const data = new Uint8ClampedArray(width * height * 4);
  let visible = false;
  for (let y = 0; y < height; y++) {
    const row = start + stride * (rows > 0 ? height - 1 - y : y);
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      if (depth <= 8) {
        const byte = dib[row + ((x * depth) >> 3)] ?? 0;
        const index = (byte >> (8 - depth - ((x * depth) & 7))) & (2 ** depth - 1);
        const at = paletteAt + index * entry;
        data.set([dib[at + 2] ?? 0, dib[at + 1] ?? 0, dib[at] ?? 0, 255], to);
        continue;
      }
      if (depth === 24) {
        const at = row + x * 3;
        data.set([dib[at + 2] ?? 0, dib[at + 1] ?? 0, dib[at] ?? 0, 255], to);
        continue;
      }
      const value =
        depth === 16 ? view.getUint16(row + x * 2, true) : view.getUint32(row + x * 4, true);
      const a = opaque ? 255 : alpha(value);
      if (a > 0) visible = true;
      data.set([red(value), green(value), blue(value), a], to);
    }
  }
  if (!icon) return { data, width, height };

  // Icons with an alpha channel don't need their mask; many leave the channel empty.
  if (depth === 32 && visible) return { data, width, height };
  const maskAt = start + stride * height;
  const maskStride = Math.ceil(width / 32) * 4;
  for (let y = 0; y < height; y++) {
    const row = maskAt + maskStride * (height - 1 - y);
    for (let x = 0; x < width; x++) {
      const hidden = ((dib[row + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      data[(y * width + x) * 4 + 3] = hidden ? 0 : 255;
    }
  }
  return { data, width, height };
}

/** The largest picture of an icon, with the most colors. */
export async function decodeIco(input: ArrayBuffer): Promise<Pixels | null> {
  const file = new Uint8Array(input);
  if (file.length < 22) return null;
  const view = viewOf(file);
  const count = view.getUint16(4, true);
  let best: { weight: number; size: number; at: number } | null = null;
  for (let i = 0, at = 6; i < count && at + 16 <= file.length; i++, at += 16) {
    const weight = (file[at] || 256) * (file[at + 1] || 256) * 64 + view.getUint16(at + 6, true);
    if (best && weight <= best.weight) continue;
    best = { weight, size: view.getUint32(at + 8, true), at: view.getUint32(at + 12, true) };
  }
  if (!best) return null;
  const picture = file.slice(best.at, best.at + best.size);
  return picture[0] === 0x89 ? decodePng(picture.buffer) : readDib(picture, null, true);
}
