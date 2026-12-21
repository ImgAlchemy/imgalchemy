import { type MarkLayout, PLACES } from './settings.ts';

export interface Placement {
  width: number;
  height: number;
  /** Radians. */
  angle: number;
  /** Middle of each copy. */
  centers: Array<{ x: number; y: number }>;
}

/** Never more rows or columns than this, whatever the shape of the image and the mark. */
const MAX_TILES = 40;

/** Size and places of a mark whose width is `ratio` times its height. */
export function placeMark(
  width: number,
  height: number,
  ratio: number,
  { place, size, margin, rotation }: MarkLayout,
): Placement {
  const angle = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const gap = (margin / 100) * Math.min(width, height);
  let w = (size / 100) * width;
  let h = w / ratio;

  if (place === 'tiled') {
    // Rows follow the angle of the mark, every other one shifted by half a step.
    const reach = Math.hypot(width, height) / 2;
    const stepX = Math.max(w + h + 2 * gap, (2 * reach) / MAX_TILES);
    const stepY = Math.max(2 * h + 2 * gap, (2 * reach) / MAX_TILES);
    const columns = Math.ceil(reach / stepX) + 1;
    const rows = Math.ceil(reach / stepY) + 1;
    const halfW = (w * cos + h * sin) / 2;
    const halfH = (w * sin + h * cos) / 2;
    const centers = [];
    for (let row = -rows; row <= rows; row++) {
      for (let column = -columns; column <= columns; column++) {
        const u = (column + (row % 2 === 0 ? 0 : 0.5)) * stepX;
        const v = row * stepY;
        const x = width / 2 + u * Math.cos(angle) - v * Math.sin(angle);
        const y = height / 2 + u * Math.sin(angle) + v * Math.cos(angle);
        if (x + halfW <= 0 || x - halfW >= width || y + halfH <= 0 || y - halfH >= height) continue;
        centers.push({ x, y });
      }
    }
    return { width: w, height: h, angle, centers };
  }

  // Once turned, the whole mark stays between the margins.
  const roomX = Math.max(1, width - 2 * gap);
  const roomY = Math.max(1, height - 2 * gap);
  const fit = Math.min(1, roomX / (w * cos + h * sin), roomY / (w * sin + h * cos));
  w *= fit;
  h *= fit;
  const halfW = (w * cos + h * sin) / 2;
  const halfH = (w * sin + h * cos) / 2;
  const index = PLACES.indexOf(place);
  const at = (slot: number, length: number, half: number) =>
    slot === 0 ? gap + half : slot === 1 ? length / 2 : length - gap - half;
  return {
    width: w,
    height: h,
    angle,
    centers: [{ x: at(index % 3, width, halfW), y: at(Math.floor(index / 3), height, halfH) }],
  };
}
