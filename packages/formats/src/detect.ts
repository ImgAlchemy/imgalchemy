import { formatFromExtension } from './lookup.ts';
import { FORMATS } from './registry.ts';
import type { FormatId, MagicSignature } from './types.ts';

/** How many leading bytes `detect()` needs. Read this much of the file (or all of it if smaller). */
export const DETECT_BYTES = 4100;

/** Order matters: RAW signatures are TIFF variants, so they are tried before TIFF. */
const SIGNATURE_ORDER: FormatId[] = [
  'png',
  'jpg',
  'gif',
  'webp',
  'jxl',
  'psd',
  'pdf',
  'raw',
  'tiff',
  'ico',
  'bmp',
];

const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']);
const AVIF_BRANDS = new Set(['avif', 'avis']);
/** Raw files that use a plain TIFF header: only the extension tells them apart. */
const TIFF_BASED_RAW_EXTENSIONS = new Set(['nef', 'nrw', 'arw', 'dng', 'cr2', 'orf', 'rw2']);

function matches(bytes: Uint8Array, sig: MagicSignature): boolean {
  if (bytes.length < sig.offset + sig.bytes.length) return false;
  return sig.bytes.every((b, i) => b === null || bytes[sig.offset + i] === b);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/**
 * ISO-BMFF (`ftyp` box): HEIC, AVIF and CR3 share the container. The major brand is often the
 * generic `mif1`/`msf1`, so compatible brands decide; AVIF wins when both families are listed.
 */
function detectFtyp(bytes: Uint8Array): FormatId | null {
  if (bytes.length < 12 || ascii(bytes, 4, 8) !== 'ftyp') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxSize = Math.min(view.getUint32(0), bytes.length);
  const brands = [ascii(bytes, 8, 12)];
  for (let i = 16; i + 4 <= boxSize; i += 4) brands.push(ascii(bytes, i, i + 4));

  if (brands.includes('crx ')) return 'raw';
  if (brands.some((b) => AVIF_BRANDS.has(b))) return 'avif';
  if (brands.some((b) => HEIC_BRANDS.has(b))) return 'heic';
  if (brands.includes('mif1') || brands.includes('msf1')) return 'heic';
  return null;
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  // The prolog and the root tag are ASCII, so a byte-to-char read is enough (no DOM API needed).
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0; // UTF-8 BOM
  const head = ascii(bytes, start, Math.min(bytes.length, DETECT_BYTES)).trimStart();
  if (!head.startsWith('<')) return false;
  // Skip the XML declaration, comments and a doctype, then expect the <svg> root element.
  const withoutProlog = head.replace(
    /^(?:<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|\s+)*/i,
    '',
  );
  return /^<svg[\s>]/i.test(withoutProlog);
}

/**
 * Detects the real format of a file from its first bytes (never trust the extension).
 * `fileName` is only used for formats without a reliable signature (TGA) and for raw files
 * that look like plain TIFF (NEF, ARW, DNG).
 *
 * @param bytes the first `DETECT_BYTES` bytes of the file (or the whole file)
 * @returns the format, or null if it is not a supported image
 */
export function detect(bytes: Uint8Array, fileName?: string): FormatId | null {
  const fromName = fileName ? formatFromExtension(fileName) : null;

  const iso = detectFtyp(bytes);
  if (iso) return iso;

  for (const id of SIGNATURE_ORDER) {
    if (FORMATS[id].magic.some((sig) => matches(bytes, sig))) {
      if (id === 'tiff' && fromName === 'raw') {
        const ext = fileName?.slice(fileName.lastIndexOf('.') + 1).toLowerCase() ?? '';
        if (TIFF_BASED_RAW_EXTENSIONS.has(ext)) return 'raw';
      }
      return id;
    }
  }

  if (looksLikeSvg(bytes)) return 'svg';

  // TGA has no header signature: accept it on extension when nothing else matched.
  if (fromName === 'tga' && bytes.length >= 18) return 'tga';

  return null;
}
