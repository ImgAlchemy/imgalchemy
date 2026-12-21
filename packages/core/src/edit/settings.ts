/** The nine places, row by row. Left and right are the image's own. */
export const PLACES = [
  'topLeft',
  'top',
  'topRight',
  'left',
  'center',
  'right',
  'bottomLeft',
  'bottom',
  'bottomRight',
] as const;
/** `tiled` covers the whole image. */
export type Place = (typeof PLACES)[number] | 'tiled';

/** Where a mark goes and how it looks, relative to the image: the same on a whole batch. */
export interface MarkLayout {
  place: Place;
  /** Width of the mark before it is turned, in % of the image's width. */
  size: number;
  /** Distance to the edges, or between tiles, in % of the image's short side. */
  margin: number;
  /** 1–100. */
  opacity: number;
  /** Degrees, clockwise. */
  rotation: number;
}

export const DEFAULT_MARK: Readonly<MarkLayout> = {
  place: 'bottomRight',
  size: 30,
  margin: 3,
  opacity: 60,
  rotation: 0,
};
