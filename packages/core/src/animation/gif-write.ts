import { PaletteMapper } from './palette.ts';
import type { Frame } from './types.ts';

/** Pixels looked at to choose the palette, over the whole animation. */
const PALETTE_SAMPLES = 300_000;

/**
 * Choosing a palette takes time that grows with the square of the shades to compare: very
 * colorful pictures are compared more coarsely (0.1 s instead of 10).
 */
const MAX_SHADES = 6000;

function precision(samples: readonly number[]): 'rgb565' | 'rgb444' {
  const shades = new Set<number>();
  for (let i = 0; i < samples.length && shades.size <= MAX_SHADES; i += 4) {
    const [r = 0, g = 0, b = 0] = [samples[i], samples[i + 1], samples[i + 2]];
    shades.add(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
  }
  return shades.size > MAX_SHADES ? 'rgb444' : 'rgb565';
}

export interface GifOptions {
  /** Pixels in all frames together, to spread the palette samples. */
  total: number;
  /** 2–256. */
  colors: number;
  dither: boolean;
  /** Times it plays, 0 = forever. */
  plays: number;
}

/**
 * Writes a GIF, still or animated, with gifenc (MIT) and one palette shared by all frames. The
 * frames are read twice: to choose the colors, then to write them.
 */
export async function writeGif(
  frames: () => AsyncIterable<Frame>,
  { total, colors, dither, plays }: GifOptions,
): Promise<ArrayBuffer> {
  const { GIFEncoder, quantize } = await import('gifenc');
  const wanted = Math.min(256, Math.max(2, Math.round(colors)));
  const samples: number[] = [];
  const stride = Math.ceil(total / PALETTE_SAMPLES) | 1;
  /** Every color met, as long as the palette can hold them all: the GIF is then exact. */
  const distinct = new Set<number>();
  const seen = new Uint8Array(1 << 24);
  let count = 0;
  let seeThrough = false;
  let disappears = false;
  let offset = 0;
  let previous: Frame | null = null;
  for await (const frame of frames()) {
    count++;
    const { data } = frame;
    for (let at = 0; at < data.length; at += 4) {
      if ((data[at + 3] ?? 0) < 128) {
        seeThrough = true;
        if (previous && (previous.data[at + 3] ?? 0) >= 128) disappears = true;
      } else if (distinct.size <= wanted) {
        const color = ((data[at] ?? 0) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at + 2] ?? 0);
        if (seen[color] === 0) {
          seen[color] = 1;
          distinct.add(color);
        }
      }
    }
    for (; offset < data.length / 4; offset += stride) {
      const at = offset * 4;
      if ((data[at + 3] ?? 0) < 128) continue;
      samples.push(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0, 255);
    }
    offset -= data.length / 4;
    previous = frame;
  }

  // One entry stands for "transparent", or "same as before" in an animation.
  const reserved = seeThrough || count > 1 ? 1 : 0;
  const most = wanted - reserved;
  const exact = distinct.size <= most;
  const palette = exact
    ? [...distinct].map((c) => [c >> 16, (c >> 8) & 255, c & 255])
    : quantize(Uint8Array.from(samples), most, { format: precision(samples) }).map((c) =>
        c.slice(0, 3),
      );
  if (palette.length === 0) palette.push([0, 0, 0]);
  const transparentIndex = reserved ? palette.length : -1;
  const table = reserved ? [...palette, [0, 0, 0]] : palette;
  const mapper = new PaletteMapper(palette, exact);

  const gif = GIFEncoder();
  let first = true;
  let late = 0;
  previous = null;
  for await (const frame of frames()) {
    // GIF can only draw over what is there. When pixels must disappear, every frame is whole and
    // cleared afterwards; otherwise only the changes are drawn.
    const before = disappears ? undefined : (previous ?? undefined);
    const index = mapper.map(frame, Math.max(0, transparentIndex), dither && !exact, before);
    // Delays are stored in hundredths of a second: what rounding loses goes to the next frame.
    const delay = Math.min(655_350, Math.max(20, Math.round((frame.delay + late) / 10) * 10));
    late += frame.delay - delay;
    gif.writeFrame(index, frame.width, frame.height, {
      ...(first ? { palette: table, repeat: plays === 0 ? 0 : plays === 1 ? -1 : plays - 1 } : {}),
      delay: count > 1 ? delay : 0,
      transparent: reserved === 1,
      transparentIndex,
      dispose: count === 1 ? 0 : disappears ? 2 : 1,
    });
    first = false;
    previous = frame;
  }
  gif.finish();
  return gif.bytes().buffer;
}
