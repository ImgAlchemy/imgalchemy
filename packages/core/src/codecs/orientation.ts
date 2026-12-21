import type { FormatId } from '@imgalchemy/formats';

import type { Bytes } from '../metadata/bytes.ts';
import { readBlocks } from '../metadata/containers.ts';
import { find, numberOf, parseExif } from '../metadata/exif.ts';
import { readBoxes } from '../metadata/isobmff.ts';

const ORIENTATION = 0x0112;

/** EXIF orientation of quarter turns to the left (0 to 3), then of a mirror: none, axis 0 or 1. */
const TURNS = [
  [1, 8, 3, 6],
  [4, 5, 2, 7],
  [2, 7, 4, 5],
];

/** AVIF says it in boxes of its own, and its EXIF doesn't count. */
function avifOrientation(file: Bytes): number {
  // `meta` starts with its version.
  const meta = readBoxes(file).find((box) => box.type === 'meta');
  const properties = readBoxes(meta?.body ?? new Uint8Array(0), 4).find((b) => b.type === 'iprp');
  const list = readBoxes(properties?.body ?? new Uint8Array(0)).find((b) => b.type === 'ipco');
  let turns = 0;
  let mirror = 0;
  for (const { type, body } of readBoxes(list?.body ?? new Uint8Array(0))) {
    if (type === 'irot') turns = (body[0] ?? 0) & 3;
    if (type === 'imir') mirror = ((body[0] ?? 0) & 1) + 1;
  }
  return TURNS[mirror]?.[turns] ?? 1;
}

/** How to turn the pixels of a file, 1 to 8 as in EXIF. 1 when it doesn't say. */
export function orientationOf(file: Bytes, from: FormatId): number {
  try {
    if (from === 'avif') return avifOrientation(file);
    const { exif } = readBlocks(file, from);
    const parsed = exif && parseExif(exif);
    return (parsed && numberOf(find(parsed.ifd0, ORIENTATION), parsed.little)) ?? 1;
  } catch {
    return 1; // Damaged metadata: the image still converts.
  }
}
