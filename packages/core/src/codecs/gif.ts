import type { Pixels } from '../pipeline/pixels.ts';

/**
 * Still GIF with gifenc (MIT), loaded on first use: up to `colors`
 * colors, 1-bit transparency (GIF has nothing finer). Animations: animation/index.ts.
 */
export async function encodeGif(img: Pixels, colors: number, dither = false): Promise<ArrayBuffer> {
  const { writeGif } = await import('../animation/gif-write.ts');
  const { data, width, height } = img;

  const frames = async function* () {
    yield { data, width, height, delay: 0 };
  };
  return writeGif(frames, { total: width * height, colors, dither, plays: 1 });
}

/** Palette sizes tried, from the user's choice down, when a GIF must fit in a size. */
export const colorSteps = (start: number): number[] => [
  start,
  ...[128, 64, 32, 16].filter((c) => c < start),
];
