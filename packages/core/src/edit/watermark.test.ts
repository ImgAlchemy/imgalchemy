import { describe, expect, it } from 'vitest';

import { type Placement, placeMark } from './watermark.ts';
import { PLACES } from './settings.ts';

const LAYOUT = { place: 'bottomRight', size: 25, margin: 5, opacity: 50, rotation: 0 } as const;

/** Edges of the only copy, once turned. */
function edges({ width, height, angle, centers }: Placement) {
  const [center = { x: 0, y: 0 }] = centers;
  const halfW = (width * Math.abs(Math.cos(angle)) + height * Math.abs(Math.sin(angle))) / 2;
  const halfH = (width * Math.abs(Math.sin(angle)) + height * Math.abs(Math.cos(angle))) / 2;
  return {
    left: center.x - halfW,
    right: center.x + halfW,
    top: center.y - halfH,
    bottom: center.y + halfH,
  };
}

describe('placeMark', () => {
  it('takes its size and margin from the image', () => {
    const small = placeMark(800, 600, 4, LAYOUT);
    const large = placeMark(8000, 6000, 4, LAYOUT);
    expect([small.width, small.height]).toEqual([200, 50]);
    expect(large.width).toBe(2000);
    expect(edges(small)).toMatchObject({ right: 770, bottom: 570 });
    expect(edges(large)).toMatchObject({ right: 7700, bottom: 5700 });
  });

  it.each(PLACES)('%s: keeps between the margins, even turned and too wide', (place) => {
    for (const rotation of [0, 45, -90, 180]) {
      const e = edges(placeMark(400, 900, 3, { ...LAYOUT, place, size: 100, rotation }));
      expect(e.left).toBeGreaterThanOrEqual(20 - 0.001);
      expect(e.top).toBeGreaterThanOrEqual(20 - 0.001);
      expect(e.right).toBeLessThanOrEqual(380.001);
      expect(e.bottom).toBeLessThanOrEqual(880.001);
    }
  });

  it('puts the nine places in their rows and columns', () => {
    const centers = PLACES.map((place) => placeMark(900, 900, 2, { ...LAYOUT, place }).centers[0]);
    const [first, second, third, fourth] = centers;
    expect(first?.x).toBeLessThan(second?.x ?? 0);
    expect(second?.x).toBeLessThan(third?.x ?? 0);
    expect(fourth?.x).toBe(first?.x);
    expect(fourth?.y).toBeGreaterThan(first?.y ?? 0);
    expect(centers[4]).toEqual({ x: 450, y: 450 });
  });

  it('covers the whole image when tiled, with a bounded number of copies', () => {
    const { centers } = placeMark(1000, 500, 4, { ...LAYOUT, place: 'tiled', rotation: -30 });
    for (const [x, y] of [
      [0, 0],
      [1000, 0],
      [0, 500],
      [1000, 500],
      [500, 250],
    ] as const) {
      const nearest = Math.min(...centers.map((c) => Math.hypot(c.x - x, c.y - y)));
      expect(nearest).toBeLessThan(260);
    }
    const tiny = { ...LAYOUT, place: 'tiled', size: 5, margin: 0 } as const;
    expect(placeMark(30, 20_000, 50, tiny).centers.length).toBeLessThan(4000);
  });
});
