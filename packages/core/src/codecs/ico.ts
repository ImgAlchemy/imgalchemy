/** Sizes written into a .ico, from the registry option ("16,32,48,256"). */
export function parseIcoSizes(value: unknown): number[] {
  const sizes = String(value ?? '16,32,48,256')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 256);
  return [...new Set(sizes)].sort((a, b) => a - b);
}

/**
 * ICO container with PNG-compressed images (supported since Windows Vista and by every browser).
 * Each entry is a square PNG of `size` pixels.
 */
export function buildIco(
  entries: Array<{ size: number; png: Uint8Array }>,
): Uint8Array<ArrayBuffer> {
  const headerSize = 6 + 16 * entries.length;
  const total = headerSize + entries.reduce((n, e) => n + e.png.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, entries.length, true);

  let offset = headerSize;
  entries.forEach(({ size, png }, i) => {
    const dir = 6 + i * 16;
    out[dir] = size >= 256 ? 0 : size; // 0 means 256
    out[dir + 1] = size >= 256 ? 0 : size;
    out[dir + 2] = 0; // palette colors
    out[dir + 3] = 0; // reserved
    view.setUint16(dir + 4, 1, true); // color planes
    view.setUint16(dir + 6, 32, true); // bits per pixel
    view.setUint32(dir + 8, png.length, true);
    view.setUint32(dir + 12, offset, true);
    out.set(png, offset);
    offset += png.length;
  });
  return out;
}
