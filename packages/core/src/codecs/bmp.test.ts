import { detect } from '@imgalchemy/formats';
import { describe, expect, it } from 'vitest';

import { encodeBmp } from './bmp.ts';

describe('encodeBmp', () => {
  it('writes a 24-bit bottom-up BMP with padded rows', () => {
    // 1×2: top pixel red, bottom pixel blue.
    const out = encodeBmp({
      data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
      width: 1,
      height: 2,
    });
    const view = new DataView(out.buffer);
    expect(detect(out)).toBe('bmp');
    const rowSize = 4; // 3 bytes rounded up to 4
    expect(view.getUint32(2, true)).toBe(54 + rowSize * 2); // file size
    expect(view.getInt32(18, true)).toBe(1);
    expect(view.getInt32(22, true)).toBe(2); // positive height = bottom-up
    expect(view.getUint16(28, true)).toBe(24);
    // First stored row is the bottom one (blue), in BGR order.
    expect([...out.slice(54, 57)]).toEqual([255, 0, 0]);
    expect([...out.slice(58, 61)]).toEqual([0, 0, 255]);
  });
});
