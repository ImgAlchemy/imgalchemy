import type { ConvertOptions } from '@imgalchemy/formats';

import { ImgAlchemyError } from '../errors.ts';
import { canvasFor, toCanvas } from './canvas.ts';
import type { Pixels } from './pixels.ts';

export type ResizeSpec = NonNullable<ConvertOptions['resize']>;

/** Source rectangle (crop) and output size of a resize, in pixels. */
export interface ResizePlan {
  source: [number, number, number, number];
  width: number;
  height: number;
}

/**
 * The geometry of a resize (sharp's vocabulary):
 * - `inside`: fit within the box, keeping the aspect ratio (one side may be smaller);
 * - `contain`: same as `inside` here (no padding: the output is the image, not the box);
 * - `cover`: fill the whole box, cropping the overflow around the center;
 * - `fill`: exactly the box, stretching the image.
 * With only a width or a height, the other side follows the aspect ratio. Returns null when the
 * image already has that size (nothing to do).
 */
export function planResize(width: number, height: number, spec: ResizeSpec): ResizePlan | null {
  const boxW = spec.width && spec.width > 0 ? Math.round(spec.width) : undefined;
  const boxH = spec.height && spec.height > 0 ? Math.round(spec.height) : undefined;
  if (!boxW && !boxH) return null;
  const full: ResizePlan['source'] = [0, 0, width, height];
  let plan: ResizePlan;
  if (!boxW || !boxH) {
    const scale = boxW ? boxW / width : (boxH ?? height) / height;
    plan = { source: full, width: width * scale, height: height * scale };
  } else if (spec.fit === 'fill') {
    plan = { source: full, width: boxW, height: boxH };
  } else if (spec.fit === 'cover') {
    const scale = Math.max(boxW / width, boxH / height);
    const cropW = boxW / scale;
    const cropH = boxH / scale;
    plan = {
      source: [(width - cropW) / 2, (height - cropH) / 2, cropW, cropH],
      width: boxW,
      height: boxH,
    };
  } else {
    const scale = Math.min(boxW / width, boxH / height);
    plan = { source: full, width: width * scale, height: height * scale };
  }
  // Never enlarge: a smaller image keeps its size (a cover crop shrinks the box to the image).
  if (spec.withoutEnlargement && (plan.width > width || plan.height > height)) {
    if (spec.fit !== 'cover' || !boxW || !boxH) return null;
    const scale = Math.min(width / boxW, height / boxH);
    plan = { source: plan.source, width: boxW * scale, height: boxH * scale };
  }
  const out = {
    source: plan.source,
    width: Math.max(1, Math.round(plan.width)),
    height: Math.max(1, Math.round(plan.height)),
  };
  const same =
    out.width === width && out.height === height && out.source.every((v, i) => v === full[i]);
  return same ? null : out;
}

/** Resizes pixels with the canvas (high-quality smoothing). Returns the input when no change. */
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
  const source = toCanvas(img);
  const { ctx } = canvasFor(plan.width, plan.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const [sx, sy, sw, sh] = plan.source;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, plan.width, plan.height);
  return ctx.getImageData(0, 0, plan.width, plan.height);
}
