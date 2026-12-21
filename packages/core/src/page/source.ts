import { DETECT_BYTES, type FormatId, detect } from '@imgalchemy/formats';

import { ImgAlchemyError } from '../errors.ts';
import type { ImgAlchemyPlugin, PageDecodeOptions } from '../plugin.ts';
import type { Source } from '../types.ts';

/** The format of a file, read from its first bytes. */
export async function detectFormat(file: Blob): Promise<FormatId> {
  const head = new Uint8Array(await file.slice(0, DETECT_BYTES).arrayBuffer());
  const format = detect(head, (file as Partial<File>).name);
  if (!format) throw new ImgAlchemyError('UNSUPPORTED_PAIR', 'This file is not a known image.');
  return format;
}

/**
 * SVG can only be drawn on the page (no DOM in workers). It goes through an <img>, where scripts
 * never run and external resources are never loaded.
 */
async function rasterizeSvg(file: Blob): Promise<ImageBitmap> {
  // An <img> only takes an SVG that says it is one.
  const url = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    // SVGs without intrinsic size get a sensible default width.
    const width = img.naturalWidth || 1024;
    const height = img.naturalHeight || Math.round(width * 0.75);
    return await createImageBitmap(img, { resizeWidth: width, resizeHeight: height });
  } catch (cause) {
    throw new ImgAlchemyError('CORRUPT_FILE', 'Could not draw this SVG file.', { cause });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reads the file, and decodes on the page what has to be. */
export async function openSource(
  file: Blob,
  from: FormatId,
  plugins: readonly ImgAlchemyPlugin[],
  options: PageDecodeOptions & { keepMetadata: boolean },
): Promise<Source> {
  if (from === 'svg') return { kind: 'bitmap', bitmap: await rasterizeSvg(file), from };
  const decoder = plugins.find((plugin) => plugin.page && plugin.decodes.includes(from))?.page;
  if (decoder) return { kind: 'bitmap', from, ...(await decoder.decode(file, from, options)) };
  if (from === 'heic') {
    // Safari decodes HEIC on the page (fast, rotation applied); elsewhere a plugin does it.
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (bitmap) {
      const metadataSource = options.keepMetadata ? await file.arrayBuffer() : undefined;
      return { kind: 'bitmap', bitmap, from, metadataSource };
    }
  }
  return { kind: 'file', input: await file.arrayBuffer(), from };
}
