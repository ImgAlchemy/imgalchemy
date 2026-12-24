import type { Pixels } from '../pipeline/pixels.ts';
import { type Rect, blank, clear, copy, draw } from './canvas.ts';
import { type Animation, type Bytes, normalDelay } from './types.ts';

/** Largest image a block may claim: damaged files announce absurd sizes. */
const MAX_PIXELS = 268_435_456;

/** One image block of the file, not decoded yet. */
interface Block extends Rect {
  palette: Bytes;
  interlaced: boolean;
  transparent: number;
  dispose: number;
  /** Where its LZW data starts. */
  at: number;
}

/** Reads an animated GIF; null when it has fewer frames than that, or isn't a GIF. */
export function readGif(b: Bytes, fewest = 2): Animation | null {
  if (b.length < 13 || String.fromCharCode(...b.subarray(0, 3)) !== 'GIF') return null;
  const u16 = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
  const width = u16(6);
  const height = u16(8);
  if (!width || !height || width * height > MAX_PIXELS) return null;
  let at = 13;
  const colorTable = (packed: number): Bytes | null => {
    if (!(packed & 0x80)) return null;
    const size = 3 * 2 ** ((packed & 7) + 1);
    at += size;
    return b.subarray(at - size, at);
  };
  const global = colorTable(b[10] ?? 0);
  const blocks: Block[] = [];
  const delays: number[] = [];
  let plays = 1;
  let control = { transparent: -1, dispose: 0, delay: 0 };
  const skipSubBlocks = () => {
    while (at < b.length) {
      const size = b[at] ?? 0;
      at += 1 + size;
      if (size === 0) return;
    }
  };

  while (at < b.length) {
    const introducer = b[at];
    if (introducer === 0x21) {
      const label = b[at + 1];
      if (label === 0xf9) {
        const packed = b[at + 3] ?? 0;
        control = {
          transparent: packed & 1 ? (b[at + 6] ?? -1) : -1,
          dispose: (packed >> 2) & 7,
          delay: u16(at + 4) * 10,
        };
      } else if (label === 0xff) {
        const name = String.fromCharCode(...b.subarray(at + 3, at + 14));
        // The count is the number of repeats after the first play; 0 = forever.
        if ((name === 'NETSCAPE2.0' || name === 'ANIMEXTS1.0') && b[at + 15] === 1) {
          const repeats = u16(at + 16);
          plays = repeats === 0 ? 0 : repeats + 1;
        }
      }
      at += 2;
      skipSubBlocks();
    } else if (introducer === 0x2c) {
      const rect = { x: u16(at + 1), y: u16(at + 3), width: u16(at + 5), height: u16(at + 7) };
      const packed = b[at + 9] ?? 0;
      at += 10;
      const palette = colorTable(packed) ?? global ?? new Uint8Array(0);
      if (at >= b.length) break;
      if (rect.width * rect.height > MAX_PIXELS) return null;
      blocks.push({
        ...rect,
        palette,
        interlaced: (packed & 0x40) !== 0,
        transparent: control.transparent,
        dispose: control.dispose,
        at,
      });
      delays.push(normalDelay(control.delay));
      control = { transparent: -1, dispose: 0, delay: 0 };
      at += 1;
      skipSubBlocks();
    } else {
      break; // 0x3b: the end, or damaged data.
    }
  }
  if (blocks.length < fewest) return null;

  async function* frames() {
    const canvas = blank(width, height);
    for (const block of blocks) {
      const before = block.dispose === 3 ? copy(canvas) : null;
      draw(canvas, decodeBlock(b, block), block.x, block.y, true);
      yield copy(canvas);
      if (before) canvas.data.set(before.data);
      else if (block.dispose === 2) clear(canvas, block);
    }
  }
  return { width, height, plays, delays, frames };
}

function decodeBlock(b: Bytes, block: Block): Pixels {
  const { width, height, palette, transparent } = block;
  const indexes = lzwDecode(b, block.at, width * height);
  const img = blank(width, height);
  const rows = block.interlaced ? interlacedRows(height) : null;
  for (let y = 0; y < height; y++) {
    let to = (rows?.[y] ?? y) * width * 4;
    for (let i = y * width, end = i + width; i < end; i++, to += 4) {
      const color = indexes[i] ?? 0;
      if (color === transparent || color === NOT_WRITTEN) continue;
      img.data[to] = palette[color * 3] ?? 0;
      img.data[to + 1] = palette[color * 3 + 1] ?? 0;
      img.data[to + 2] = palette[color * 3 + 2] ?? 0;
      img.data[to + 3] = 255;
    }
  }
  return img;
}

function interlacedRows(height: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ] as const) {
    for (let y = start; y < height; y += step) rows.push(y);
  }
  return rows;
}

/** Pixels missing from a cut-off file stay transparent. */
const NOT_WRITTEN = 0xffff;

function lzwDecode(b: Bytes, start: number, length: number): Uint16Array {
  const out = new Uint16Array(length).fill(NOT_WRITTEN);
  const minBits = b[start] ?? 0;
  if (minBits < 1 || minBits > 11) return out;
  const clearCode = 1 << minBits;
  const endCode = clearCode + 1;
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const lengths = new Uint16Array(4096);
  for (let i = 0; i < clearCode; i++) {
    suffix[i] = i;
    lengths[i] = 1;
  }
  let next = endCode + 1;
  let bits = minBits + 1;
  let previous = -1;
  let written = 0;
  let buffer = 0;
  let available = 0;
  let at = start + 1;
  let left = b[at++] ?? 0; // Bytes left in this sub-block.

  while (left > 0 && written < length) {
    while (available < bits) {
      if (left === 0) {
        left = b[at++] ?? 0;
        if (left === 0) return out;
      }
      buffer |= (b[at++] ?? 0) << available;
      available += 8;
      left--;
      if (at > b.length) return out;
    }
    const code = buffer & ((1 << bits) - 1);
    buffer >>>= bits;
    available -= bits;
    if (left === 0) left = b[at++] ?? 0;

    if (code === clearCode) {
      next = endCode + 1;
      bits = minBits + 1;
      previous = -1;
    } else if (code === endCode) {
      return out;
    } else {
      if (code > next || (code === next && previous === -1)) return out; // Damaged.
      const isNew = code === next;
      // The chain of a code gives its pixels from last to first.
      let walk = isNew ? previous : code;
      const size = (lengths[walk] ?? 0) + (isNew ? 1 : 0);
      let to = written + size - 1;
      if (isNew) to--;
      let first: number;
      for (;;) {
        first = suffix[walk] ?? 0;
        if (to < length) out[to] = first;
        to--;
        if ((lengths[walk] ?? 1) <= 1) break;
        walk = prefix[walk] ?? 0;
      }
      if (isNew && written + size - 1 < length) out[written + size - 1] = first;
      written += size;
      if (previous !== -1 && next < 4096) {
        prefix[next] = previous;
        suffix[next] = first;
        lengths[next] = (lengths[previous] ?? 0) + 1;
        next++;
        if (next === 1 << bits && bits < 12) bits++;
      }
      previous = code;
    }
    if (left === 0 && available < bits) return out;
  }
  return out;
}
