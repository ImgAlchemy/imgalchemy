import { describe, expect, it } from 'vitest';

import type { Turn } from '../types.ts';
import { turnPixels } from './turn.ts';

/** 3 × 2 picture whose red channel numbers the pixels: 1 2 3 / 4 5 6. */
const picture = () => {
  const data = new Uint8ClampedArray(24);
  for (let i = 0; i < 6; i++) data.set([i + 1, 0, 0, 255], i * 4);
  return { width: 3, height: 2, data };
};

function rows(turn: Partial<Turn>) {
  const sideways = (turn.angle ?? 0) % 180 !== 0;
  const box = { x: 0, y: 0, w: sideways ? 2 : 3, h: sideways ? 3 : 2 };
  const img = turnPixels(picture(), { angle: 0, flipX: false, flipY: false, box, ...turn });
  return Array.from({ length: img.height }, (_, y) =>
    Array.from({ length: img.width }, (_, x) => img.data[(y * img.width + x) * 4]).join(' '),
  );
}

describe('turnPixels', () => {
  it('turns clockwise and back', () => {
    expect(rows({ angle: 90 })).toEqual(['4 1', '5 2', '6 3']);
    expect(rows({ angle: -90 })).toEqual(['3 6', '2 5', '1 4']);
    expect(rows({ angle: 270 })).toEqual(rows({ angle: -90 }));
    expect(rows({ angle: 180 })).toEqual(['6 5 4', '3 2 1']);
    expect(rows({ angle: 360 })).toEqual(['1 2 3', '4 5 6']);
  });

  it('flips what is seen, after the turn', () => {
    expect(rows({ flipX: true })).toEqual(['3 2 1', '6 5 4']);
    expect(rows({ flipY: true })).toEqual(['4 5 6', '1 2 3']);
    expect(rows({ angle: 90, flipX: true })).toEqual(['1 4', '2 5', '3 6']);
  });

  it('keeps the box, rounded and inside the picture', () => {
    expect(rows({ box: { x: 1, y: 0, w: 2, h: 1 } })).toEqual(['2 3']);
    expect(rows({ box: { x: 2.6, y: 1.4, w: 0.2, h: 9 } })).toEqual(['3', '6']);
  });
});
