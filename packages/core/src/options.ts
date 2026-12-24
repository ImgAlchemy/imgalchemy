import { toPicture } from '#runtime/page';
import type { FormatId } from '@imgalchemy/formats';

import type { Area, HideMode } from './edit/areas.ts';
import { DEFAULT_HIDE } from './edit/areas.ts';
import { DEFAULT_MARK, type MarkLayout } from './edit/settings.ts';
import { ImgAlchemyError } from './errors.ts';
import type { MetadataChoice } from './metadata/types.ts';
import { toRgba } from './page/rgba.ts';
import type { EncodeSource } from './converter.ts';
import type { Edit, EngineOptions, Picture, Step } from './types.ts';

export interface ResizeOptions {
  width?: number;
  height?: number;
  /**
   * With both sides: `inside` (default) fits in the box, `cover` fills it and crops what
   * overflows, `fill` stretches.
   */
  fit?: 'inside' | 'cover' | 'fill';
  /** Keep images smaller than the box as they are. Default false. */
  withoutEnlargement?: boolean;
}

/** Changes made to the original picture, before `resize`. */
export interface TransformOptions {
  /** Clockwise. */
  rotate?: 0 | 90 | 180 | 270;
  flip?: 'horizontal' | 'vertical' | 'both';
  /** The part to keep, in pixels of the picture once turned and flipped. */
  crop?: { x: number; y: number; width: number; height: number };
}

export interface HideOptions {
  areas: readonly Area[];
  /** Default `blur`. */
  mode?: HideMode;
  /** 1–100. Default 60. */
  strength?: number;
}

export interface WatermarkOptions extends Partial<MarkLayout> {
  /** Text or logo, already drawn. It is copied: the same one can serve again. */
  image: EncodeSource;
}

/** Options of an output format. The ones that mean nothing to a format are ignored. */
export interface EncodeOptions {
  /** 1–100. Default: 82 for JPEG, 80 for WebP, 60 for AVIF. */
  quality?: number;
  /** Largest output, in bytes. Lowers the quality (JPEG, WebP, AVIF), or the colors and frames. */
  maxBytes?: number;
  /** WebP. */
  lossless?: boolean;
  /** Slower and smaller: WebP 0–6, AVIF 0–9. Default 4. */
  effort?: number;
  /** AVIF. 10 bits need a server. */
  bitDepth?: 8 | 10;
  /** JPEG: progressive, with MozJPEG (smaller, slower). */
  progressive?: boolean;
  /** PNG: smaller file with OxiPNG, same pixels. */
  optimize?: boolean;
  /** Behind transparent pixels, for JPEG, BMP and PDF. Default `#ffffff`. */
  background?: string;
  /** GIF: 2–256. Default 256. */
  colors?: number;
  /** GIF. Default true. */
  dithering?: boolean;
  /** ICO: sizes in the file, 256 at most. Default 16, 32, 48 and 256. */
  sizes?: readonly number[];
  /** PDF: size of the page. Default `fit`, the size of the image. */
  pageSize?: 'fit' | 'a4' | 'letter';
  /** PDF: in millimeters. */
  margin?: number;
}

/**
 * - `none` (default): nothing is kept, not even the place where a photo was taken;
 * - `keep-safe`: the date and the orientation;
 * - `all`: everything the output can hold, the GPS position included.
 */
export type MetadataOption = 'none' | 'keep-safe' | 'all' | MetadataChoice;

export interface ConvertOptions extends EncodeOptions {
  resize?: ResizeOptions;
  transform?: TransformOptions;
  hide?: HideOptions;
  watermark?: WatermarkOptions;
  metadata?: MetadataOption;
  /** Page of a PDF or TIFF to convert, from 1. Default 1. */
  page?: number;
  /** Animated output. Default: as the input. */
  loop?: 'source' | 'forever' | number;
  /** Animated output: 0.5–2. */
  speed?: number;
  /** Animated output: keep one frame out of two. */
  dropFrames?: boolean;
  /** Format of the input, when it is already known. Default: detected from its first bytes. */
  from?: FormatId;
  /** Rejects with an `AbortError`, and stops the work. */
  signal?: AbortSignal;
  onProgress?: (step: Step) => void;
}

export interface DecodeOptions {
  /** Shrinks the image so that no side is longer. */
  maxSide?: number;
  page?: number;
  from?: FormatId;
  signal?: AbortSignal;
}

const invalid = (message: string) => new ImgAlchemyError('INVALID_ARGUMENT', message);

const METADATA: Record<'keep-safe' | 'all', MetadataChoice> = {
  'keep-safe': { keep: 'date', location: false },
  all: { keep: 'all', location: true },
};

export function checkPage(page: number | undefined): void {
  if (page !== undefined && !(Number.isInteger(page) && page >= 1)) {
    throw invalid('page must be a whole number, from 1.');
  }
}

/** The options of the engine, plain data that can go to a worker. */
export function toEngineOptions(options: ConvertOptions): EngineOptions {
  const {
    resize,
    transform: _transform,
    hide: _hide,
    watermark: _watermark,
    metadata,
    sizes,
    from: _from,
    signal: _signal,
    onProgress: _onProgress,
    ...plain
  } = options;
  checkPage(options.page);
  const engine: EngineOptions = { ...plain };
  if (resize) engine.resize = { fit: 'inside', withoutEnlargement: false, ...resize };
  if (sizes) engine.sizes = sizes.join(',');
  if (metadata && metadata !== 'none') {
    const choice = typeof metadata === 'string' ? METADATA[metadata] : metadata;
    if (!choice) throw invalid(`Unknown metadata option: ${String(metadata)}.`);
    engine.metadata = choice;
  }
  return engine;
}

/** What to change in the picture, or undefined when nothing is. */
export async function toEdit(options: ConvertOptions): Promise<Edit | undefined> {
  const { transform, hide, watermark } = options;
  const edit: Edit = {};
  if (transform) {
    const { rotate = 0, flip, crop } = transform;
    if (rotate % 90 !== 0) throw invalid('rotate must be 0, 90, 180 or 270.');
    edit.turn = {
      angle: rotate,
      flipX: flip === 'horizontal' || flip === 'both',
      flipY: flip === 'vertical' || flip === 'both',
      box: crop
        ? { x: crop.x, y: crop.y, w: crop.width, h: crop.height }
        : { x: 0, y: 0, w: Infinity, h: Infinity },
    };
  }
  if (hide && hide.areas.length > 0) {
    const { areas, mode = DEFAULT_HIDE.mode, strength = DEFAULT_HIDE.strength } = hide;
    edit.hide = { areas, spec: { mode, strength } };
  }
  if (watermark) {
    const { image, ...layout } = watermark;
    edit.mark = {
      picture: await toPicture('data' in image ? toRgba(image) : (image as Picture)),
      layout: { ...DEFAULT_MARK, ...layout },
    };
  }
  return Object.keys(edit).length > 0 ? edit : undefined;
}
