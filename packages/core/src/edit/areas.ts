/** A rectangle of an image, in fractions of its width and height (0–1): the same at any size. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HideMode = 'blur' | 'pixelate' | 'cover';

/** How the chosen areas of an image are made unreadable. */
export interface HideSpec {
  /** `cover` paints them black: nothing of the original is left. */
  mode: HideMode;
  /** 1–100, relative to the area: a small face is hidden as well as a large one. */
  strength: number;
}

export const DEFAULT_HIDE: Readonly<HideSpec> = { mode: 'blur', strength: 60 };
