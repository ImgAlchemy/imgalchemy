import type { Pixels } from '../pipeline/pixels.ts';

export type Bytes = Uint8Array<ArrayBuffer>;

/** A whole picture of the animation, as it looks on screen, and how long it stays (ms). */
export interface Frame extends Pixels {
  delay: number;
}

/**
 * An animated image. `frames()` decodes one picture at a time and can be called again: hundreds
 * of raw frames would not fit in memory.
 */
export interface Animation {
  width: number;
  height: number;
  /** Times the animation plays; 0 = forever. */
  plays: number;
  delays: readonly number[];
  frames(): AsyncGenerator<Pixels>;
}

/** Decodes a still image: the sub-images of a WebP or PNG animation are files of their own. */
export type DecodeStill = (file: Bytes, format: 'webp' | 'png') => Promise<Pixels>;

/** Browsers play very short delays (a GIF habit for "as fast as possible") at 10 per second. */
export const normalDelay = (ms: number) => (ms < 20 ? 100 : ms);
