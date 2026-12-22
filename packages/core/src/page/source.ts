import { openBitmap, rasterizeSvg } from '#runtime/page';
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

/** Reads the file, and decodes on the page what has to be. */
export async function openSource(
  file: Blob,
  from: FormatId,
  plugins: readonly ImgAlchemyPlugin[],
  options: PageDecodeOptions & { keepMetadata: boolean },
): Promise<Source> {
  if (from === 'svg') return { kind: 'bitmap', bitmap: await rasterizeSvg(file), from };
  const decoder = plugins.find((plugin) => plugin.page && plugin.decodes.includes(from))?.page;
  if (decoder) {
    const decoded = await decoder.decode(file, from, options);
    return 'bitmap' in decoded
      ? { kind: 'bitmap', from, ...decoded }
      : { kind: 'file', ...decoded };
  }
  if (from === 'heic' && !plugins.some((plugin) => plugin.decodes.includes('heic'))) {
    // Safari decodes HEIC on the page (fast, rotation applied); elsewhere a plugin does it. With
    // the plugin, Safari uses it too: its own decoder draws in the HDR gain map of iPhone photos.
    const bitmap = await openBitmap(file);
    if (bitmap) {
      const metadataSource = options.keepMetadata ? await file.arrayBuffer() : undefined;
      return { kind: 'bitmap', bitmap, from, metadataSource };
    }
  }
  return { kind: 'file', input: await file.arrayBuffer(), from };
}
