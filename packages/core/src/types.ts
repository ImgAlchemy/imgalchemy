import type { ConvertOptions as EngineOptions, FormatId } from '@imgalchemy/formats';

import type { Area, HideSpec } from './edit/areas.ts';
import type { MarkLayout } from './edit/settings.ts';
import type { MetadataKind } from './metadata/types.ts';
import type { Pixels } from './pipeline/pixels.ts';

export type { EngineOptions };

/** Where a conversion is. `edit` covers the transform, the resize, hidden areas and watermark. */
export type Step = 'read' | 'decode' | 'edit' | 'encode' | 'metadata';

/** Drawn already: a bitmap in browsers, which can be transferred, pixels in Node. */
export type Picture = ImageBitmap | Pixels;

/** What is worth knowing about a conversion, besides its size. */
export interface ConvertInfo {
  /** Pages in the input, when it has several (TIFF, PDF): one is converted. */
  pages?: number;
  /** Frames of an animated input whose first frame only was converted. */
  frames?: number;
  /** Frames of the output, when it is animated too. */
  animatedFrames?: number;
  /** RAW: size of the camera's built-in JPEG preview, which is what was converted. */
  preview?: { width: number; height: number };
  /** `maxBytes` was asked for and even the lowest quality is above it. */
  targetMissed?: boolean;
  /** `metadata` was asked for: what the output really has (empty: the input had none). */
  kept?: MetadataKind[];
}

/** Quarter turns, then flips, then a box to keep, in pixels of the turned picture. */
export interface Turn {
  angle: number;
  flipX: boolean;
  flipY: boolean;
  box: { x: number; y: number; w: number; h: number };
}

export interface Edit {
  turn?: Turn;
  /** Text or logo, already drawn. Transferred to the worker. */
  mark?: { picture: Picture; layout: MarkLayout };
  hide?: { areas: readonly Area[]; spec: HideSpec };
}

/** What a job starts from. Buffers and bitmaps are transferred to the worker, pixels copied. */
export type Source =
  | {
      kind: 'file';
      input: ArrayBuffer;
      from: FormatId;
      /** Of the document that this file is a page of. */
      pages?: number;
    }
  | {
      /** Decoded on the page. */
      kind: 'bitmap';
      bitmap: ImageBitmap;
      from?: FormatId;
      pages?: number;
      /** The encoded input, when some of its metadata is to be kept. */
      metadataSource?: ArrayBuffer;
    }
  | { kind: 'pixels'; pixels: Pixels };

export interface Job {
  source: Source;
  edit?: Edit;
  options: EngineOptions;
  /** Null: give the pixels back. */
  target: { to: FormatId; engine: 'native' | 'wasm' } | null;
}

export interface JobResult {
  /** The encoded file, or the pixels when there is no target. */
  output: ArrayBuffer | Pixels;
  mime: string;
  width: number;
  height: number;
  info: ConvertInfo;
}
