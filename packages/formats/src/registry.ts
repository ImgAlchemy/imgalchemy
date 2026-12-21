import type { FormatDef, FormatId, MagicSignature, OptionDef } from './types.ts';

/** Signature from an ASCII string, `?` being a wildcard byte. */
function ascii(offset: number, text: string): MagicSignature {
  return { offset, bytes: [...text].map((c) => (c === '?' ? null : c.charCodeAt(0))) };
}

function hex(offset: number, bytes: Array<number | null>): MagicSignature {
  return { offset, bytes };
}

/** ISO-BMFF `ftyp` box with the given major brand (HEIC, AVIF, CR3). */
function ftyp(brand: string): MagicSignature {
  return ascii(4, `ftyp${brand}`);
}

const quality = (value: number): OptionDef => ({
  key: 'quality',
  type: 'range',
  min: 1,
  max: 100,
  step: 1,
  default: value,
  labelKey: 'options.quality',
});

const lossless: OptionDef = {
  key: 'lossless',
  type: 'boolean',
  default: false,
  labelKey: 'options.lossless',
};

const effort = (value: number, max: number, min = 0): OptionDef => ({
  key: 'effort',
  type: 'range',
  min,
  max,
  step: 1,
  default: value,
  labelKey: 'options.effort',
});

/** Outputs that keep animations (GIF, WebP, APNG). */
const animation: OptionDef[] = [
  {
    key: 'loop',
    type: 'select',
    choices: ['source', 'forever', '1', '2', '3', '5', '10'],
    default: 'source',
    labelKey: 'options.loop',
    animationOnly: true,
  },
  {
    key: 'speed',
    type: 'select',
    choices: ['0.5', '0.75', '1', '1.25', '1.5', '2'],
    default: '1',
    labelKey: 'options.speed',
    animationOnly: true,
  },
  {
    key: 'dropFrames',
    type: 'boolean',
    default: false,
    labelKey: 'options.dropFrames',
    animationOnly: true,
  },
];

const background: OptionDef = {
  key: 'background',
  type: 'color',
  default: '#ffffff',
  labelKey: 'options.background',
};

const NO_FEATURES = {
  transparency: false,
  animation: false,
  lossy: false,
  lossless: false,
  multiPage: false,
  metadata: false,
};

/**
 * The format registry. Single source of truth for
 * detection, routing, and what an application shows of a format (name, options, color).
 * Adding a format: add its id to `FORMAT_IDS`, an entry here, a fixture and tests.
 */
export const FORMATS: Readonly<Record<FormatId, FormatDef>> = {
  jpg: {
    id: 'jpg',
    label: 'JPEG',
    extensions: ['jpg', 'jpeg', 'jfif', 'jpe'],
    slugAliases: ['jpeg', 'jfif'],
    mime: ['image/jpeg', 'image/pjpeg'],
    color: '#f97316',
    magic: [hex(0, [0xff, 0xd8, 0xff])],
    decode: ['native', 'wasm', 'server'],
    encode: ['native', 'wasm', 'server'],
    features: { ...NO_FEATURES, lossy: true, metadata: true },
    options: [
      quality(82),
      { key: 'progressive', type: 'boolean', default: true, labelKey: 'options.progressive' },
      background,
    ],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  png: {
    id: 'png',
    label: 'PNG',
    extensions: ['png', 'apng'],
    slugAliases: ['apng'],
    mime: ['image/png', 'image/apng'],
    color: '#3b82f6',
    magic: [hex(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    decode: ['native', 'wasm', 'server'],
    encode: ['native', 'wasm', 'server'],
    // Animation: APNG, shown by every current browser.
    features: {
      ...NO_FEATURES,
      transparency: true,
      animation: true,
      lossless: true,
      metadata: true,
    },
    options: [
      {
        key: 'compressionLevel',
        type: 'range',
        min: 0,
        max: 9,
        step: 1,
        default: 6,
        labelKey: 'options.compressionLevel',
      },
      { key: 'optimize', type: 'boolean', default: false, labelKey: 'options.optimize' },
      { key: 'palette', type: 'boolean', default: false, labelKey: 'options.palette' },
      ...animation,
    ],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  webp: {
    id: 'webp',
    label: 'WebP',
    extensions: ['webp'],
    slugAliases: [],
    mime: ['image/webp'],
    color: '#22c55e',
    magic: [ascii(0, 'RIFF????WEBP')],
    decode: ['native', 'wasm', 'server'],
    encode: ['native', 'wasm', 'server'],
    features: {
      ...NO_FEATURES,
      transparency: true,
      animation: true,
      lossy: true,
      lossless: true,
      metadata: true,
    },
    options: [quality(80), lossless, effort(4, 6), ...animation],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  avif: {
    id: 'avif',
    label: 'AVIF',
    extensions: ['avif'],
    slugAliases: [],
    mime: ['image/avif'],
    color: '#14b8a6',
    magic: [ftyp('avif'), ftyp('avis')],
    decode: ['native', 'wasm', 'server'],
    encode: ['wasm', 'server'],
    features: {
      ...NO_FEATURES,
      transparency: true,
      animation: true,
      lossy: true,
      lossless: true,
      metadata: true,
    },
    options: [
      quality(60),
      effort(4, 9),
      {
        key: 'bitDepth',
        type: 'select',
        choices: ['8', '10'],
        default: '8',
        labelKey: 'options.bitDepth',
      },
    ],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  gif: {
    id: 'gif',
    label: 'GIF',
    extensions: ['gif'],
    slugAliases: [],
    mime: ['image/gif'],
    color: '#eab308',
    magic: [ascii(0, 'GIF87a'), ascii(0, 'GIF89a')],
    // Native decoding gives the first frame; the worker reads the others itself and writes GIFs,
    // still or animated, with gifenc (MIT).
    decode: ['native', 'server'],
    encode: ['wasm', 'server'],
    features: { ...NO_FEATURES, transparency: true, animation: true, lossless: true },
    options: [
      {
        key: 'colors',
        type: 'range',
        min: 2,
        max: 256,
        step: 1,
        default: 256,
        labelKey: 'options.colors',
      },
      { key: 'dithering', type: 'boolean', default: true, labelKey: 'options.dithering' },
      ...animation,
    ],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  jxl: {
    id: 'jxl',
    label: 'JPEG XL',
    extensions: ['jxl'],
    slugAliases: [],
    mime: ['image/jxl'],
    color: '#6366f1',
    magic: [
      hex(0, [0xff, 0x0a]),
      hex(0, [0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]),
    ],
    decode: ['wasm', 'server'],
    // Decoder only on the device (@jsquash/jxl, ~307 KB gz, loaded when a .jxl is converted);
    // the encoder is too heavy for the browser (~500 KB gz): JXL output goes to the server.
    encode: ['server'],
    features: {
      ...NO_FEATURES,
      transparency: true,
      animation: true,
      lossy: true,
      lossless: true,
      metadata: true,
    },
    options: [quality(80), lossless, effort(7, 9, 1)],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
  heic: {
    id: 'heic',
    label: 'HEIC',
    extensions: ['heic', 'heif', 'hif'],
    slugAliases: ['heif'],
    mime: ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'],
    color: '#ec4899',
    magic: ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].map(ftyp),
    // Native = Safari's own decoder (macOS, iOS); checked at runtime.
    decode: ['native', 'wasm', 'server'],
    // Input only: HEVC encoders are GPL (x265), and HEVC is patented.
    encode: [],
    features: { ...NO_FEATURES, transparency: true, lossy: true, metadata: true },
    options: [],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  svg: {
    id: 'svg',
    label: 'SVG',
    extensions: ['svg'],
    slugAliases: [],
    mime: ['image/svg+xml'],
    color: '#84cc16',
    magic: [],
    decode: ['native'],
    encode: [],
    features: { ...NO_FEATURES, transparency: true, lossless: true },
    options: [],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  bmp: {
    id: 'bmp',
    label: 'BMP',
    extensions: ['bmp', 'dib'],
    slugAliases: [],
    mime: ['image/bmp', 'image/x-ms-bmp'],
    color: '#64748b',
    magic: [ascii(0, 'BM')],
    decode: ['native', 'server'],
    // Written by a small encoder in the worker (no canvas support for BMP).
    encode: ['wasm', 'server'],
    features: { ...NO_FEATURES, lossless: true },
    options: [background],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  ico: {
    id: 'ico',
    label: 'ICO',
    extensions: ['ico'],
    slugAliases: ['favicon'],
    mime: ['image/x-icon', 'image/vnd.microsoft.icon'],
    color: '#06b6d4',
    magic: [hex(0, [0x00, 0x00, 0x01, 0x00])],
    decode: ['wasm', 'server'],
    encode: ['wasm', 'server'],
    features: { ...NO_FEATURES, transparency: true, lossless: true, multiPage: true },
    options: [
      {
        key: 'sizes',
        type: 'select',
        choices: ['16,32,48,256', '16,32,48', '16,32', '256'],
        default: '16,32,48,256',
        labelKey: 'options.icoSizes',
      },
    ],
    seo: { popularAsSource: false, popularAsTarget: true },
  },
  tiff: {
    id: 'tiff',
    label: 'TIFF',
    extensions: ['tif', 'tiff'],
    slugAliases: ['tif'],
    mime: ['image/tiff'],
    color: '#a16207',
    magic: [hex(0, [0x49, 0x49, 0x2a, 0x00]), hex(0, [0x4d, 0x4d, 0x00, 0x2a])],
    decode: ['wasm', 'server'],
    encode: ['server'],
    features: {
      ...NO_FEATURES,
      transparency: true,
      lossy: true,
      lossless: true,
      multiPage: true,
      metadata: true,
    },
    options: [
      {
        key: 'compression',
        type: 'select',
        choices: ['lzw', 'deflate', 'none'],
        default: 'lzw',
        labelKey: 'options.tiffCompression',
      },
    ],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  tga: {
    id: 'tga',
    label: 'TGA',
    extensions: ['tga', 'icb', 'vda', 'vst'],
    slugAliases: [],
    mime: ['image/x-tga', 'image/x-targa'],
    color: '#78716c',
    magic: [],
    decode: ['server'],
    encode: ['server'],
    features: { ...NO_FEATURES, transparency: true, lossless: true },
    options: [],
    seo: { popularAsSource: false, popularAsTarget: false },
  },
  psd: {
    id: 'psd',
    label: 'PSD',
    extensions: ['psd'],
    slugAliases: [],
    mime: ['image/vnd.adobe.photoshop', 'application/x-photoshop'],
    color: '#0ea5e9',
    magic: [ascii(0, '8BPS')],
    // The flattened image inside the file (ag-psd), not the layers.
    decode: ['wasm', 'server'],
    encode: [],
    features: { ...NO_FEATURES, transparency: true, lossless: true, metadata: true },
    options: [],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  raw: {
    id: 'raw',
    label: 'RAW',
    extensions: ['cr2', 'cr3', 'nef', 'nrw', 'arw', 'dng', 'orf', 'raf', 'rw2'],
    slugAliases: ['nef', 'cr2', 'cr3', 'arw', 'dng', 'orf', 'raf', 'rw2'],
    mime: [
      'image/x-canon-cr2',
      'image/x-canon-cr3',
      'image/x-nikon-nef',
      'image/x-sony-arw',
      'image/x-adobe-dng',
      'image/x-olympus-orf',
      'image/x-fuji-raf',
      'image/x-panasonic-rw2',
    ],
    color: '#dc2626',
    // Only the signatures that differ from plain TIFF. NEF, ARW and DNG use a TIFF header and are
    // told apart by their extension in detect().
    magic: [
      ascii(0, 'II*\u0000????CR'),
      ftyp('crx '),
      ascii(0, 'IIRO'),
      ascii(0, 'IIRS'),
      ascii(0, 'MMOR'),
      ascii(0, 'FUJIFILMCCD-RAW'),
      hex(0, [0x49, 0x49, 0x55, 0x00]),
    ],
    // On the device: the JPEG preview stored by the camera, not a development of the sensor data.
    decode: ['wasm', 'server'],
    encode: [],
    features: { ...NO_FEATURES, lossless: true, metadata: true },
    options: [],
    seo: { popularAsSource: true, popularAsTarget: false },
  },
  pdf: {
    id: 'pdf',
    label: 'PDF',
    extensions: ['pdf'],
    slugAliases: [],
    mime: ['application/pdf'],
    color: '#e11d48',
    magic: [ascii(0, '%PDF-')],
    decode: ['wasm', 'server'],
    // Written on the device (one JPEG per page, packages/core/src/codecs/pdf.ts).
    encode: ['wasm', 'server'],
    features: { ...NO_FEATURES, transparency: true, multiPage: true, metadata: true },
    options: [
      {
        key: 'pageSize',
        type: 'select',
        choices: ['fit', 'a4', 'letter'],
        default: 'fit',
        labelKey: 'options.pageSize',
      },
      {
        key: 'margin',
        type: 'range',
        min: 0,
        max: 50,
        step: 1,
        default: 0,
        labelKey: 'options.marginMm',
      },
    ],
    seo: { popularAsSource: true, popularAsTarget: true },
  },
};

/** Options shared by every output format. */
export const COMMON_OPTIONS: readonly OptionDef[] = [
  { key: 'keepMetadata', type: 'boolean', default: false, labelKey: 'options.keepMetadata' },
];

export const DEFAULT_RENAME_PATTERN = '{name}.{ext}';
