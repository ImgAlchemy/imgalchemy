import { COMMON_OPTIONS, DEFAULT_RENAME_PATTERN, FORMATS } from './registry.ts';
import {
  type ConvertOptions,
  type Engine,
  FORMAT_IDS,
  type FormatDef,
  type FormatId,
} from './types.ts';

export function getFormat(id: FormatId): FormatDef {
  return FORMATS[id];
}

/** All formats, in `FORMAT_IDS` order. */
export function listFormats(): FormatDef[] {
  return FORMAT_IDS.map((id) => FORMATS[id]);
}

/** Formats we can read. */
export function inputFormats(): FormatDef[] {
  return listFormats().filter((f) => f.decode.length > 0);
}

/** Formats we can write. */
export function outputFormats(): FormatDef[] {
  return listFormats().filter((f) => f.encode.length > 0);
}

export function isLocalEngine(engine: Engine): engine is 'native' | 'wasm' {
  return engine !== 'server';
}

const byExtension = new Map<string, FormatId>();
const bySlug = new Map<string, FormatId>();
const byMime = new Map<string, FormatId>();
for (const f of listFormats()) {
  for (const ext of f.extensions) byExtension.set(ext, f.id);
  bySlug.set(f.id, f.id);
  for (const alias of f.slugAliases) bySlug.set(alias, f.id);
  for (const mime of f.mime) byMime.set(mime, f.id);
}

/** `photo.HEIC` → `heic`. Accepts a file name or a bare extension, with or without the dot. */
export function formatFromExtension(nameOrExt: string): FormatId | null {
  const dot = nameOrExt.lastIndexOf('.');
  const ext = (dot === -1 ? nameOrExt : nameOrExt.slice(dot + 1)).toLowerCase();
  return byExtension.get(ext) ?? null;
}

/** SEO slug → format: `jpg`, `jpeg`, `jfif` → jpg; `nef`, `cr2` → raw. */
export function formatFromSlug(slug: string): FormatId | null {
  return bySlug.get(slug.toLowerCase()) ?? null;
}

export function formatFromMime(mime: string): FormatId | null {
  return byMime.get(mime.toLowerCase().split(';')[0]?.trim() ?? '') ?? null;
}

/** Default output options of a format, plus the common ones (keepMetadata, rename). */
export function defaultOptions(id: FormatId): ConvertOptions {
  const options: ConvertOptions = { rename: DEFAULT_RENAME_PATTERN };
  for (const def of [...FORMATS[id].options, ...COMMON_OPTIONS]) {
    options[def.key] = def.default;
  }
  return options;
}
