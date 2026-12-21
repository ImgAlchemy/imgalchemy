import type { Pixels } from '../pipeline/pixels.ts';

/**
 * 24-bit BMP (BITMAPINFOHEADER, bottom-up rows padded to 4 bytes): the most compatible variant.
 * Flatten transparency before calling this.
 */
export function encodeBmp({ data, width, height }: Pixels): Uint8Array<ArrayBuffer> {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const fileSize = 54 + pixelBytes;
  const out = new Uint8Array(fileSize);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true); // pixel data offset
  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    let dst = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const p = src + x * 4;
      out[dst++] = data[p + 2] ?? 0; // B
      out[dst++] = data[p + 1] ?? 0; // G
      out[dst++] = data[p] ?? 0; // R
    }
  }
  return out;
}
