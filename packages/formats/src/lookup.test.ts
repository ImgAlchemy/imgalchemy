import { describe, expect, it } from 'vitest';

import {
  defaultOptions,
  formatFromExtension,
  formatFromMime,
  formatFromSlug,
  getFormat,
  inputFormats,
  isLocalEngine,
  listFormats,
  outputFormats,
} from './lookup.ts';

describe('formatFromExtension', () => {
  it.each([
    ['photo.HEIC', 'heic'],
    ['IMG_0001.heif', 'heic'],
    ['scan.tif', 'tiff'],
    ['a.b.c.jpeg', 'jpg'],
    ['.jfif', 'jpg'],
    ['webp', 'webp'],
    ['DSC_1234.NEF', 'raw'],
    ['shot.cr3', 'raw'],
    ['logo.svg', 'svg'],
  ])('%s → %s', (name, id) => {
    expect(formatFromExtension(name)).toBe(id);
  });

  it.each(['report.docx', 'noext', ''])('%s → null', (name) => {
    expect(formatFromExtension(name)).toBeNull();
  });
});

describe('formatFromSlug', () => {
  it.each([
    ['jpg', 'jpg'],
    ['jpeg', 'jpg'],
    ['jfif', 'jpg'],
    ['nef', 'raw'],
    ['CR2', 'raw'],
    ['dng', 'raw'],
    ['heif', 'heic'],
    ['tif', 'tiff'],
  ])('%s → %s', (slug, id) => {
    expect(formatFromSlug(slug)).toBe(id);
  });

  it('rejects unknown slugs', () => {
    expect(formatFromSlug('docx')).toBeNull();
  });
});

describe('formatFromMime', () => {
  it('maps MIME types, ignoring case and parameters', () => {
    expect(formatFromMime('image/JPEG')).toBe('jpg');
    expect(formatFromMime('image/svg+xml; charset=utf-8')).toBe('svg');
    expect(formatFromMime('application/pdf')).toBe('pdf');
    expect(formatFromMime('text/plain')).toBeNull();
  });
});

describe('format lists', () => {
  it('lists every format, inputs and outputs', () => {
    expect(listFormats()).toHaveLength(15);
    expect(inputFormats()).toHaveLength(15);
    expect(outputFormats().map((f) => f.id)).toEqual([
      'jpg',
      'png',
      'webp',
      'avif',
      'gif',
      'jxl',
      'bmp',
      'ico',
      'tiff',
      'tga',
      'pdf',
    ]);
    expect(getFormat('png').label).toBe('PNG');
  });

  it('tells local engines from the server', () => {
    expect(isLocalEngine('native')).toBe(true);
    expect(isLocalEngine('wasm')).toBe(true);
    expect(isLocalEngine('server')).toBe(false);
  });
});

describe('defaultOptions', () => {
  it('merges format and common defaults', () => {
    expect(defaultOptions('jpg')).toEqual({
      quality: 82,
      progressive: true,
      background: '#ffffff',
      keepMetadata: false,
      rename: '{name}.{ext}',
    });
  });

  it('works for formats without options', () => {
    expect(defaultOptions('tga')).toEqual({ keepMetadata: false, rename: '{name}.{ext}' });
  });
});
