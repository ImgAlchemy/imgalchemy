import { FORMATS } from './registry.ts';
import type { ConvertOptions, Engine, FormatId } from './types.ts';

const isLocal = (e: Engine) => e !== 'server';

/** Formats whose animations are read and written on the device (PNG: APNG). */
export const ANIMATED_FORMATS: ReadonlySet<FormatId> = new Set(['gif', 'webp', 'png']);

/** Default WebP effort (libwebp "method"): the only one the browser encoder produces. */
const WEBP_NATIVE_EFFORT = FORMATS.webp.options.find((o) => o.key === 'effort')?.default;

/** Output options the browser's native encoders can't honour: they need our wasm encoders. */
function needsWasmEncoder(to: FormatId, opts: ConvertOptions): boolean {
  switch (to) {
    case 'jpg':
      return opts.progressive === true; // MozJPEG
    case 'png':
      return opts.optimize === true || opts.palette === true; // OxiPNG / quantization
    case 'webp':
      return (
        opts.lossless === true || (opts.effort !== undefined && opts.effort !== WEBP_NATIVE_EFFORT)
      );
    default:
      return false;
  }
}

/** Output options only the server can honour. */
function needsServer(from: FormatId, to: FormatId, opts: ConvertOptions): boolean {
  if (to === 'avif' && Number(opts.bitDepth) === 10) return true;
  // Animated AVIF and JPEG XL: no local encoder or reader for their frames.
  return (
    keepsAnimation(from, to, opts) && !(ANIMATED_FORMATS.has(from) && ANIMATED_FORMATS.has(to))
  );
}

/** True when the input is animated and the output can keep the animation. */
export function keepsAnimation(from: FormatId, to: FormatId, opts: ConvertOptions): boolean {
  return (
    opts.animated === true && FORMATS[from].features.animation && FORMATS[to].features.animation
  );
}

function canServer(from: FormatId, to: FormatId): boolean {
  return FORMATS[from].decode.includes('server') && FORMATS[to].encode.includes('server');
}

/**
 * Picks the engine for converting `from` to `to` with these options.
 * Local engines are preferred: `native` when the browser's own codecs can do both ends,
 * `wasm` when the pipeline needs our worker codecs, `server` only when the device can't.
 * Returns null if the pair is impossible.
 *
 * This is the static answer from the registry: `native` falls back to `wasm` where the browser
 * can't do it.
 */
export function route(from: FormatId, to: FormatId, opts: ConvertOptions = {}): Engine | null {
  const src = FORMATS[from];
  const dst = FORMATS[to];
  if (src.decode.length === 0 || dst.encode.length === 0) return null;

  // Every animated format is decoded and encoded by the server, so this only returns null for
  // options the server can't honour for this input (e.g. SVG to 10-bit AVIF).
  if (needsServer(from, to, opts)) return canServer(from, to) ? 'server' : null;

  const decodesLocally = src.decode.some(isLocal);
  const encodesLocally = dst.encode.some(isLocal);
  if (decodesLocally && encodesLocally) {
    const nativeBothEnds = src.decode.includes('native') && dst.encode.includes('native');
    const wasm = needsWasmEncoder(to, opts) || keepsAnimation(from, to, opts);
    return nativeBothEnds && !wasm ? 'native' : 'wasm';
  }

  return canServer(from, to) ? 'server' : null;
}
