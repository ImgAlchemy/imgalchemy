import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { type Bytes, concat, fromAscii, u16, u32 } from './bytes.ts';
import { readBlocks, writeBlocks } from './containers.ts';
import { parseExif } from './exif.ts';
import { addMetadata, selectMetadata } from './index.ts';
import { readBoxes } from './isobmff.ts';
import type { MetadataChoice } from './types.ts';

const fixture = async (name: string): Promise<Bytes> =>
  new Uint8Array(await readFile(new URL(`../../../../fixtures/${name}`, import.meta.url)));
const text = (b: Uint8Array | null | undefined) => Buffer.from(b ?? []).toString('latin1');
const buffer = (b: Bytes) => b.slice().buffer;

const SIZE = { width: 64, height: 48 };
const DATE: MetadataChoice = { keep: 'date', location: false };
const ALL: MetadataChoice = { keep: 'all', location: false };
const LOCATION: MetadataChoice = { keep: 'all', location: true };

/** Values of the photo fixtures (see fixtures/README.md). */
const TAKEN = '2024:07:14 18:30:05';
const CAMERA = 'TestPhone 7';
const CITY = 'Lisbon';

describe.each(['photo-gps.jpg', 'photo-gps.heic'])('reading %s', (name) => {
  const from = name.endsWith('heic') ? 'heic' : 'jpg';

  it('keeps the date only', async () => {
    const result = selectMetadata(buffer(await fixture(name)), from, DATE, SIZE);
    expect(result?.kept).toEqual(['date']);
    const exif = text(result?.blocks.exif);
    expect(exif).toContain(TAKEN);
    expect(exif).not.toContain(CAMERA);
    expect(parseExif(result?.blocks.exif as Bytes)?.gps).toEqual([]);
  });

  it('keeps everything but the location, which needs its own choice', async () => {
    const source = buffer(await fixture(name));
    const all = selectMetadata(source, from, ALL, SIZE);
    expect(all?.kept).toEqual(expect.arrayContaining(['date', 'camera']));
    expect(all?.kept).not.toContain('location');
    expect(text(all?.blocks.exif)).toContain(CAMERA);
    expect(parseExif(all?.blocks.exif as Bytes)?.gps).toEqual([]);
    expect(text(all?.blocks.xmp)).not.toContain(CITY);
    expect(text(all?.blocks.xmp)).not.toContain('GPS');

    const located = selectMetadata(source, from, LOCATION, SIZE);
    expect(located?.kept).toContain('location');
    const gps = parseExif(located?.blocks.exif as Bytes)?.gps ?? [];
    expect(gps.map((e) => e.tag)).toEqual(expect.arrayContaining([1, 2, 3, 4]));
  });
});

describe('what never gets through', () => {
  it('drops maker notes and unknown tags, and resets the orientation of rotated pixels', async () => {
    const source = await fixture('photo-gps.jpg');
    expect(text(source)).toContain('SECRET-MAKER-NOTE');
    const result = selectMetadata(buffer(source), 'jpg', LOCATION, SIZE);
    expect(text(result?.blocks.exif)).not.toContain('SECRET-MAKER-NOTE');
    const orientation = parseExif(result?.blocks.exif as Bytes)?.ifd0.find((e) => e.tag === 0x112);
    expect([...(orientation?.data ?? [])].reduce((a, b) => a + b)).toBe(1);
  });

  it('rebuilds the XMP from known properties, places only when asked', async () => {
    const source = buffer(await fixture('photo-gps.jpg'));
    const all = text(selectMetadata(source, 'jpg', ALL, SIZE)?.blocks.xmp);
    expect(all).toContain('<xmp:Rating>4</xmp:Rating>');
    expect(all).toContain('<rdf:li xml:lang="x-default">Sunset &amp; sea</rdf:li>');
    expect(all).not.toContain('SECRET-XMP');
    const located = text(selectMetadata(source, 'jpg', LOCATION, SIZE)?.blocks.xmp);
    expect(located).toContain(`<photoshop:City>${CITY}</photoshop:City>`);
  });

  it('finds nothing in files without metadata, and survives damaged ones', async () => {
    expect(selectMetadata(buffer(await fixture('animated.gif')), 'gif', ALL, SIZE)).toBeNull();
    const photo = await fixture('photo-gps.jpg');
    for (const from of ['jpg', 'png', 'webp', 'heic', 'avif', 'jxl', 'tiff'] as const) {
      expect(() => selectMetadata(new ArrayBuffer(0), from, LOCATION, SIZE)).not.toThrow();
      expect(() => selectMetadata(buffer(photo), from, LOCATION, SIZE)).not.toThrow();
    }
    for (let end = 0; end < Math.min(photo.length, 1500); end += 7) {
      expect(() => selectMetadata(buffer(photo.subarray(0, end)), 'jpg', ALL, SIZE)).not.toThrow();
    }
  });

  it('reads an IFD that points to itself without looping', () => {
    const entry = concat(u16(0x8769, true), u16(4, true), u32(1, true), u32(8, true));
    const loop = concat(fromAscii('II'), u16(42, true), u32(8, true), u16(1, true), entry, u32(8));
    expect(parseExif(loop)?.exif).toHaveLength(1);
  });
});

describe('writing', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const chunk = (type: string, body: Bytes) =>
    concat(fromAscii(type), u32(body.length, true), body, new Uint8Array(body.length % 2));
  const webp = (type: string, body: Bytes) => {
    const content = concat(fromAscii('WEBP'), chunk(type, body));
    return concat(fromAscii('RIFF'), u32(content.length, true), content);
  };

  it.each([
    ['jpg', async () => fixture('photo-gps.jpg')],
    ['png', async () => new Uint8Array(png)],
    ['webp', async () => webp('VP8 ', new Uint8Array(11))],
  ] as const)('puts both blocks in a %s file and reads them back', async (to, make) => {
    const metadata = selectMetadata(buffer(await fixture('photo-gps.jpg')), 'jpg', LOCATION, SIZE);
    if (!metadata) throw new Error('no metadata');
    const output = addMetadata(buffer(await make()), to, metadata, SIZE);
    if (!output) throw new Error('not written');
    const back = readBlocks(new Uint8Array(output), to);
    expect(text(back.exif)).toBe(text(metadata.blocks.exif));
    expect(text(back.xmp)).toBe(text(metadata.blocks.xmp));
  });

  it('gives a simple WebP the extended header, with its size and transparency', () => {
    const blocks = { exif: fromAscii('II*\0'), xmp: null };
    // VP8L header: signature, then the alpha bit in the fifth byte.
    const lossless = webp('VP8L', Uint8Array.of(0x2f, 0, 0, 0, 0x10, 0));
    const out = writeBlocks(lossless, 'webp', blocks, { width: 70_000, height: 300 });
    expect(text(out.subarray(12, 16))).toBe('VP8X');
    expect(out[20]).toBe(0x18); // alpha + EXIF
    expect([...out.subarray(24, 30)]).toEqual([0x6f, 0x11, 0x01, 0x2b, 0x01, 0x00]);
    expect(out.length % 2).toBe(0);
  });

  it('adds items to an AVIF file without moving its image data out of reach', () => {
    const box = (type: string, ...parts: Bytes[]) => {
      const body = concat(...parts);
      return concat(u32(body.length + 8), fromAscii(type), body);
    };
    const meta = (at: number) =>
      box(
        'meta',
        u32(0),
        box('pitm', u32(0), u16(1)),
        box('iloc', u32(0), u16(0x4400), u16(1), u16(1), u16(0), u16(1), u32(at), u32(5)),
        box(
          'iinf',
          u32(0),
          u16(1),
          box('infe', u32(0x02000000), u32(0x10000), fromAscii('av01\0')),
        ),
      );
    const ftyp = box('ftyp', fromAscii('avif'), u32(0));
    const file = concat(
      ftyp,
      meta(ftyp.length + meta(0).length + 8),
      box('mdat', fromAscii('IMAGE')),
    );
    const blocks = { exif: fromAscii('MM\0*exif-data'), xmp: fromAscii('<x:xmpmeta/>') };
    const out = writeBlocks(file, 'avif', blocks, SIZE);
    expect(readBoxes(out).map((b) => b.type)).toEqual(['ftyp', 'meta', 'mdat', 'mdat']);
    const back = readBlocks(out, 'avif');
    expect(text(back.exif)).toBe(text(blocks.exif));
    expect(text(back.xmp)).toBe(text(blocks.xmp));
    // The image item still points to its bytes.
    const children = readBoxes(readBoxes(out)[1]?.body as Bytes, 4);
    const iloc = children.find((b) => b.type === 'iloc')?.body as Bytes;
    const offset = new DataView(iloc.buffer, iloc.byteOffset).getUint32(16);
    expect(text(out.subarray(offset, offset + 5))).toBe('IMAGE');
  });

  it('leaves the file alone when the format has no place for metadata', async () => {
    const metadata = selectMetadata(buffer(await fixture('photo-gps.jpg')), 'jpg', ALL, SIZE);
    if (!metadata) throw new Error('no metadata');
    expect(addMetadata(new ArrayBuffer(64), 'bmp', metadata, SIZE)).toBeNull();
    expect(addMetadata(new ArrayBuffer(64), 'avif', metadata, SIZE)).toBeNull();
  });
});
