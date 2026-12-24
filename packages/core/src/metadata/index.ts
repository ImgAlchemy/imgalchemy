import type { FormatId } from '@imgalchemy/formats';

import type { Bytes } from './bytes.ts';
import { readBlocks, writeBlocks } from './containers.ts';
import { parseExif, selectExif } from './exif.ts';
import {
  KEPT_KINDS,
  type MetadataKind,
  type MetadataBlocks,
  type MetadataChoice,
} from './types.ts';
import { selectXmp } from './xmp.ts';

export interface SelectedMetadata {
  blocks: MetadataBlocks;
  kept: MetadataKind[];
  /** Roughly what it adds to the file, for the "compress to a size" tool. */
  byteLength: number;
}

/** Headers and padding around the two blocks, in the most verbose container (AVIF). */
const CONTAINER_BYTES = 512;

/** Runs on files we don't control: whatever is wrong with them, the image still converts. */
function attempt<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Reads the source's metadata and keeps what the user asked for. Null: nothing to keep. */
export function selectMetadata(
  source: ArrayBuffer,
  from: FormatId,
  choice: MetadataChoice,
  output: { width: number; height: number },
): SelectedMetadata | null {
  const found = attempt(() => readBlocks(new Uint8Array(source), from));
  if (!found) return null;
  const exif = attempt(() => {
    const parsed = found.exif && parseExif(found.exif);
    // Every decoder applies the orientation to the pixels, except the TIFF one (utif2).
    return parsed && selectExif(parsed, choice, { ...output, rotated: from !== 'tiff' });
  });
  const xmp = attempt(() => found.xmp && selectXmp(found.xmp, choice));
  if (!exif && !xmp) return null;
  const blocks: MetadataBlocks = { exif: exif?.bytes ?? null, xmp: xmp?.bytes ?? null };
  return {
    blocks,
    kept: KEPT_KINDS.filter((kind) => exif?.kept.has(kind) || xmp?.kept.has(kind)),
    byteLength: (blocks.exif?.length ?? 0) + (blocks.xmp?.length ?? 0) + CONTAINER_BYTES,
  };
}

/** The encoded file with its metadata; null when it can't be added (the file stays as it is). */
export function addMetadata(
  output: ArrayBuffer,
  to: FormatId,
  metadata: SelectedMetadata,
  size: { width: number; height: number },
): ArrayBuffer | null {
  return attempt(() => {
    const file: Bytes = new Uint8Array(output);
    return writeBlocks(file, to, metadata.blocks, size).buffer;
  });
}
