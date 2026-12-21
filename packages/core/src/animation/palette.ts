import type { Pixels } from '../pipeline/pixels.ts';
import type { Bytes } from './types.ts';

export type Palette = number[][];

/**
 * Maps pixels to the closest palette color, optionally with Floyd–Steinberg dithering. Answers
 * are remembered per color (15 bits are enough for a chosen palette), so a long animation costs little more than one frame.
 */
export class PaletteMapper {
  private readonly cache: Int16Array;

  /** `palette`: opaque colors only. `exact`: it holds every color of the pictures. */
  constructor(
    private readonly palette: Palette,
    private readonly exact = false,
  ) {
    this.cache = new Int16Array(1 << (exact ? 24 : 15)).fill(-1);
  }

  private nearest(r: number, g: number, b: number): number {
    const key = this.exact
      ? (r << 16) | (g << 8) | b
      : ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const known = this.cache[key] ?? -1;
    if (known >= 0) return known;
    let best = 0;
    let distance = Infinity;
    for (let i = 0; i < this.palette.length; i++) {
      const [pr = 0, pg = 0, pb = 0] = this.palette[i] ?? [];
      // Green weighs most in what the eye sees, blue least.
      const d = 2 * (pr - r) ** 2 + 4 * (pg - g) ** 2 + (pb - b) ** 2;
      if (d < distance) {
        distance = d;
        best = i;
      }
    }
    this.cache[key] = best;
    return best;
  }

  /**
   * Palette indexes of a picture. Pixels that are see-through, or the same as in `previous`, get
   * `transparent`.
   */
  map(img: Pixels, transparent: number, dither: boolean, previous?: Pixels): Bytes {
    const { data, width, height } = img;
    const out = new Uint8Array(width * height);
    const now = new Uint32Array(data.buffer, data.byteOffset, width * height);
    const before =
      previous && new Uint32Array(previous.data.buffer, previous.data.byteOffset, width * height);
    // Rounding errors passed on to the next pixel and the row below (three channels each).
    let row = new Float32Array((width + 2) * 3);
    let below = new Float32Array((width + 2) * 3);
    const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const at = i * 4;
        if ((data[at + 3] ?? 0) < 128 || (before && before[i] === now[i])) {
          out[i] = transparent;
          continue;
        }
        let r = data[at] ?? 0;
        let g = data[at + 1] ?? 0;
        let b = data[at + 2] ?? 0;
        if (!dither) {
          out[i] = this.nearest(r, g, b);
          continue;
        }
        const e = (x + 1) * 3;
        r = clamp(r + (row[e] ?? 0));
        g = clamp(g + (row[e + 1] ?? 0));
        b = clamp(b + (row[e + 2] ?? 0));
        const index = this.nearest(r | 0, g | 0, b | 0);
        out[i] = index;
        const color = this.palette[index] ?? [];
        const errors = [r - (color[0] ?? 0), g - (color[1] ?? 0), b - (color[2] ?? 0)];
        for (let c = 0; c < 3; c++) {
          const error = errors[c] ?? 0;
          row[e + 3 + c] = (row[e + 3 + c] ?? 0) + (error * 7) / 16;
          below[e - 3 + c] = (below[e - 3 + c] ?? 0) + (error * 3) / 16;
          below[e + c] = (below[e + c] ?? 0) + (error * 5) / 16;
          below[e + 3 + c] = (below[e + 3 + c] ?? 0) + error / 16;
        }
      }
      [row, below] = [below, row];
      below.fill(0);
    }
    return out;
  }
}
