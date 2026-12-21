import { describe, expect, it } from 'vitest';

import { type ResizeSpec, planResize as plan } from './resize.ts';

/** Enlarging is allowed unless a test says otherwise. */
const planResize = (
  width: number,
  height: number,
  spec: Omit<ResizeSpec, 'withoutEnlargement'> & { withoutEnlargement?: boolean },
) => plan(width, height, { withoutEnlargement: false, ...spec });

describe('planResize', () => {
  it('fits inside the box, keeping the aspect ratio', () => {
    expect(planResize(4000, 3000, { width: 1920, height: 1080, fit: 'inside' })).toEqual({
      source: [0, 0, 4000, 3000],
      width: 1440,
      height: 1080,
    });
  });

  it('scales by one side when the other is empty', () => {
    expect(planResize(4000, 3000, { width: 1200, fit: 'inside' })).toMatchObject({
      width: 1200,
      height: 900,
    });
    expect(planResize(4000, 3000, { height: 600, fit: 'cover' })).toMatchObject({
      width: 800,
      height: 600,
    });
  });

  it('crops around the center to cover the box', () => {
    expect(planResize(4000, 3000, { width: 1080, height: 1080, fit: 'cover' })).toEqual({
      source: [500, 0, 3000, 3000],
      width: 1080,
      height: 1080,
    });
  });

  it('stretches to the exact size with fill', () => {
    expect(planResize(400, 300, { width: 100, height: 100, fit: 'fill' })).toEqual({
      source: [0, 0, 400, 300],
      width: 100,
      height: 100,
    });
  });

  it('never enlarges when asked not to', () => {
    const spec = { width: 1920, height: 1080, withoutEnlargement: true } as const;
    expect(planResize(800, 600, { ...spec, fit: 'inside' })).toBeNull();
    // A cover crop keeps the box shape at the largest size the image allows.
    expect(planResize(800, 600, { ...spec, fit: 'cover' })).toMatchObject({
      width: 800,
      height: 450,
    });
    expect(
      planResize(800, 600, { ...spec, fit: 'inside', withoutEnlargement: false }),
    ).toMatchObject({ width: 1440, height: 1080 });
  });

  it('does nothing when the size is unchanged or no side is given', () => {
    expect(planResize(1080, 1080, { width: 1080, height: 1080, fit: 'cover' })).toBeNull();
    expect(planResize(500, 500, { fit: 'inside' })).toBeNull();
  });
});
