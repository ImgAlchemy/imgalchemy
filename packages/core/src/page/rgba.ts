import { ImgAlchemyError } from '../errors.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/** RGBA pixels, 4 bytes each, row by row. An `ImageData` is one. */
export interface PixelSource {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export function toRgba({ data, width, height }: PixelSource): Pixels {
  if (data.length !== width * height * 4) {
    throw new ImgAlchemyError('INVALID_ARGUMENT', 'Pixels take 4 bytes each: RGBA.');
  }
  const clamped =
    data instanceof Uint8ClampedArray
      ? data
      : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  return { data: clamped as Pixels['data'], width, height };
}
