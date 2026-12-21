import { ANIMATED_FORMATS, type FormatId } from '@imgalchemy/formats';

import { mayBeAnimated } from '../animation/detect.ts';
import {
  type Decoded,
  type Decoders,
  MAX_PIXELS,
  pictureToPixels,
  decode,
  encode,
  mimeOf,
} from '../codecs/codecs.ts';
import { colorSteps } from '../codecs/gif.ts';
import { encodeToSize } from '../codecs/target-size.ts';
import type { MetadataChoice } from '../metadata/types.ts';
import type { EngineOptions, Job, JobResult, Source, Step } from '../types.ts';
import type { Pixels } from './pixels.ts';
import { resizePixels } from './resize.ts';

/**
 * One job, from a file to another: decode, transform (rotation, flip, crop), resize, hide and
 * mark, encode (several times to reach a file size), then metadata. Runs in a worker, or on the
 * page when there is none.
 */

/** Lossy outputs whose size the quality controls: the only ones a target size applies to. */
const SIZED_FORMATS = new Set<FormatId>(['jpg', 'webp', 'avif']);

type AnimatedFormat = 'gif' | 'webp' | 'png';
type Target = NonNullable<Job['target']>;

export interface RunContext {
  /** Formats that plugins read. */
  decoders?: Decoders;
  onStep?: (step: Step) => void | Promise<void>;
}

/** Null for a still image, whose code is then never loaded (checked on the file's structure). */
async function readAnimation(source: Source) {
  if (source.kind !== 'file' || !ANIMATED_FORMATS.has(source.from)) return null;
  const { input, from } = source;
  if (!mayBeAnimated(new Uint8Array(input), from)) return null;
  const { openAnimation } = await import('../animation/index.ts');
  return openAnimation(input, from, async (file, format) => {
    const still = await decode(file.buffer, format);
    return still.pixels;
  });
}

/** Metadata code is only loaded by those who keep some. */
async function readMetadata(
  { source, options }: Job,
  size: { width: number; height: number },
): Promise<{
  byteLength: number;
  add: (output: ArrayBuffer, to: FormatId) => Pick<JobResult, 'output' | 'info'>;
} | null> {
  if (!options.metadata) return null;
  const original =
    source.kind === 'file' ? source.input : source.kind === 'bitmap' && source.metadataSource;
  const from = source.kind === 'pixels' ? undefined : source.from;
  const { addMetadata, selectMetadata } = await import('../metadata/index.ts');
  const selected =
    original && from
      ? selectMetadata(original, from, options.metadata as MetadataChoice, size)
      : null;
  return {
    byteLength: selected?.byteLength ?? 0,
    add: (output, to) => {
      const tagged = selected && addMetadata(output, to, selected, size);
      return { output: tagged ?? output, info: { kept: tagged ? selected.kept : [] } };
    },
  };
}

const numberOr = (value: unknown, fallback: number) =>
  typeof value === 'number' ? value : fallback;

/** Encodes within `maxBytes` when it can: lower quality, or fewer colors for a GIF. */
async function encodeWithin(
  pixels: Pixels,
  { to, engine }: Target,
  options: EngineOptions,
  maxBytes: number,
): Promise<{ output: ArrayBuffer; missed: boolean }> {
  if (SIZED_FORMATS.has(to)) {
    return encodeToSize(
      (quality) => encode(pixels, to, engine, { ...options, quality, lossless: false }),
      maxBytes,
      numberOr(options.quality, 100),
    );
  }
  if (to !== 'gif') return { output: await encode(pixels, to, engine, options), missed: false };
  const start = numberOr(options.colors, 256);
  // Dithering weighs a lot: only tried first.
  const tries: Array<{ colors: number; dithering: boolean }> = [
    { colors: start, dithering: options.dithering !== false },
    ...colorSteps(start).map((colors) => ({ colors, dithering: false })),
  ];
  let smallest: ArrayBuffer | null = null;
  for (const attempt of tries) {
    const output = await encode(pixels, to, engine, { ...options, ...attempt });
    if (output.byteLength <= maxBytes) return { output, missed: false };
    if (!smallest || output.byteLength < smallest.byteLength) smallest = output;
  }
  return { output: smallest as ArrayBuffer, missed: true };
}

async function open(job: Job, decoders: Decoders | undefined): Promise<Decoded> {
  const { source, options } = job;
  if (source.kind === 'pixels') return { pixels: source.pixels };
  if (source.kind === 'bitmap') {
    return { pixels: pictureToPixels(source.bitmap), pages: source.pages };
  }
  const decoded = await decode(source.input, source.from, {
    plugins: decoders,
    page: numberOr(options.page, 1),
  });
  return { ...decoded, pages: source.pages ?? decoded.pages };
}

/** What is known, without the keys that say nothing. */
const known = <T extends object>(info: T): T =>
  Object.fromEntries(Object.entries(info).filter(([, value]) => value !== undefined)) as T;

export async function runJob(job: Job, { decoders, onStep }: RunContext = {}): Promise<JobResult> {
  const { source, options, target } = job;
  await onStep?.('decode');
  // Its code is only loaded by those who change the picture.
  const edit = job.edit && (await import('../edit/edit.ts')).editor(job.edit);
  const limit = numberOr(options.maxBytes, 0);
  /** The target size is for the whole file, metadata included. */
  const room = (metadataBytes: number) => (limit > 0 ? Math.max(1, limit - metadataBytes) : 0);

  const animation = target && (await readAnimation(source));
  if (animation && ANIMATED_FORMATS.has(target.to)) {
    await onStep?.('encode');
    const { encodeAnimation } = await import('../animation/index.ts');
    const before = (await readMetadata(job, animation))?.byteLength ?? 0;
    const { output, width, height, frames, missed } = await encodeAnimation(
      animation,
      target.to as AnimatedFormat,
      { ...options, maxBytes: room(before) },
      MAX_PIXELS,
      source.kind === 'file' && source.from === 'gif' ? source.input.byteLength : undefined,
      edit,
    );
    if (options.metadata) await onStep?.('metadata');
    const tagged = (await readMetadata(job, { width, height }))?.add(output, target.to);
    return {
      output: tagged?.output ?? output,
      mime: mimeOf(target.to),
      width,
      height,
      info: known({
        animatedFrames: frames,
        targetMissed: missed || undefined,
        kept: tagged?.info.kept,
      }),
    };
  }

  const { pixels: original, pages, preview } = await open(job, decoders);
  if (edit || options.resize) await onStep?.('edit');
  const turned = edit ? edit.before(original) : original;
  const resized = resizePixels(turned, options.resize, MAX_PIXELS);
  const pixels = edit ? edit.after(resized) : resized;
  const { width, height } = pixels;
  const info = {
    pages: pages && pages > 1 ? pages : undefined,
    frames: animation?.delays.length,
    preview,
  };
  if (!target) return { output: pixels, mime: '', width, height, info: known(info) };

  await onStep?.('encode');
  const metadata = await readMetadata(job, { width, height });
  const { output, missed } =
    limit > 0
      ? await encodeWithin(pixels, target, options, room(metadata?.byteLength ?? 0))
      : { output: await encode(pixels, target.to, target.engine, options), missed: false };
  if (metadata) await onStep?.('metadata');
  const tagged = metadata?.add(output, target.to);
  return {
    output: tagged?.output ?? output,
    mime: mimeOf(target.to),
    width,
    height,
    info: known({ ...info, targetMissed: missed || undefined, kept: tagged?.info.kept }),
  };
}
