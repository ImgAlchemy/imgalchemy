import { describe, expect, it } from 'vitest';

import { flattenAlpha, hasAlpha, parseHexColor } from './pixels.ts';

const px = (...rgba: number[]) => ({
  data: new Uint8ClampedArray(rgba),
  width: rgba.length / 4,
  height: 1,
});

describe('pixels', () => {
  it('parses short and long hex colors, falling back to white', () => {
    expect(parseHexColor('#000')).toEqual([0, 0, 0]);
    expect(parseHexColor('ff8000')).toEqual([255, 128, 0]);
    expect(parseHexColor('nope')).toEqual([255, 255, 255]);
    expect(parseHexColor(undefined)).toEqual([255, 255, 255]);
  });

  it('detects transparency', () => {
    expect(hasAlpha(px(1, 2, 3, 255))).toBe(false);
    expect(hasAlpha(px(1, 2, 3, 255, 0, 0, 0, 10))).toBe(true);
  });

  it('flattens transparent pixels over the background', () => {
    const img = px(255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 128);
    flattenAlpha(img, '#ffffff');
    expect([...img.data]).toEqual([255, 0, 0, 255, 255, 255, 255, 255, 127, 127, 127, 255]);
  });
});
