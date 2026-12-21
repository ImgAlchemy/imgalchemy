import type { Pixels } from '../pipeline/pixels.ts';
import type { Edit } from '../types.ts';
import { hideAreas } from './hide.ts';
import { turnPixels } from './turn.ts';
import { markPixels } from './watermark.ts';

/** Changes made to a picture, and to every frame of an animation, around its resizing. */
export interface Editor {
  /** Rotation, flip and crop, in the pixels of the original. */
  before(img: Pixels): Pixels;
  /** Hidden areas and watermark, on the picture at its final size. */
  after(img: Pixels): Pixels;
}

export const editor = ({ turn, mark, hide }: Edit): Editor => ({
  before: (img) => (turn ? turnPixels(img, turn) : img),
  after: (img) => {
    // Hidden first: a mark over a hidden area stays sharp.
    const hidden = hide ? hideAreas(img, hide.areas, hide.spec) : img;
    return mark ? markPixels(hidden, mark.picture, mark.layout) : hidden;
  },
});
