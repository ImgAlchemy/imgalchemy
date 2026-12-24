import { type Bytes, ascii, viewOf } from './bytes.ts';

/** The parts that image files are made of, one after the other. */

export function* jpegSegments(file: Bytes): Generator<{ marker: number; body: Bytes }> {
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
    yield { marker, body: file.subarray(at + 4, at + 2 + length) };
    at += 2 + length;
  }
}

export interface Chunk {
  type: string;
  body: Bytes;
}

export function* pngChunks(file: Bytes): Generator<Chunk> {
  const view = viewOf(file);
  let at = 8;
  while (at + 12 <= file.length) {
    const length = view.getUint32(at);
    yield { type: ascii(file, at + 4, 4), body: file.subarray(at + 8, at + 8 + length) };
    at += 12 + length;
  }
}

export function* riffChunks(file: Bytes): Generator<Chunk> {
  const view = viewOf(file);
  let at = 12;
  while (at + 8 <= file.length) {
    const length = view.getUint32(at + 4, true);
    yield { type: ascii(file, at, 4), body: file.subarray(at + 8, at + 8 + length) };
    at += 8 + length + (length % 2);
  }
}

/** The "image resources" between a PSD's header and its layers. */
export function* psdResources(file: Bytes): Generator<{ id: number; body: Bytes }> {
  const view = viewOf(file);
  let at = 26 + 4 + view.getUint32(26);
  const end = Math.min(file.length, at + 4 + view.getUint32(at));
  at += 4;
  while (at + 12 <= end) {
    const nameLength = view.getUint8(at + 6) + 1;
    const start = at + 6 + nameLength + (nameLength % 2);
    const length = view.getUint32(start);
    yield { id: view.getUint16(at + 4), body: file.subarray(start + 4, start + 4 + length) };
    at = start + 4 + length + (length % 2);
  }
}
