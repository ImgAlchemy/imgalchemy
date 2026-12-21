/**
 * For the interface of an application: what a conversion will do, computed or drawn on the page
 * without converting anything. No codec, no worker.
 */
export { mayBeAnimated } from './animation/detect.ts';
export { mergePdfs } from './codecs/pdf.ts';
export type { Area, HideMode, HideSpec } from './edit/areas.ts';
export { DEFAULT_HIDE } from './edit/areas.ts';
export { drawWatermark } from './edit/draw.ts';
export { hideAreas } from './edit/hide.ts';
export { DEFAULT_MARK, type MarkLayout, PLACES, type Place } from './edit/settings.ts';
export { resizedSize } from './pipeline/plan.ts';
