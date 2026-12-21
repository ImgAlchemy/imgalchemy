/** Format registry types. */

export const FORMAT_IDS = [
  'jpg',
  'png',
  'webp',
  'avif',
  'gif',
  'jxl',
  'heic',
  'svg',
  'bmp',
  'ico',
  'tiff',
  'tga',
  'psd',
  'raw',
  'pdf',
] as const;

export type FormatId = (typeof FORMAT_IDS)[number];

/**
 * - `native`: the browser's own codecs (`createImageBitmap`, `OffscreenCanvas.convertToBlob`)
 * - `wasm`: WebAssembly codecs in a Web Worker (still 100 % on the device)
 * - `server`: a server, outside of this library
 */
export type Engine = 'native' | 'wasm' | 'server';

/**
 * Magic-byte signature: `bytes` must match at `offset`. `null` is a wildcard byte.
 * A format matches when ANY of its signatures matches.
 */
export interface MagicSignature {
  offset: number;
  bytes: Array<number | null>;
}

export type OptionDef =
  | {
      key: string;
      type: 'range';
      min: number;
      max: number;
      step: number;
      default: number;
      labelKey: string;
    }
  | {
      key: string;
      type: 'boolean';
      default: boolean;
      labelKey: string;
      /** Only does something when the input is animated. */
      animationOnly?: boolean;
    }
  | {
      key: string;
      type: 'select';
      choices: string[];
      default: string;
      labelKey: string;
      animationOnly?: boolean;
    }
  | { key: string; type: 'color'; default: string; labelKey: string };

export interface FormatDef {
  id: FormatId;
  /** Display name, e.g. "JPEG". Never translated. */
  label: string;
  /** File extensions without the dot, e.g. ['jpg', 'jpeg', 'jfif', 'jpe']. */
  extensions: string[];
  /** Extra SEO slugs mapping to this format, e.g. raw: ['nef', 'cr2', …]. */
  slugAliases: string[];
  mime: string[];
  /** Chip color (hex). */
  color: string;
  /** Empty when the format has no reliable signature (SVG is sniffed as text, TGA by extension). */
  magic: MagicSignature[];
  /** Engines that can read it, by preference. */
  decode: Engine[];
  /** Engines that can write it, by preference ([] = input only). */
  encode: Engine[];
  features: {
    transparency: boolean;
    animation: boolean;
    lossy: boolean;
    lossless: boolean;
    multiPage: boolean;
    metadata: boolean;
  };
  /** Output options (if encodable). */
  options: OptionDef[];
  seo: { popularAsSource: boolean; popularAsTarget: boolean };
}

export interface ConvertOptions {
  /** 1–100 */
  quality?: number;
  lossless?: boolean;
  effort?: number;
  /** Default false (privacy: strips GPS). */
  keepMetadata?: boolean;
  /** Hex color, used when dropping alpha. */
  background?: string;
  resize?: {
    width?: number;
    height?: number;
    fit: 'contain' | 'cover' | 'inside' | 'fill';
    withoutEnlargement: boolean;
  };
  /** Compress tool: largest output in bytes (JPEG, WebP, AVIF), reached by lowering the quality. */
  maxBytes?: number;
  rotate?: 0 | 90 | 180 | 270;
  flip?: 'h' | 'v';
  pages?: 'all' | number[];
  /** Pattern, default '{name}.{ext}'. */
  rename?: string;
  /** PNG: OxiPNG optimization (needs the wasm encoder). */
  optimize?: boolean;
  /** PNG: palette quantization (needs the wasm encoder). */
  palette?: boolean;
  /** JPG: progressive encoding (needs the MozJPEG wasm encoder). */
  progressive?: boolean;
  /** AVIF: 8 or 10 bits (10 = server only). */
  bitDepth?: 8 | 10;
  /** Set it when the input is animated (GIF/WebP), so the animation can be kept. */
  animated?: boolean;
  /** Format-specific options (e.g. ICO sizes). */
  [k: string]: unknown;
}

export function isFormatId(value: unknown): value is FormatId {
  return typeof value === 'string' && (FORMAT_IDS as readonly string[]).includes(value);
}
