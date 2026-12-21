import { expect } from 'vitest';

import { cr2 } from '../../../fixtures/raw-files.ts';
import { type ConvertResult, type FormatId, convert, decode, encode } from '../dist/index.js';

/** These tests run in browsers and in Node. */
export const IN_NODE = typeof window === 'undefined';

export async function fixture(name: string): Promise<File> {
  const url = new URL(`../../../fixtures/${name}`, import.meta.url);
  if (IN_NODE) return new File([process.getBuiltinModule('node:fs').readFileSync(url)], name);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No fixture ${name}.`);
  return new File([await response.arrayBuffer()], name);
}

/** The picture of every fixture: red grows from left to right, green from top to bottom. */
export function gradient(width = 64, height = 48, alpha = 255): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set(
        [(255 * x) / (width - 1), (255 * y) / (height - 1), 128, alpha],
        (y * width + x) * 4,
      );
    }
  }
  return IN_NODE ? ({ data, width, height } as ImageData) : new ImageData(data, width, height);
}

/** A Display P3 profile, as phones put in their photos (ICC.1: three primaries, one curve). */
export function displayP3(): Uint8Array<ArrayBuffer> {
  const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
  const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const fixed = (v: number) => u32(Math.round(v * 65536));
  const xyz = (...v: number[]) => [...ascii('XYZ '), ...u32(0), ...v.flatMap(fixed)];
  const text = (type: string, content: string) => [
    ...ascii(type),
    ...u32(0),
    ...(type === 'mluc'
      ? [...u32(1), ...u32(12), ...ascii('enUS'), ...u32(content.length * 2), ...u32(28)]
      : []),
    ...[...content].flatMap((c) => [0, c.charCodeAt(0)]),
  ];
  const curve = [
    ...ascii('para'),
    ...u32(0),
    ...[0, 3, 0, 0],
    ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].flatMap(fixed),
  ];
  const tags: [string, number[]][] = [
    ['desc', text('mluc', 'P3 test')],
    ['cprt', text('mluc', 'None')],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.51512, 0.2412, -0.00105)],
    ['gXYZ', xyz(0.29198, 0.69225, 0.04189)],
    ['bXYZ', xyz(0.1571, 0.06657, 0.78407)],
    ['rTRC', curve],
    ['gTRC', curve],
    ['bTRC', curve],
  ];
  const table: number[] = [];
  const data: number[] = [];
  const start = 128 + 4 + tags.length * 12;
  for (const [name, content] of tags) {
    table.push(...ascii(name), ...u32(start + data.length), ...u32(content.length));
    data.push(...content, ...new Array<number>((4 - (content.length % 4)) % 4).fill(0));
  }
  const size = start + data.length;
  return new Uint8Array([
    ...u32(size),
    ...u32(0),
    ...u32(0x04000000),
    ...ascii('mntrRGB XYZ '),
    ...[7, 224, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0],
    ...ascii('acsp'),
    ...new Array<number>(28).fill(0),
    ...fixed(0.9642),
    ...fixed(1),
    ...fixed(0.8249),
    ...new Array<number>(48).fill(0),
    ...u32(tags.length),
    ...table,
    ...data,
  ]);
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48">
  <linearGradient id="r"><stop stop-color="#f00" stop-opacity="0"/><stop offset="1" stop-color="#f00"/></linearGradient>
  <linearGradient id="g" x2="0" y2="1"><stop stop-color="#0f0" stop-opacity="0"/><stop offset="1" stop-color="#0f0"/></linearGradient>
  <rect width="64" height="48" fill="#000"/>
  <rect width="64" height="48" fill="url(#r)"/>
  <rect width="64" height="48" fill="url(#g)" style="mix-blend-mode:screen"/>
</svg>`;

/** One file of every format that can be read. */
export const INPUTS: Partial<Record<FormatId, () => Promise<Blob>>> = {
  jpg: () => fixture('sunset.jpg'),
  png: () => encode(gradient(), 'png'),
  webp: () => encode(gradient(), 'webp', { quality: 90 }),
  avif: () => encode(gradient(), 'avif', { quality: 80 }),
  gif: () => encode(gradient(), 'gif'),
  jxl: () => fixture('sunset.jxl'),
  heic: () => fixture('sunset.heic'),
  ...(IN_NODE ? {} : { svg: async () => new Blob([SVG]) }),
  bmp: () => fixture('sunset.bmp'),
  ico: () => fixture('sunset.ico'),
  tiff: () => fixture('sunset.tif'),
  psd: () => fixture('sunset.psd'),
  raw: async () => {
    const jpeg = new Uint8Array(await (await fixture('sunset.jpg')).arrayBuffer());
    return new File([cr2(jpeg, new Uint8Array(0))], 'photo.cr2');
  },
  pdf: () => fixture('sunset.pdf'),
};

/** The color at a place given in fractions of the sides. */
export function colorAt(image: ImageData, x: number, y: number): number[] {
  const at = (Math.floor(y * image.height) * image.width + Math.floor(x * image.width)) * 4;
  return [...image.data.slice(at, at + 4)];
}

/** Whether it is the picture of the fixtures, the right way up. */
export function expectGradient(image: ImageData): void {
  const [left = 0] = colorAt(image, 0.25, 0.5);
  const [right = 0] = colorAt(image, 0.75, 0.5);
  const [, top = 0] = colorAt(image, 0.5, 0.35);
  const [, bottom = 0] = colorAt(image, 0.5, 0.65);
  expect(right - left, 'red grows to the right').toBeGreaterThan(60);
  expect(bottom - top, 'green grows downwards').toBeGreaterThan(30);
}

/** Reads a result back, whatever its format. */
export async function readBack(result: ConvertResult): Promise<ImageData> {
  const { pixels, format } = await decode(result.blob);
  expect(format).toBe(result.format);
  return pixels;
}

export { convert, decode, encode };
