import type { Pixels } from '../pipeline/pixels.ts';
import { type Rect, blank, clear, copy, draw } from './canvas.ts';
import { type Animation, type Bytes, type DecodeStill, normalDelay } from './types.ts';

interface Chunk {
  type: string;
  body: Bytes;
}

const concat = (parts: readonly Bytes[]): Bytes => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const u24 = (b: Bytes, at: number) =>
  (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);
const le = (value: number, size: number): number[] =>
  Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) & 0xff);

function chunks(b: Bytes, start: number): Chunk[] {
  const list: Chunk[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.length);
  for (let at = start; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true);
    list.push({
      type: String.fromCharCode(...b.subarray(at, at + 4)),
      body: b.subarray(at + 8, at + 8 + size),
    });
    at += 8 + size + (size % 2);
  }
  return list;
}

const chunk = (type: string, body: Bytes): Bytes =>
  concat([
    Uint8Array.from([...type].map((c) => c.charCodeAt(0)).concat(le(body.length, 4))),
    body,
    new Uint8Array(body.length % 2),
  ]);

const file = (parts: readonly Bytes[]): Bytes => {
  const body = concat([Uint8Array.from([0x57, 0x45, 0x42, 0x50]), ...parts]); // "WEBP"
  return chunk('RIFF', body);
};

const header = (flags: number, width: number, height: number): Bytes =>
  chunk('VP8X', Uint8Array.from([flags, 0, 0, 0, ...le(width - 1, 3), ...le(height - 1, 3)]));

const ALPHA = 0x10;
const ANIMATION = 0x02;
/** The chunks that hold pixels. */
const IMAGE = new Set(['ALPH', 'VP8 ', 'VP8L']);

interface Block extends Rect {
  image: Chunk[];
  blend: boolean;
  dispose: boolean;
}

/** Reads an animated WebP; null when it has a single picture. */
export function readWebp(b: Bytes, decode: DecodeStill): Animation | null {
  const all = chunks(b, 12);
  const head = all.find((c) => c.type === 'VP8X')?.body;
  if (!head || !((head[0] ?? 0) & ANIMATION)) return null;
  const width = u24(head, 4) + 1;
  const height = u24(head, 7) + 1;
  const anim = all.find((c) => c.type === 'ANIM')?.body;
  const plays = anim ? (anim[4] ?? 0) | ((anim[5] ?? 0) << 8) : 0;
  const delays: number[] = [];
  const blocks = all.flatMap(({ type, body }): Block[] => {
    if (type !== 'ANMF' || body.length < 16) return [];
    delays.push(normalDelay(u24(body, 12)));
    const flags = body[15] ?? 0;
    return [
      {
        x: u24(body, 0) * 2,
        y: u24(body, 3) * 2,
        width: u24(body, 6) + 1,
        height: u24(body, 9) + 1,
        image: chunks(body, 16).filter((c) => IMAGE.has(c.type)),
        blend: (flags & 2) === 0,
        dispose: (flags & 1) !== 0,
      },
    ];
  });
  if (blocks.length < 2) return null;

  async function* frames(): AsyncGenerator<Pixels> {
    const canvas = blank(width, height);
    for (const block of blocks) {
      const alpha = block.image.some((c) => c.type === 'ALPH');
      const still = file([
        ...(alpha ? [header(ALPHA, block.width, block.height)] : []),
        ...block.image.map((c) => chunk(c.type, c.body)),
      ]);
      draw(canvas, await decode(still, 'webp'), block.x, block.y, block.blend);
      yield copy(canvas);
      if (block.dispose) clear(canvas, block);
    }
  }
  return { width, height, plays, delays, frames };
}

/** Joins still WebP files into an animation. Each picture replaces its rectangle. */
export class WebpWriter {
  private readonly parts: Bytes[] = [];

  /** `rect` starts on even coordinates: the format stores halves. */
  add(still: ArrayBuffer, rect: Rect, delay: number): void {
    const image = chunks(new Uint8Array(still), 12).filter((c) => IMAGE.has(c.type));
    this.parts.push(
      chunk(
        'ANMF',
        concat([
          Uint8Array.from([
            ...le(rect.x / 2, 3),
            ...le(rect.y / 2, 3),
            ...le(rect.width - 1, 3),
            ...le(rect.height - 1, 3),
            ...le(Math.min(0xffffff, Math.round(delay)), 3),
            2, // No blending, nothing cleared afterwards.
          ]),
          ...image.map((c) => chunk(c.type, c.body)),
        ]),
      ),
    );
  }

  finish(width: number, height: number, plays: number): ArrayBuffer {
    const anim = Uint8Array.from([0, 0, 0, 0, ...le(Math.min(0xffff, plays), 2)]);
    // The alpha flag is only a hint: always set, so no decoder drops it.
    return file([header(ALPHA | ANIMATION, width, height), chunk('ANIM', anim), ...this.parts])
      .buffer;
  }
}
