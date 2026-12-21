import { describe, expect, it } from 'vitest';

import { DETECT_BYTES, detect } from './detect.ts';
import type { FormatId } from './types.ts';

const bytes = (...parts: Array<string | number[]>): Uint8Array => {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') for (const c of part) out.push(c.charCodeAt(0));
    else out.push(...part);
  }
  // Pad like a real file header would be.
  while (out.length < 32) out.push(0);
  return Uint8Array.from(out);
};

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

/** ISO-BMFF ftyp box: size, 'ftyp', major brand, minor version, compatible brands. */
const ftyp = (major: string, ...compatible: string[]) =>
  bytes(u32(16 + 4 * compatible.length), 'ftyp', major, [0, 0, 0, 0], compatible.join(''));

const samples: Array<[string, Uint8Array, FormatId, string?]> = [
  ['JPEG', bytes([0xff, 0xd8, 0xff, 0xe0]), 'jpg'],
  ['PNG', bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'png'],
  ['WebP', bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 '), 'webp'],
  ['GIF87a', bytes('GIF87a'), 'gif'],
  ['GIF89a', bytes('GIF89a'), 'gif'],
  ['JPEG XL codestream', bytes([0xff, 0x0a]), 'jxl'],
  [
    'JPEG XL container',
    bytes([0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]),
    'jxl',
  ],
  ['AVIF', ftyp('avif', 'mif1', 'miaf'), 'avif'],
  ['AVIF sequence', ftyp('avis', 'msf1'), 'avif'],
  ['AVIF with mif1 major brand', ftyp('mif1', 'avif', 'miaf'), 'avif'],
  ['HEIC (iPhone)', ftyp('heic', 'mif1', 'heic'), 'heic'],
  ['HEIF generic', ftyp('mif1', 'heic'), 'heic'],
  ['HEIF with only mif1', ftyp('mif1'), 'heic'],
  ['CR3', ftyp('crx ', 'crx ', 'isom'), 'raw'],
  ['BMP', bytes('BM', [0x36, 0, 0, 0]), 'bmp'],
  ['ICO', bytes([0, 0, 1, 0, 1, 0]), 'ico'],
  ['TIFF little-endian', bytes([0x49, 0x49, 0x2a, 0]), 'tiff'],
  ['TIFF big-endian', bytes([0x4d, 0x4d, 0, 0x2a]), 'tiff'],
  ['PSD', bytes('8BPS', [0, 1]), 'psd'],
  ['PDF', bytes('%PDF-1.7\n'), 'pdf'],
  ['CR2', bytes([0x49, 0x49, 0x2a, 0, 0x10, 0, 0, 0], 'CR'), 'raw'],
  ['ORF', bytes('IIRO', [8, 0]), 'raw'],
  ['RAF', bytes('FUJIFILMCCD-RAW 0201'), 'raw'],
  ['RW2', bytes([0x49, 0x49, 0x55, 0]), 'raw'],
  ['NEF (TIFF header + extension)', bytes([0x4d, 0x4d, 0, 0x2a]), 'raw', 'DSC_0001.NEF'],
  ['DNG (TIFF header + extension)', bytes([0x49, 0x49, 0x2a, 0]), 'raw', 'photo.dng'],
  ['ARW (TIFF header + extension)', bytes([0x49, 0x49, 0x2a, 0]), 'raw', 'a.arw'],
  ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'svg'],
  [
    'SVG with prolog, BOM and comments',
    bytes(
      [0xef, 0xbb, 0xbf],
      '<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n  <svg>',
    ),
    'svg',
  ],
  ['TGA (extension only)', bytes([0, 0, 2, 0, 0, 0, 0, 0]), 'tga', 'texture.tga'],
];

describe('detect()', () => {
  it.each(samples)('%s', (_label, data, expected, name) => {
    expect(detect(data, name)).toBe(expected);
  });

  it('uses the real format, not the extension', () => {
    const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(detect(png, 'actually-a-png.jpg')).toBe('png');
    const heic = ftyp('heic', 'mif1');
    expect(detect(heic, 'IMG_0001.JPG')).toBe('heic');
  });

  it('keeps a TIFF header as TIFF without a raw extension', () => {
    expect(detect(bytes([0x49, 0x49, 0x2a, 0]), 'scan.tif')).toBe('tiff');
    // Extensions of raw formats that have their own signature don't override TIFF.
    expect(detect(bytes([0x49, 0x49, 0x2a, 0]), 'photo.raf')).toBe('tiff');
  });

  it.each([
    ['empty', new Uint8Array(0), undefined],
    ['too short', Uint8Array.of(0xff), undefined],
    ['ZIP / DOCX', bytes('PK', [3, 4]), 'report.docx'],
    ['plain text', bytes('hello world'), 'notes.txt'],
    ['HTML is not SVG', bytes('<!DOCTYPE html><html><svg></svg></html>'), 'page.html'],
    ['unknown ftyp brand (MP4)', ftyp('isom', 'mp41'), 'clip.mp4'],
    ['TGA extension on a tiny file', Uint8Array.of(0, 0, 2), 'x.tga'],
  ])('rejects %s', (_label, data, name) => {
    expect(detect(data, name)).toBeNull();
  });

  it('only needs the first DETECT_BYTES bytes', () => {
    expect(DETECT_BYTES).toBeGreaterThanOrEqual(64);
  });
});
