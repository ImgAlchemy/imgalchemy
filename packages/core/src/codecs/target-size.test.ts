import { describe, expect, it } from 'vitest';

import { MIN_QUALITY, encodeToSize } from './target-size.ts';

/** A fake encoder whose output is 1 KB per quality point, and the qualities it was asked for. */
function fakeEncoder() {
  const calls: number[] = [];
  const encodeAt = async (quality: number) => {
    calls.push(quality);
    return new ArrayBuffer(quality * 1000);
  };
  return { calls, encodeAt };
}

describe('encodeToSize', () => {
  it('keeps the starting quality when it already fits', async () => {
    const { calls, encodeAt } = fakeEncoder();
    const result = await encodeToSize(encodeAt, 100_000, 82);
    expect(result).toMatchObject({ quality: 82, missed: false });
    expect(calls).toEqual([82]);
  });

  it('finds the highest quality under the target in a few encodes', async () => {
    const { calls, encodeAt } = fakeEncoder();
    const result = await encodeToSize(encodeAt, 40_500, 82);
    expect(result).toMatchObject({ quality: 40, missed: false });
    expect(result.output.byteLength).toBeLessThanOrEqual(40_500);
    expect(calls.length).toBeLessThanOrEqual(8);
  });

  it('returns the smallest file and flags the miss when nothing fits', async () => {
    const { encodeAt } = fakeEncoder();
    const result = await encodeToSize(encodeAt, 1000, 82);
    expect(result).toMatchObject({ quality: MIN_QUALITY, missed: true });
  });
});
