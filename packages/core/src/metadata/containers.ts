import type { FormatId } from '@imgalchemy/formats';

import { findPreview, readCr3Exif } from '../codecs/raw.ts';
import { type Bytes, ascii, concat, fromAscii, u16, u32, viewOf } from './bytes.ts';
import { parseExif, writeExif, xmpOfTiff } from './exif.ts';
import { readHeifMetadata, readJxlMetadata, writeAvifMetadata } from './isobmff.ts';
import type { MetadataBlocks } from './types.ts';

/** Where each image format stores its EXIF and XMP blocks. */

const JPEG_EXIF = 'Exif\0\0';
const JPEG_XMP = 'http://ns.adobe.com/xap/1.0/\0';
const PNG_XMP = 'XML:com.adobe.xmp\0';
const PNG_SIGNATURE_LENGTH = 8;
/** Longest content of a JPEG segment (its length field counts itself). */
const MAX_SEGMENT = 0xffff - 2;

const startsWith = (b: Bytes, text: string) => ascii(b, 0, text.length) === text;

function readJpeg(file: Bytes): MetadataBlocks {
  const found: MetadataBlocks = { exif: null, xmp: null };
  const view = viewOf(file);
  let at = 2;
  while (at + 4 <= file.length && file[at] === 0xff) {
    const marker = file[at + 1] ?? 0;
    if (marker === 0xff) {
      at++; // Padding.
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // Pixels start: no metadata after.
    const length = view.getUint16(at + 2);
    const body = file.subarray(at + 4, at + 2 + length);
    if (marker === 0xe1 && !found.exif && startsWith(body, JPEG_EXIF)) {
      found.exif = body.subarray(JPEG_EXIF.length);
    } else if (marker === 0xe1 && !found.xmp && startsWith(body, JPEG_XMP)) {
      found.xmp = body.subarray(JPEG_XMP.length);
    }
    at += 2 + length;
  }
  return found;
}

function writeJpeg(file: Bytes, { exif, xmp }: MetadataBlocks): Bytes {
  const segment = (prefix: string, data: Bytes) => {
    const body = concat(fromAscii(prefix), data);
    if (body.length > MAX_SEGMENT) throw new Error('Metadata too long for a JPEG segment');
    return concat(Uint8Array.of(0xff, 0xe1), u16(body.length + 2), body);
  };
  // After the JFIF header, which has to stay first.
  const at = file[2] === 0xff && file[3] === 0xe0 ? 4 + viewOf(file).getUint16(4) : 2;
  return concat(
    file.subarray(0, at),
    ...(exif ? [segment(JPEG_EXIF, exif)] : []),
    ...(xmp ? [segment(JPEG_XMP, xmp)] : []),
    file.subarray(at),
  );
}

function readPng(file: Bytes): MetadataBlocks {
  const found: MetadataBlocks = { exif: null, xmp: null };
  const view = viewOf(file);
  let at = PNG_SIGNATURE_LENGTH;
  while (at + 12 <= file.length) {
    const length = view.getUint32(at);
    const type = ascii(file, at + 4, 4);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'eXIf') {
      found.exif = body;
    } else if (type === 'iTXt' && startsWith(body, PNG_XMP) && body[PNG_XMP.length] === 0) {
      // Not compressed: method, then language and translated keyword (both null-terminated).
      const language = body.indexOf(0, PNG_XMP.length + 2);
      const keyword = body.indexOf(0, language + 1);
      if (language !== -1 && keyword !== -1) found.xmp = body.subarray(keyword + 1);
    }
    at += 12 + length;
  }
  return found;
}

function crc32(...parts: Uint8Array[]): number {
  let crc = ~0;
  for (const part of parts) {
    for (const byte of part) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return ~crc >>> 0;
}

function writePng(file: Bytes, { exif, xmp }: MetadataBlocks): Bytes {
  const chunk = (name: string, data: Bytes) => {
    const type = fromAscii(name);
    return concat(u32(data.length), type, data, u32(crc32(type, data)));
  };
  // Right after IHDR, always the first chunk.
  const at = PNG_SIGNATURE_LENGTH + 12 + viewOf(file).getUint32(PNG_SIGNATURE_LENGTH);
  return concat(
    file.subarray(0, at),
    ...(exif ? [chunk('eXIf', exif)] : []),
    ...(xmp ? [chunk('iTXt', concat(fromAscii(`${PNG_XMP}\0\0\0\0`), xmp))] : []),
    file.subarray(at),
  );
}

interface RiffChunk {
  type: string;
  body: Bytes;
}

function readRiff(file: Bytes): RiffChunk[] {
  const view = viewOf(file);
  const chunks: RiffChunk[] = [];
  let at = 12;
  while (at + 8 <= file.length) {
    const length = view.getUint32(at + 4, true);
    chunks.push({ type: ascii(file, at, 4), body: file.subarray(at + 8, at + 8 + length) });
    at += 8 + length + (length % 2);
  }
  return chunks;
}

function readWebp(file: Bytes): MetadataBlocks {
  const chunks = readRiff(file);
  const body = (type: string) => chunks.find((c) => c.type === type)?.body ?? null;
  const exif = body('EXIF');
  return {
    // Some software keeps the JPEG prefix.
    exif: exif && startsWith(exif, JPEG_EXIF) ? exif.subarray(JPEG_EXIF.length) : exif,
    xmp: body('XMP '),
  };
}

const VP8X = { alpha: 0x10, exif: 0x08, xmp: 0x04 };

function writeWebp(
  file: Bytes,
  { exif, xmp }: MetadataBlocks,
  size: { width: number; height: number },
): Bytes {
  const chunks = readRiff(file);
  let header = chunks.find((c) => c.type === 'VP8X')?.body.slice();
  if (!header) {
    // A simple file (VP8 or VP8L alone) gets the extended header metadata needs.
    header = new Uint8Array(10);
    const view = viewOf(header);
    view.setUint16(4, (size.width - 1) & 0xffff, true);
    header[6] = (size.width - 1) >> 16;
    view.setUint16(7, (size.height - 1) & 0xffff, true);
    header[9] = (size.height - 1) >> 16;
    const lossless = chunks.find((c) => c.type === 'VP8L')?.body;
    // VP8L: signature byte, 14 + 14 bits of size, then the "alpha is used" bit.
    if (lossless && (lossless[4] ?? 0) & 0x10) header[0] = VP8X.alpha;
  }
  header[0] = (header[0] ?? 0) | (exif ? VP8X.exif : 0) | (xmp ? VP8X.xmp : 0);
  const all: RiffChunk[] = [
    { type: 'VP8X', body: header },
    ...chunks.filter((c) => !['VP8X', 'EXIF', 'XMP '].includes(c.type)),
    ...(exif ? [{ type: 'EXIF', body: exif }] : []),
    ...(xmp ? [{ type: 'XMP ', body: xmp }] : []),
  ];
  const body = concat(
    fromAscii('WEBP'),
    ...all.flatMap((c) => [
      fromAscii(c.type),
      u32(c.body.length, true),
      c.body,
      new Uint8Array(c.body.length % 2),
    ]),
  );
  return concat(fromAscii('RIFF'), u32(body.length, true), body);
}

/** EXIF and XMP are two of the "image resources" between a PSD's header and its layers. */
function readPsd(file: Bytes): MetadataBlocks {
  const found: MetadataBlocks = { exif: null, xmp: null };
  const view = viewOf(file);
  let at = 26 + 4 + view.getUint32(26);
  const end = Math.min(file.length, at + 4 + view.getUint32(at));
  at += 4;
  while (at + 12 <= end) {
    const id = view.getUint16(at + 4);
    const nameLength = view.getUint8(at + 6) + 1;
    const start = at + 6 + nameLength + (nameLength % 2);
    const length = view.getUint32(start);
    const body = file.subarray(start + 4, start + 4 + length);
    if (id === 1058) found.exif = body;
    if (id === 1060) found.xmp = body;
    at = start + 4 + length + (length % 2);
  }
  return found;
}

/** Most RAW files are TIFF files; Fujifilm keeps the details in the embedded JPEG only. */
function readRaw(file: Bytes): MetadataBlocks {
  const cr3 = readCr3Exif(file);
  if (cr3) return { exif: writeExif(cr3), xmp: null };
  const tiff = parseExif(file);
  if (tiff) return { exif: file, xmp: xmpOfTiff(tiff) };
  const preview = findPreview(file);
  return preview ? readJpeg(preview.jpeg) : { exif: null, xmp: null };
}

export function readBlocks(file: Bytes, format: FormatId): MetadataBlocks {
  switch (format) {
    case 'jpg':
      return readJpeg(file);
    case 'png':
      return readPng(file);
    case 'webp':
      return readWebp(file);
    case 'heic':
    case 'avif':
      return readHeifMetadata(file);
    case 'jxl':
      return readJxlMetadata(file);
    case 'psd':
      return readPsd(file);
    case 'raw':
      return readRaw(file);
    case 'tiff': {
      const exif = parseExif(file);
      return { exif: exif ? file : null, xmp: exif ? xmpOfTiff(exif) : null };
    }
    default:
      return { exif: null, xmp: null };
  }
}

export function writeBlocks(
  file: Bytes,
  format: FormatId,
  blocks: MetadataBlocks,
  size: { width: number; height: number },
): Bytes {
  switch (format) {
    case 'jpg':
      return writeJpeg(file, blocks);
    case 'png':
      return writePng(file, blocks);
    case 'webp':
      return writeWebp(file, blocks, size);
    case 'avif':
      return writeAvifMetadata(file, blocks);
    default:
      throw new Error(`No metadata in ${format} files`);
  }
}
