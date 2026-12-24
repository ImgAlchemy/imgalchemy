import { describe, expect, it } from 'vitest';

import type { FormatId } from '../dist/index.js';
import { canConvert } from '../dist/index.js';
import { INPUTS, convert, expectGradient, readBack } from './helpers.ts';

const OUTPUTS: FormatId[] = ['jpg', 'png', 'webp', 'avif', 'gif', 'bmp', 'ico', 'pdf'];

describe.each(Object.entries(INPUTS) as Array<[FormatId, () => Promise<Blob>]>)(
  'from %s',
  (from, open) => {
    it.each(OUTPUTS)('to %s', async (to) => {
      expect(canConvert(from, to)).toBe(true);
      const result = await convert(await open(), to);
      expect(result.format).toBe(to);
      expect(result.blob.type).toBe(result.mime);
      expect(result.blob.size).toBeGreaterThan(0);
      expect(result.width / result.height).toBeCloseTo(from === 'ico' ? 1 : 4 / 3, 1);
      expectGradient(await readBack(result));
    });
  },
);
