import type { FormatId } from '@imgalchemy/formats';

/**
 * Number of frames in a GIF, read from its block structure without decoding any pixel.
 * Stops at `limit`: callers only need to know "more than one" (only the first frame is kept).
 */
export function gifFrameCount(bytes: Uint8Array, limit = 2): number {
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return 0;
  let at = 13;
  const packed = bytes[10] ?? 0;
  if (packed & 0x80) at += 3 * 2 ** ((packed & 0x07) + 1); // global color table
  // Data sub-blocks: length byte, data…, ended by a 0 length.
  const skipSubBlocks = () => {
    while (at < bytes.length) {
      const size = bytes[at] ?? 0;
      at += 1 + size;
      if (size === 0) return;
    }
  };
  let frames = 0;
  while (at < bytes.length && frames < limit) {
    const block = bytes[at];
    if (block === 0x2c) {
      frames++;
      const local = bytes[at + 9] ?? 0;
      at += 10;
      if (local & 0x80) at += 3 * 2 ** ((local & 0x07) + 1); // local color table
      at += 1; // LZW minimum code size
      skipSubBlocks();
    } else if (block === 0x21) {
      at += 2; // introducer + label
      skipSubBlocks();
    } else {
      break; // 0x3b trailer, or damaged data
    }
  }
  return frames;
}

/** The animation flag of the WebP header. */
const isAnimatedWebp = (b: Uint8Array) =>
  String.fromCharCode(...b.subarray(12, 16)) === 'VP8X' && ((b[20] ?? 0) & 2) !== 0;

/** An `acTL` chunk before the pixels makes a PNG an APNG. */
function isApng(b: Uint8Array): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length; at += 12 + view.getUint32(at)) {
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
  }
  return false;
}

/** Cheap check on the file's structure, before loading the code that reads animations. */
export function mayBeAnimated(b: Uint8Array, format: FormatId): boolean {
  if (format === 'gif') return gifFrameCount(b) > 1;
  if (format === 'webp') return isAnimatedWebp(b);
  return format === 'png' && isApng(b);
}
