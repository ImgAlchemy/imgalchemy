import { describe, expect, it } from 'vitest';

import { defaultOptions } from './lookup.ts';
import { FORMATS } from './registry.ts';
import { keepsAnimation, route } from './route.ts';
import { type ConvertOptions, type Engine, FORMAT_IDS, type FormatId } from './types.ts';

const cases: Array<[FormatId, FormatId, ConvertOptions, Engine | null]> = [
  // Browser built-in codecs on both ends
  ['jpg', 'png', {}, 'native'],
  ['png', 'jpg', {}, 'native'],
  ['png', 'webp', {}, 'native'],
  ['webp', 'png', {}, 'native'],
  ['avif', 'jpg', {}, 'native'],
  ['svg', 'png', {}, 'native'],
  ['bmp', 'jpg', {}, 'native'],
  ['gif', 'webp', {}, 'native'],
  // Encoder control or codecs the browser lacks → wasm (still on the device)
  ['png', 'jpg', { progressive: true }, 'wasm'],
  ['jpg', 'png', { optimize: true }, 'wasm'],
  ['jpg', 'png', { palette: true }, 'wasm'],
  ['png', 'webp', { lossless: true }, 'wasm'],
  ['png', 'webp', { effort: 6 }, 'wasm'],
  ['png', 'webp', { effort: 4, quality: 50 }, 'native'],
  ['jpg', 'avif', {}, 'wasm'],
  ['svg', 'avif', {}, 'wasm'],
  ['heic', 'jpg', {}, 'native'],
  ['heic', 'png', {}, 'native'],
  ['heic', 'avif', {}, 'wasm'],
  ['jxl', 'jpg', {}, 'wasm'],
  ['jpg', 'jxl', {}, 'server'],
  ['png', 'ico', {}, 'wasm'],
  ['tiff', 'jpg', {}, 'wasm'],
  ['png', 'bmp', {}, 'wasm'],
  ['gif', 'gif', { animated: true }, 'wasm'],
  ['png', 'gif', {}, 'wasm'],
  ['gif', 'ico', { animated: true }, 'wasm'],
  ['raw', 'jpg', {}, 'wasm'],
  ['psd', 'png', {}, 'wasm'],
  // Only the server can do it
  ['raw', 'tiff', {}, 'server'],
  ['png', 'avif', { bitDepth: 10 }, 'server'],
  ['gif', 'webp', { animated: true }, 'wasm'],
  ['webp', 'gif', { animated: true }, 'wasm'],
  ['png', 'gif', { animated: true }, 'wasm'],
  ['gif', 'avif', { animated: true }, 'server'],
  ['jpg', 'heic', {}, null],
  ['jpg', 'tiff', {}, 'server'],
  ['heic', 'tiff', {}, 'server'],
  ['pdf', 'jpg', {}, 'wasm'],
  ['jpg', 'pdf', {}, 'wasm'],
  ['svg', 'pdf', {}, 'wasm'],
  ['tga', 'png', {}, 'server'],
  ['png', 'tga', {}, 'server'],
  // Impossible
  ['jpg', 'svg', {}, null],
  ['png', 'raw', {}, null],
  ['png', 'psd', {}, null],
  ['svg', 'tiff', {}, null],
  ['svg', 'avif', { bitDepth: 10 }, null],
];

describe('route()', () => {
  it.each(cases)('%s → %s %o = %s', (from, to, opts, expected) => {
    expect(route(from, to, opts)).toBe(expected);
  });

  it('defaults to no options', () => {
    expect(route('jpg', 'png')).toBe('native');
  });

  it('uses MozJPEG with the default JPG options', () => {
    expect(route('png', 'jpg', defaultOptions('jpg'))).toBe('wasm');
  });

  it('prefers a local engine whenever both ends are local', () => {
    for (const from of FORMAT_IDS) {
      for (const to of FORMAT_IDS) {
        const engine = route(from, to);
        if (engine === 'server') {
          // Then at least one end has no local codec.
          const local = (e: Engine) => e !== 'server';
          const canLocal = FORMATS[from].decode.some(local) && FORMATS[to].encode.some(local);
          expect(canLocal, `${from}→${to}`).toBe(false);
        }
      }
    }
  });
});

describe('keepsAnimation()', () => {
  it('needs an animated input and an animated output format', () => {
    expect(keepsAnimation('gif', 'webp', { animated: true })).toBe(true);
    expect(keepsAnimation('gif', 'webp', {})).toBe(false);
    expect(keepsAnimation('gif', 'jpg', { animated: true })).toBe(false);
    expect(keepsAnimation('png', 'gif', { animated: true })).toBe(true);
    expect(keepsAnimation('bmp', 'gif', { animated: true })).toBe(false);
  });
});
