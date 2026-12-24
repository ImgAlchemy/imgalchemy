import { initializeCanvas, readPsd } from 'ag-psd';

import { ImgAlchemyError } from '../errors.ts';
import { viewOf } from '../metadata/bytes.ts';
import type { Pixels } from '../pipeline/pixels.ts';

/**
 * Photoshop files with ag-psd (MIT); this file is loaded on first use. Layers are not drawn: Photoshop stores
 * the flattened image next to them, unless "Maximize compatibility" is off.
 */

/** Bitmap, grayscale, indexed, RGB and CMYK. Not multichannel, duotone and Lab. */
const COLOR_MODES = new Set([0, 1, 2, 3, 4]);

export async function decodePsd(input: ArrayBuffer, maxPixels: number): Promise<Pixels> {
  if (input.byteLength < 26)
    throw new ImgAlchemyError('CORRUPT_FILE', 'This PSD file is cut short.');
  const header = viewOf(new Uint8Array(input));
  const height = header.getUint32(14);
  const width = header.getUint32(18);
  if (width * height > maxPixels) {
    throw new ImgAlchemyError('TOO_MANY_PIXELS', `Image too large: ${width}×${height}.`);
  }
  if (!COLOR_MODES.has(header.getUint16(24))) {
    throw new ImgAlchemyError('COLOR_MODE', 'This PSD color mode is not supported.');
  }

  // Never asked for a canvas (no DOM in a worker), only for pixels.
  initializeCanvas(
    () => {
      throw new Error('No canvas');
    },
    (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
  );
  let psd: ReturnType<typeof readPsd>;
  try {
    psd = readPsd(input, {
      skipLayerImageData: true,
      skipLinkedFilesData: true,
      skipThumbnail: true,
      useImageData: true,
      imageResourcesWhitelist: ['versionInfo'],
    });
  } catch {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not read this PSD file.');
  }
  const image = psd.imageData;
  if (!image) throw new ImgAlchemyError('NO_COMPOSITE', 'No flattened image in this PSD file.');
  const data = toBytes(image.data);
  // Photoshop then leaves a blank image, and says it isn't the real one.
  if (psd.imageResources?.versionInfo?.hasRealMergedData === false && isUniform(data)) {
    throw new ImgAlchemyError('NO_COMPOSITE', 'No flattened image in this PSD file.');
  }
  return { data, width, height };
}

/** 8 bits per channel, from 8, 16 or 32 (linear light). */
export function toBytes(
  source: Uint8ClampedArray | Uint8Array | Uint16Array | Float32Array,
): Uint8ClampedArray<ArrayBuffer> {
  if (source instanceof Uint8ClampedArray) return source as Uint8ClampedArray<ArrayBuffer>;
  const out = new Uint8ClampedArray(source.length);
  if (source instanceof Uint16Array) {
    for (let i = 0; i < source.length; i++) out[i] = (source[i] ?? 0) / 257;
  } else if (source instanceof Float32Array) {
    for (let i = 0; i < source.length; i++) {
      const value = source[i] ?? 0;
      const light =
        i % 4 === 3
          ? value
          : value <= 0.0031308
            ? value * 12.92
            : 1.055 * value ** (1 / 2.4) - 0.055;
      out[i] = light * 255;
    }
  } else {
    out.set(source);
  }
  return out;
}

function isUniform(data: Uint8ClampedArray<ArrayBuffer>): boolean {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
  return pixels.every((pixel) => pixel === pixels[0]);
}
