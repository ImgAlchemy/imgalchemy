import { type Bytes, ascii, concat, fromAscii, u16, u32, viewOf } from './bytes.ts';
import type { MetadataBlocks } from './types.ts';

/**
 * The box structure of HEIC, AVIF and JPEG XL files (ISO/IEC 14496-12): just enough to read the
 * EXIF and XMP items of an image, and to add them to the AVIF files our encoder writes.
 */
interface Box {
  type: string;
  /** Position in the parsed range, header included. */
  start: number;
  bytes: Bytes;
  body: Bytes;
}

export function readBoxes(b: Bytes, from = 0): Box[] {
  const view = viewOf(b);
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= b.length) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1 && at + 16 <= b.length) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = b.length - at;
    }
    if (size < header || at + size > b.length) break;
    boxes.push({
      type: ascii(b, at + 4, 4),
      start: at,
      bytes: b.subarray(at, at + size),
      body: b.subarray(at + header, at + size),
    });
    at += size;
  }
  return boxes;
}

const box = (type: string, ...parts: Uint8Array[]): Bytes => {
  const body = concat(...parts);
  return concat(u32(body.length + 8), fromAscii(type), body);
};

interface ItemInfo {
  id: number;
  type: string;
  /** Media type of a `mime` item. */
  contentType: string;
}

interface ItemLocation {
  id: number;
  /** 0: position in the file. 1: position in the `idat` box. */
  construction: number;
  dataReference: number;
  extents: Array<{ offset: number; length: number }>;
}

/** Null-terminated text starting at `at`. */
function cstring(b: Bytes, at: number): { text: string; next: number } {
  const end = b.indexOf(0, at);
  const stop = end === -1 ? b.length : end;
  return { text: ascii(b, at, Math.min(stop - at, 256)), next: stop + 1 };
}

function readItemInfos(iinf: Bytes): ItemInfo[] {
  const wide = iinf[0] !== 0;
  return readBoxes(iinf, wide ? 8 : 6).flatMap((infe) => {
    const version = infe.body[0] ?? 0;
    if (infe.type !== 'infe' || version < 2) return [];
    const view = viewOf(infe.body);
    const idSize = version === 2 ? 2 : 4;
    const id = idSize === 2 ? view.getUint16(4) : view.getUint32(4);
    const typeAt = 4 + idSize + 2;
    const name = cstring(infe.body, typeAt + 4);
    const type = ascii(infe.body, typeAt, 4);
    return [{ id, type, contentType: type === 'mime' ? cstring(infe.body, name.next).text : '' }];
  });
}

function readItemLocations(iloc: Bytes): ItemLocation[] {
  const view = viewOf(iloc);
  const version = iloc[0] ?? 0;
  if (version > 2) throw new Error(`iloc version ${version}`);
  const sizes = view.getUint16(4);
  const offsetSize = sizes >> 12;
  const lengthSize = (sizes >> 8) & 15;
  const baseSize = (sizes >> 4) & 15;
  const indexSize = version === 0 ? 0 : sizes & 15;
  let at = 6;
  const read = (size: number): number => {
    const value =
      size === 0
        ? 0
        : size === 2
          ? view.getUint16(at)
          : size === 4
            ? view.getUint32(at)
            : Number(view.getBigUint64(at));
    at += size;
    return value;
  };
  const count = read(version === 2 ? 4 : 2);
  const items: ItemLocation[] = [];
  for (let i = 0; i < count; i++) {
    const id = read(version === 2 ? 4 : 2);
    const construction = version === 0 ? 0 : read(2) & 15;
    const dataReference = read(2);
    const base = read(baseSize);
    const extents = Array.from({ length: read(2) }, () => {
      read(indexSize);
      const offset = base + read(offsetSize);
      return { offset, length: read(lengthSize) };
    });
    items.push({ id, construction, dataReference, extents });
  }
  return items;
}

/** The EXIF item starts with the position of its TIFF header. */
function tiffOfExifItem(item: Bytes): Bytes {
  return item.subarray(4 + viewOf(item).getUint32(0));
}

/** EXIF and XMP of a HEIC or AVIF file. */
export function readHeifMetadata(file: Bytes): MetadataBlocks {
  const none: MetadataBlocks = { exif: null, xmp: null };
  const meta = readBoxes(file).find((b) => b.type === 'meta');
  if (!meta) return none;
  const children = readBoxes(meta.body, 4);
  const body = (type: string) => children.find((b) => b.type === type)?.body;
  const iinf = body('iinf');
  const iloc = body('iloc');
  if (!iinf || !iloc) return none;
  const locations = readItemLocations(iloc);
  const idat = body('idat');
  const dataOf = (info: ItemInfo | undefined): Bytes | null => {
    const location = locations.find((l) => l.id === info?.id);
    if (!location || location.dataReference !== 0 || location.construction > 1) return null;
    const source = location.construction === 0 ? file : idat;
    if (!source) return null;
    return concat(...location.extents.map((e) => source.subarray(e.offset, e.offset + e.length)));
  };
  const infos = readItemInfos(iinf);
  const exif = dataOf(infos.find((i) => i.type === 'Exif'));
  return {
    exif: exif && exif.length > 4 ? tiffOfExifItem(exif) : null,
    xmp: dataOf(infos.find((i) => i.contentType === 'application/rdf+xml')),
  };
}

/** EXIF and XMP of a JPEG XL container (a bare codestream has none). */
export function readJxlMetadata(file: Bytes): MetadataBlocks {
  if (file[0] !== 0) return { exif: null, xmp: null };
  const boxes = readBoxes(file);
  const exif = boxes.find((b) => b.type === 'Exif')?.body;
  return {
    exif: exif && exif.length > 4 ? tiffOfExifItem(exif) : null,
    xmp: boxes.find((b) => b.type === 'xml ')?.body ?? null,
  };
}

/**
 * Adds EXIF and XMP items to an AVIF file: they are declared in the `meta` box, linked to the
 * image, and their data goes in a new `mdat` box at the end. The image data isn't touched, but
 * the positions pointing to it move with the size of `meta`.
 */
export function writeAvifMetadata(file: Bytes, blocks: MetadataBlocks): Bytes {
  const top = readBoxes(file);
  const meta = top.find((b) => b.type === 'meta');
  if (!meta) throw new Error('AVIF without a meta box');
  const children = readBoxes(meta.body, 4);
  const need = (type: string): Bytes => {
    const found = children.find((b) => b.type === type);
    if (!found) throw new Error(`AVIF without ${type}`);
    return found.body;
  };
  const iinf = need('iinf');
  const pitm = need('pitm');
  const primary = pitm[0] === 0 ? viewOf(pitm).getUint16(4) : viewOf(pitm).getUint32(4);
  const locations = readItemLocations(need('iloc'));
  const iref = children.find((b) => b.type === 'iref')?.body;
  if (iinf[0] !== 0 || (iref && iref[0] !== 0)) throw new Error('Unexpected AVIF structure');

  let nextId = Math.max(primary, ...locations.map((l) => l.id)) + 1;
  const added = [
    ...(blocks.exif ? [{ id: nextId++, info: ['Exif\0'], data: concat(u32(0), blocks.exif) }] : []),
    ...(blocks.xmp
      ? [{ id: nextId++, info: ['mime\0', 'application/rdf+xml\0'], data: blocks.xmp }]
      : []),
  ];
  if (nextId > 0xffff) throw new Error('Too many AVIF items');

  const newIinf = box(
    'iinf',
    u32(0),
    u16(viewOf(iinf).getUint16(4) + added.length),
    iinf.subarray(6),
    ...added.map((item) =>
      box('infe', u32(0x02000000), u16(item.id), u16(0), fromAscii(item.info.join(''))),
    ),
  );
  const newIref = box(
    'iref',
    iref ?? u32(0),
    ...added.map((item) => box('cdsc', u16(item.id), u16(1), u16(primary))),
  );
  const metaEnd = meta.start + meta.bytes.length;
  const buildMeta = (shift: number): Bytes => {
    let dataAt = file.length + shift + 8;
    const all = [
      ...locations.map((l) => ({
        ...l,
        extents: l.extents.map((e) => ({
          ...e,
          offset: l.construction === 0 && e.offset >= metaEnd ? e.offset + shift : e.offset,
        })),
      })),
      ...added.map((item) => {
        const extents = [{ offset: dataAt, length: item.data.length }];
        dataAt += item.data.length;
        return { id: item.id, construction: 0, dataReference: 0, extents };
      }),
    ];
    const newIloc = box(
      'iloc',
      u32(0x01000000), // version 1: the one with a construction method
      u16(0x4400), // 4-byte offsets and lengths, no base, no index
      u16(all.length),
      ...all.flatMap((l) => [
        u16(l.id),
        u16(l.construction),
        u16(l.dataReference),
        u16(l.extents.length),
        ...l.extents.flatMap((e) => [u32(e.offset), u32(e.length)]),
      ]),
    );
    const replaced: Record<string, Bytes> = { iinf: newIinf, iloc: newIloc, iref: newIref };
    return box(
      'meta',
      meta.body.subarray(0, 4),
      ...children.map((c) => replaced[c.type] ?? c.bytes),
      ...(iref ? [] : [newIref]),
    );
  };
  // The size doesn't depend on the positions: measure, then write.
  const shift = buildMeta(0).length - meta.bytes.length;
  return concat(
    file.subarray(0, meta.start),
    buildMeta(shift),
    file.subarray(metaEnd),
    box('mdat', ...added.map((item) => item.data)),
  );
}
