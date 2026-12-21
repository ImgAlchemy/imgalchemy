import type { Pixels } from '../pipeline/pixels.ts';
import { type Rect, blank, clear, copy, draw } from './canvas.ts';
import { type Animation, type Bytes, type DecodeStill, normalDelay } from './types.ts';

interface Chunk {
  type: string;
  body: Bytes;
}

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

const u32 = (b: Bytes, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
const u16 = (b: Bytes, at: number) => new DataView(b.buffer, b.byteOffset).getUint16(at);

function chunks(b: Bytes): Chunk[] {
  const list: Chunk[] = [];
  for (let at = 8; at + 12 <= b.length;) {
    const size = u32(b, at);
    list.push({
      type: String.fromCharCode(...b.subarray(at + 4, at + 8)),
      body: b.subarray(at + 8, at + 8 + size),
    });
    at += 12 + size;
  }
  return list;
}

function chunk(type: string, ...parts: Bytes[]): Bytes {
  const length = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  let crc = 0xffffffff;
  for (let i = 4; i < at; i++) crc = (CRC_TABLE[(crc ^ (out[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  view.setUint32(at, (crc ^ 0xffffffff) >>> 0);
  return out;
}

const file = (parts: readonly Bytes[]): Bytes => {
  const all = [SIGNATURE, ...parts];
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const numbers = (...values: number[]): Bytes => {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value));
  return out;
};

/** IHDR with another size. */
const resized = (ihdr: Bytes, width: number, height: number) =>
  chunk('IHDR', numbers(width, height), ihdr.subarray(8));

interface Block extends Rect {
  data: Bytes[];
  dispose: number;
  blend: boolean;
}

/** Reads an animated PNG (APNG); null for an ordinary PNG. */
export function readApng(b: Bytes, decode: DecodeStill): Animation | null {
  const all = chunks(b);
  const ihdr = all.find((c) => c.type === 'IHDR')?.body;
  const actl = all.find((c) => c.type === 'acTL')?.body;
  if (!ihdr || !actl || actl.length < 8) return null;
  const width = u32(ihdr, 0);
  const height = u32(ihdr, 4);
  const blocks: Block[] = [];
  const delays: number[] = [];
  /** Palette, transparency and colors, needed by every frame. */
  const shared: Bytes[] = [];
  let seenData = false;
  for (const { type, body } of all) {
    const current = blocks.at(-1);
    if (type === 'fcTL' && body.length >= 26) {
      blocks.push({
        width: u32(body, 4),
        height: u32(body, 8),
        x: u32(body, 12),
        y: u32(body, 16),
        dispose: body[24] ?? 0,
        blend: body[25] === 1,
        data: [],
      });
      delays.push(normalDelay((u16(body, 20) * 1000) / (u16(body, 22) || 100)));
    } else if (type === 'IDAT') {
      seenData = true;
      // Without a fcTL before it, this is a still picture for old viewers: not a frame.
      current?.data.push(body);
    } else if (type === 'fdAT') {
      current?.data.push(body.subarray(4));
    } else if (!seenData && !['IHDR', 'acTL'].includes(type)) {
      shared.push(chunk(type, body));
    }
  }
  const usable = blocks.filter((block) => block.data.length > 0);
  if (usable.length < 2 || usable.length !== blocks.length) return null;

  async function* frames(): AsyncGenerator<Pixels> {
    const canvas = blank(width, height);
    for (const [i, block] of usable.entries()) {
      const still = file([
        resized(ihdr as Bytes, block.width, block.height),
        ...shared,
        chunk('IDAT', ...block.data),
        chunk('IEND'),
      ]);
      const before = block.dispose === 2 && i > 0 ? copy(canvas) : null;
      draw(canvas, await decode(still, 'png'), block.x, block.y, block.blend);
      yield copy(canvas);
      if (before) canvas.data.set(before.data);
      else if (block.dispose > 0) clear(canvas, block);
    }
  }
  return { width, height, plays: u32(actl, 4), delays, frames };
}

/** Joins still PNG files (all 8-bit RGBA) into an APNG. Each picture replaces its rectangle. */
export class ApngWriter {
  private ihdr: Bytes | null = null;
  private sequence = 0;
  private count = 0;
  private readonly parts: Bytes[] = [];

  add(still: ArrayBuffer, rect: Rect, delay: number): void {
    const all = chunks(new Uint8Array(still));
    this.ihdr ??= all.find((c) => c.type === 'IHDR')?.body ?? null;
    const timing = new Uint8Array(6);
    const view = new DataView(timing.buffer);
    view.setUint16(0, Math.min(0xffff, Math.round(delay)));
    view.setUint16(2, 1000);
    // Bytes 4 and 5: nothing cleared afterwards, pixels replaced rather than blended.
    this.parts.push(
      chunk('fcTL', numbers(this.sequence++, rect.width, rect.height, rect.x, rect.y), timing),
    );
    for (const { body } of all.filter((c) => c.type === 'IDAT')) {
      this.parts.push(
        this.count === 0 ? chunk('IDAT', body) : chunk('fdAT', numbers(this.sequence++), body),
      );
    }
    this.count++;
  }

  finish(width: number, height: number, plays: number): ArrayBuffer {
    if (!this.ihdr) throw new Error('No frames.');
    return file([
      resized(this.ihdr, width, height),
      chunk('acTL', numbers(this.count, plays)),
      ...this.parts,
      chunk('IEND'),
    ]).buffer as ArrayBuffer;
  }
}
