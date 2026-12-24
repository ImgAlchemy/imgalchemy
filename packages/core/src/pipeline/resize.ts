import { scale } from '#runtime/engine';

import { ImgAlchemyError } from '../errors.ts';
import type { Pixels } from './pixels.ts';
import { type ResizeSpec, planResize } from './plan.ts';

/** Resizes pixels smoothly. Returns the input when no change. */
export function resizePixels(img: Pixels, spec: ResizeSpec | undefined, maxPixels: number): Pixels {
  if (!spec) return img;
  const plan = planResize(img.width, img.height, spec);
  if (!plan) return img;
  if (plan.width * plan.height > maxPixels) {
    throw new ImgAlchemyError(
      'TOO_MANY_PIXELS',
      `Resized image too large: ${plan.width}×${plan.height}.`,
    );
  }
  return scale(img, plan.source, plan.width, plan.height);
}
