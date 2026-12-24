/** Lowest quality tried when aiming for a file size. */
export const MIN_QUALITY = 5;

export interface SizedOutput {
  output: ArrayBuffer;
  quality: number;
  /** True when even the lowest quality is above the target. */
  missed: boolean;
}

/**
 * Compresses to a target size: the highest quality, at most `start`, whose file
 * fits in `maxBytes`, found by binary search (about 6 encodes). File size grows with quality
 * for JPEG, WebP and AVIF, which is what makes the search valid.
 */
export async function encodeToSize(
  encodeAt: (quality: number) => Promise<ArrayBuffer>,
  maxBytes: number,
  start: number,
): Promise<SizedOutput> {
  const top = Math.max(MIN_QUALITY, Math.min(100, Math.round(start)));
  const first = await encodeAt(top);
  if (first.byteLength <= maxBytes) return { output: first, quality: top, missed: false };

  let low = MIN_QUALITY;
  let high = top - 1;
  let best: SizedOutput | null = null;
  let smallest: SizedOutput = { output: first, quality: top, missed: true };
  while (low <= high) {
    const quality = Math.floor((low + high) / 2);
    const output = await encodeAt(quality);
    if (output.byteLength <= maxBytes) {
      best = { output, quality, missed: false };
      low = quality + 1;
    } else {
      if (output.byteLength < smallest.output.byteLength) {
        smallest = { output, quality, missed: true };
      }
      high = quality - 1;
    }
  }
  return best ?? smallest;
}
