import type { FormatId } from '@imgalchemy/formats';

import { encodePng, encodeWebp } from '../codecs/jsquash.ts';
import type { Editor } from '../edit/edit.ts';
import { ImgAlchemyError } from '../errors.ts';
import type { EngineOptions } from '../types.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { colorSteps } from '../codecs/gif.ts';
import { checkSides } from '../codecs/limits.ts';
import { resizePixels } from '../pipeline/resize.ts';
import { MIN_QUALITY, encodeToSize } from '../codecs/target-size.ts';
import { ApngWriter, readApng } from './apng.ts';
import { type Rect, changedRect, crop } from './canvas.ts';
import { writeGif } from './gif-write.ts';
import { readGif } from './gif.ts';
import type { Animation, DecodeStill, Frame } from './types.ts';
import { WebpWriter, readWebp } from './webp.ts';

/**
 * Animated GIF, WebP and PNG, read and written on the device. Frames go through one at a time:
 * decoded, resized, compared with the one before (only what changed is stored) and encoded.
 */

/** Pixels of all frames together: beyond, a conversion takes minutes and may run out of memory. */
export const MAX_ANIMATION_PIXELS = 1_500_000_000;

export function openAnimation(
  input: ArrayBuffer,
  from: FormatId,
  decode: DecodeStill,
): Animation | null {
  const bytes = new Uint8Array(input);
  try {
    if (from === 'gif') return readGif(bytes);
    if (from === 'webp') return readWebp(bytes, decode);
    return from === 'png' ? readApng(bytes, decode) : null;
  } catch {
    return null; // Damaged: the still image decoder has its say.
  }
}

interface Timing {
  speed: number;
  /** Keep one frame out of this many. */
  step: number;
}

/** Frames as they will be written: resized, sped up, without the ones that change nothing. */
async function* prepare(
  animation: Animation,
  { speed, step }: Timing,
  resize: EngineOptions['resize'],
  maxPixels: number,
  edit?: Editor,
): AsyncGenerator<Frame> {
  const { delays } = animation;
  let waiting: Frame | null = null;
  let index = 0;
  for await (const picture of animation.frames()) {
    const at = index++;
    if (at % step !== 0) continue;
    // A dropped frame leaves its time to the one before.
    const time = delays.slice(at, at + step).reduce((sum, d) => sum + d, 0);
    const delay = Math.max(20, time / speed);
    const resized = resizePixels(edit ? edit.before(picture) : picture, resize, maxPixels);
    const img = edit ? edit.after(resized) : resized;
    if (waiting && !changedRect(waiting, img)) {
      waiting.delay += delay;
      continue;
    }
    if (waiting) yield waiting;
    waiting = { data: img.data, width: img.width, height: img.height, delay };
  }
  if (waiting) yield waiting;
}

type Frames = () => AsyncGenerator<Frame>;
type EncodeStill = (img: Pixels) => Promise<ArrayBuffer>;

/** WebP and PNG: every picture is encoded on its own, cut to the part that changed. */
async function writeStills(
  frames: Frames,
  writer: WebpWriter | ApngWriter,
  encode: EncodeStill,
  plays: number,
): Promise<ArrayBuffer> {
  let previous: Frame | null = null;
  let size = { width: 0, height: 0 };
  for await (const frame of frames()) {
    const whole: Rect = { x: 0, y: 0, width: frame.width, height: frame.height };
    const changed: Rect = (previous && changedRect(previous, frame)) ?? whole;
    // WebP stores even positions only.
    const x = changed.x & ~1;
    const y = changed.y & ~1;
    const rect = {
      x,
      y,
      width: changed.x + changed.width - x,
      height: changed.y + changed.height - y,
    };
    writer.add(await encode(crop(frame, rect)), rect, frame.delay);
    size = whole;
    previous = frame;
  }
  return writer.finish(size.width, size.height, plays);
}

export interface AnimatedOutput {
  output: ArrayBuffer;
  width: number;
  height: number;
  frames: number;
  missed: boolean;
}

const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** When a size can't be reached otherwise: one frame out of 2, 3 or 4. */
const FRAME_STEPS = [1, 2, 3, 4];

export async function encodeAnimation(
  animation: Animation,
  to: 'gif' | 'webp' | 'png',
  options: EngineOptions,
  maxPixels: number,
  /** Size of the GIF being written again, when it is one. */
  sourceBytes = Infinity,
  /** Applied to every frame. */
  edit?: Editor,
): Promise<AnimatedOutput> {
  const count = animation.delays.length;
  const total = animation.width * animation.height * count;
  if (animation.width * animation.height > maxPixels || total > MAX_ANIMATION_PIXELS) {
    throw new ImgAlchemyError('ANIMATION_TOO_LARGE', `Animation too large: ${count} frames.`);
  }
  const speed = Math.min(2, Math.max(0.5, Number(options.speed) || 1));
  const step = options.dropFrames === true ? 2 : 1;
  const plays = options.loop === 'forever' ? 0 : Number(options.loop) || animation.plays;
  const maxBytes = num(options.maxBytes, 0);
  let written = 0;
  let size = { width: 0, height: 0 };

  const framesWith = (extraStep: number): Frames =>
    async function* () {
      written = 0;
      const timing = { speed, step: step * extraStep };
      for await (const frame of prepare(animation, timing, options.resize, maxPixels, edit)) {
        written++;
        size = { width: frame.width, height: frame.height };
        checkSides(to, size.width, size.height);
        yield frame;
      }
    };
  const attempt = async (
    extraStep: number,
    level: number,
    dither = options.dithering !== false,
  ): Promise<ArrayBuffer> => {
    const frames = framesWith(extraStep);
    if (to === 'gif') return writeGif(frames, { total, colors: level, dither, plays });
    if (to === 'webp') {
      const webp = {
        quality: level,
        lossless: options.lossless === true && maxBytes === 0 ? 1 : 0,
        method: Math.min(6, Math.max(0, num(options.effort, 4))),
      };
      return writeStills(frames, new WebpWriter(), (i) => encodeWebp(i, webp), plays);
    }
    return writeStills(frames, new ApngWriter(), encodePng, plays);
  };
  const done = (output: ArrayBuffer, missed = false) => ({
    output,
    ...size,
    frames: written,
    missed,
  });

  const start = to === 'gif' ? num(options.colors, 256) : num(options.quality, 80);
  if (maxBytes <= 0) {
    const result = done(await attempt(1, start));
    // Dithering an existing GIF again adds noise, which compresses badly: not at the price of a
    // file larger than the original.
    if (to !== 'gif' || result.output.byteLength <= sourceBytes || options.dithering === false) {
      return result;
    }
    const plain = done(await attempt(1, start, false));
    return plain.output.byteLength < result.output.byteLength ? plain : result;
  }

  // A size to fit in: lower quality, or no dithering and fewer colors, then fewer frames.
  let smallest: AnimatedOutput | null = null;
  for (const extraStep of FRAME_STEPS) {
    if (extraStep > 1 && count / (step * extraStep) < 2) break;
    if (to === 'webp') {
      // With fewer frames, only worth searching when the lowest quality fits.
      if (extraStep > 1) {
        const lowest = await attempt(extraStep, MIN_QUALITY);
        if (lowest.byteLength > maxBytes) {
          smallest = done(lowest, true);
          continue;
        }
      }
      const sized = await encodeToSize((q) => attempt(extraStep, q), maxBytes, start);
      const result = done(sized.output, sized.missed);
      if (!sized.missed) return result;
      smallest = result;
      continue;
    }
    // Only the first try of a GIF is dithered.
    const dithered = to === 'gif' && extraStep === 1 && options.dithering !== false;
    const levels = to === 'gif' ? colorSteps(start) : [start];
    if (dithered) levels.unshift(start);
    for (const [i, level] of levels.entries()) {
      const result = done(await attempt(extraStep, level, dithered && i === 0), true);
      if (result.output.byteLength <= maxBytes) return { ...result, missed: false };
      if (!smallest || result.output.byteLength < smallest.output.byteLength) smallest = result;
    }
  }
  if (!smallest) throw new ImgAlchemyError('INTERNAL', 'Nothing encoded.');
  return smallest;
}
