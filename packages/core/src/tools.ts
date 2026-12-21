/**
 * For the interface of an application: what a conversion will do, computed or drawn on the page
 * without converting anything. No codec, no worker.
 */
import type { ResizeOptions } from './options.ts';
import { planResize } from './pipeline/plan.ts';

export { mayBeAnimated } from './animation/detect.ts';
export { mergePdfs } from './codecs/pdf.ts';
export type { Area, HideMode, HideSpec } from './edit/areas.ts';
export { DEFAULT_HIDE } from './edit/areas.ts';
export { drawWatermark } from './edit/draw.ts';
export { hideAreas } from './edit/hide.ts';
export { DEFAULT_MARK, type MarkLayout, PLACES, type Place } from './edit/settings.ts';

/** The size of an image of this size after a `resize`. */
export function resizedSize(
  width: number,
  height: number,
  resize: ResizeOptions,
): { width: number; height: number } {
  const plan = planResize(width, height, {
    fit: 'inside',
    withoutEnlargement: false,
    ...resize,
  });
  return { width: plan?.width ?? width, height: plan?.height ?? height };
}
