import { describe, expect, it } from 'vitest';

import { blockSize, hideAreas } from './hide.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/** Black and white checkerboard: the finest detail an image can have. */
function checkers(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = ((i % width) + Math.floor(i / width)) % 2 ? 255 : 0;
    data.set([v, v, v, 255], i * 4);
  }
  return { width, height, data };
}

const at = (img: Pixels, x: number, y: number) => [
  ...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4),
];
const HALF = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };

describe('hideAreas', () => {
  it.each(['blur', 'pixelate', 'cover'] as const)(
    '%s: nothing is left inside, nothing changes outside',
    (mode) => {
      const original = checkers(40, 40);
      const img = hideAreas(checkers(40, 40), [HALF], { mode, strength: 60 });
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 40; x++) {
          const inside = x >= 10 && x < 30 && y >= 10 && y < 30;
          if (!inside) expect(at(img, x, y)).toEqual(at(original, x, y));
          else if (mode === 'cover') expect(at(img, x, y)).toEqual([0, 0, 0, 255]);
          else expect(Math.abs((at(img, x, y)[0] ?? 0) - 127.5)).toBeLessThan(20);
        }
      }
    },
  );

  it('covers the pixels an area only touches', () => {
    const area = { x: 0.11, y: 0.11, width: 0.28, height: 0.28 };
    const img = hideAreas(checkers(10, 10), [area], { mode: 'cover', strength: 1 });
    expect(at(img, 1, 2)).toEqual([0, 0, 0, 255]);
    expect(at(img, 3, 2)).toEqual([0, 0, 0, 255]);
    expect(at(img, 4, 3)).toEqual([255, 255, 255, 255]);
  });

  it('does not let the surroundings or see-through pixels color an area', () => {
    const data = new Uint8ClampedArray(20 * 20 * 4);
    for (let i = 0; i < 400; i++) {
      // Left half red, right half invisible green.
      data.set(i % 20 < 10 ? [255, 0, 0, 255] : [0, 255, 0, 0], i * 4);
    }
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    const img = hideAreas({ width: 20, height: 20, data }, [whole], { mode: 'blur', strength: 80 });
    const [r, g, , alpha] = at(img, 10, 10);
    expect(alpha).toBeGreaterThan(60);
    expect(alpha).toBeLessThan(200);
    expect(r).toBeGreaterThan(250);
    expect(g).toBe(0);
  });

  it('hides more with more strength, and follows the size of the area', () => {
    expect(blockSize(100, 100)).toBeGreaterThan(blockSize(100, 50));
    expect(blockSize(100, 50)).toBeGreaterThan(blockSize(100, 1));
    expect(blockSize(1000, 50) / blockSize(100, 50)).toBeCloseTo(10, 0);
    expect(blockSize(3, 1)).toBe(2);
  });

  it('accepts areas thinner than a pixel and beyond the edges', () => {
    const thin = { x: 0.5, y: 0, width: 0.001, height: 1 };
    const beyond = { x: 0.9, y: 0.9, width: 0.5, height: 0.5 };
    const img = hideAreas(checkers(10, 10), [thin, beyond], { mode: 'cover', strength: 1 });
    expect(at(img, 5, 4)).toEqual([0, 0, 0, 255]);
    expect(at(img, 9, 9)).toEqual([0, 0, 0, 255]);
  });
});
