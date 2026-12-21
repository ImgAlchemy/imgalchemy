import type { Bytes } from './bytes.ts';

/** What the user asked to keep (never 'none' here: nothing is read then). */
export interface MetadataChoice {
  /** `date`: capture date and orientation. `all`: everything we know how to keep. */
  keep: 'date' | 'all';
  /** GPS position and place names: only with the separate checkbox, and only with `all`. */
  location: boolean;
}

/** Kinds of details a converted file kept, as its card lists them. */
export const KEPT_KINDS = ['date', 'camera', 'text', 'location'] as const;
export type MetadataKind = (typeof KEPT_KINDS)[number];

/** Metadata blocks as found in, or written to, an image file. */
export interface MetadataBlocks {
  /** A TIFF structure, without the "Exif\0\0" prefix JPEG adds. */
  exif: Bytes | null;
  /** An XMP packet (UTF-8 XML). */
  xmp: Bytes | null;
}
