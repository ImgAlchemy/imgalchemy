import { describe, expect, it } from 'vitest';

import { DEFAULT_MARK } from '../edit/settings.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import { drawMark } from './mark.ts';
import * as engineNode from './engine-node.ts';
import * as pageNode from './page-node.ts';
import * as engineWeb from './engine-web.ts';
import * as pageWeb from './page-web.ts';
import { scale } from './scale.ts';

const plain = (width: number, height: number, color: number[]): Pixels => ({
  width,
  height,
  data: new Uint8ClampedArray(Array.from({ length: width * height }, () => color).flat()),
});
const at = ({ data, width }: Pixels, x: number, y: number) => [
  ...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4),
];

describe('runtimes', () => {
  it('have the same functions in browsers and in Node', () => {
    // `satisfies` checks their types too.
    const engine = engineNode satisfies Omit<typeof engineWeb, 'decodeNative'>;
    const page = pageNode satisfies Record<keyof typeof pageWeb, unknown>;
    expect(Object.keys(engine).sort()).toEqual(Object.keys(engineWeb).sort());
    expect(Object.keys(page).sort()).toEqual(Object.keys(pageWeb).sort());
  });
});

describe('scale', () => {
  it('keeps a plain color, up and down', () => {
    const img = plain(31, 17, [200, 100, 50, 255]);
    for (const [width, height] of [
      [7, 5],
      [90, 40],
      [1, 1],
    ] as const) {
      const out = scale(img, [0, 0, 31, 17], width, height);
      expect(out.data).toHaveLength(width * height * 4);
      expect(
        new Set(
          Array.from({ length: width * height }, (_, i) =>
            at(out, i % width, Math.floor(i / width)).join(),
          ),
        ),
      ).toEqual(new Set(['200,100,50,255']));
    }
  });

  it('does not mix in the color of transparent pixels', () => {
    const img = plain(8, 8, [255, 0, 0, 255]);
    for (let y = 0; y < 8; y++) img.data.fill(0, (y * 8 + 4) * 4, (y + 1) * 32);
    const out = scale(img, [0, 0, 8, 8], 3, 3);
    const [red, green, blue, alpha = 0] = at(out, 1, 1);
    expect([red, green, blue]).toEqual([255, 0, 0]);
    expect(alpha).toBeGreaterThan(90);
    expect(alpha).toBeLessThan(165);
  });

  it('only takes the part it is given', () => {
    const img = plain(10, 4, [0, 0, 255, 255]);
    for (let y = 0; y < 4; y++) img.data.set(plain(5, 1, [255, 0, 0, 255]).data, y * 40);
    expect(at(scale(img, [0, 0, 5, 4], 3, 3), 2, 1)).toEqual([255, 0, 0, 255]);
    expect(at(scale(img, [5, 0, 5, 4], 3, 3), 0, 1)).toEqual([0, 0, 255, 255]);
  });
});

describe('drawMark', () => {
  const layout = { ...DEFAULT_MARK, margin: 0, size: 50, opacity: 100 };
  const mark = plain(10, 10, [255, 255, 255, 255]);

  it('lays the mark at its place, with its opacity', () => {
    const out = drawMark(plain(40, 40, [0, 0, 0, 255]), mark, { ...layout, opacity: 50 });
    expect(at(out, 30, 30)).toEqual([128, 128, 128, 255]);
    expect(at(out, 10, 10)).toEqual([0, 0, 0, 255]);
  });

  it('turns it', () => {
    const wide = plain(40, 4, [255, 255, 255, 255]);
    const out = drawMark(plain(40, 40, [0, 0, 0, 0]), wide, {
      ...layout,
      place: 'center',
      rotation: 90,
    });
    expect(at(out, 20, 12)[3]).toBeGreaterThan(200);
    expect(at(out, 12, 20)[3]).toBe(0);
  });
});
