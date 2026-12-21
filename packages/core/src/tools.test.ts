import { describe, expect, it } from 'vitest';

import * as tools from './tools.ts';

describe('resizedSize', () => {
  it('gives the size a conversion will have', () => {
    expect(tools.resizedSize(4032, 3024, { width: 1200 })).toEqual({ width: 1200, height: 900 });
    expect(tools.resizedSize(4032, 3024, { width: 800, height: 800, fit: 'cover' })).toEqual({
      width: 800,
      height: 800,
    });
  });

  it('keeps the size of an image that does not change', () => {
    const own = { width: 640, height: 480 };
    expect(tools.resizedSize(640, 480, {})).toEqual(own);
    expect(tools.resizedSize(640, 480, { width: 2000, withoutEnlargement: true })).toEqual(own);
  });
});
