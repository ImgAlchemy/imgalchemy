import { describe, expect, it } from 'vitest';

import { COMMON_OPTIONS, FORMATS } from './registry.ts';
import { FORMAT_IDS, isFormatId } from './types.ts';

const formats = Object.values(FORMATS);

describe('FORMAT_IDS', () => {
  it('lists the 15 formats, without duplicates', () => {
    expect(FORMAT_IDS).toHaveLength(15);
    expect(new Set(FORMAT_IDS).size).toBe(FORMAT_IDS.length);
  });

  it.each(['jpg', 'heic', 'raw', 'pdf'])('isFormatId accepts %s', (id) => {
    expect(isFormatId(id)).toBe(true);
  });

  it.each(['jpeg', 'nef', '', null, 1])('isFormatId rejects %s', (id) => {
    expect(isFormatId(id)).toBe(false);
  });
});

describe('FORMATS registry', () => {
  it('has exactly one entry per format id, keyed by its id', () => {
    expect(Object.keys(FORMATS).sort()).toEqual([...FORMAT_IDS].sort());
    for (const [key, def] of Object.entries(FORMATS)) expect(def.id).toBe(key);
  });

  it('never maps an extension, slug or MIME type to two formats', () => {
    for (const field of ['extensions', 'mime'] as const) {
      const all = formats.flatMap((f) => f[field]);
      expect(new Set(all).size, field).toBe(all.length);
    }
    const slugs = formats.flatMap((f) => [f.id, ...f.slugAliases]);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(formats.map((f) => [f.id, f] as const))('%s entry is consistent', (_id, f) => {
    expect(f.label).not.toBe('');
    expect(f.extensions.length).toBeGreaterThan(0);
    expect(f.extensions.every((e) => e === e.toLowerCase() && !e.startsWith('.'))).toBe(true);
    expect(f.mime.length).toBeGreaterThan(0);
    expect(f.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(f.decode.length).toBeGreaterThan(0); // every format is at least an input
    expect(new Set(f.decode).size).toBe(f.decode.length);
    expect(new Set(f.encode).size).toBe(f.encode.length);
    // Input-only formats have no output options and can't be an SEO target.
    if (f.encode.length === 0) {
      expect(f.options).toEqual([]);
      expect(f.seo.popularAsTarget).toBe(false);
    }
    for (const sig of f.magic) {
      expect(sig.offset).toBeGreaterThanOrEqual(0);
      expect(sig.bytes.length).toBeGreaterThan(0);
      expect(sig.bytes.every((b) => b === null || (b >= 0 && b <= 255))).toBe(true);
    }
  });

  it('has valid option definitions with defaults in range', () => {
    for (const f of formats) {
      const keys = f.options.map((o) => o.key);
      expect(new Set(keys).size, f.id).toBe(keys.length);
      for (const o of [...f.options, ...COMMON_OPTIONS]) {
        expect(o.labelKey).toMatch(/^options\.[a-zA-Z]+$/);
        if (o.type === 'range') {
          expect(o.min).toBeLessThan(o.max);
          expect(o.default).toBeGreaterThanOrEqual(o.min);
          expect(o.default).toBeLessThanOrEqual(o.max);
        }
        if (o.type === 'select') expect(o.choices).toContain(o.default);
        if (o.type === 'color') expect(o.default).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('has the documented defaults', () => {
    const def = (id: keyof typeof FORMATS, key: string) =>
      FORMATS[id].options.find((o) => o.key === key)?.default;
    expect(def('jpg', 'quality')).toBe(82);
    expect(def('jpg', 'progressive')).toBe(true);
    expect(def('jpg', 'background')).toBe('#ffffff');
    expect(def('png', 'compressionLevel')).toBe(6);
    expect(def('webp', 'quality')).toBe(80);
    expect(def('webp', 'effort')).toBe(4);
    expect(def('avif', 'quality')).toBe(60);
    expect(def('avif', 'effort')).toBe(4);
    expect(def('jxl', 'effort')).toBe(7);
    expect(def('gif', 'colors')).toBe(256);
    expect(def('ico', 'sizes')).toBe('16,32,48,256');
    expect(def('tiff', 'compression')).toBe('lzw');
    expect(def('pdf', 'pageSize')).toBe('fit');
  });

  it('flags as popular every format used by the 28 priority SEO pairs', () => {
    const sources = [
      'heic',
      'webp',
      'png',
      'jpg',
      'avif',
      'svg',
      'gif',
      'tiff',
      'bmp',
      'raw',
      'psd',
      'pdf',
      'jxl',
    ] as const;
    const targets = ['jpg', 'png', 'webp', 'avif', 'ico', 'gif', 'pdf', 'jxl'] as const;
    for (const id of sources) expect(FORMATS[id].seo.popularAsSource, id).toBe(true);
    for (const id of targets) expect(FORMATS[id].seo.popularAsTarget, id).toBe(true);
  });

  it('lets the server read and write every animated format (route() relies on it)', () => {
    for (const f of formats.filter((x) => x.features.animation)) {
      expect(f.decode, f.id).toContain('server');
      expect(f.encode, f.id).toContain('server');
    }
  });

  it('marks input-only formats from the matrix', () => {
    expect(FORMATS.svg.encode).toEqual([]);
    expect(FORMATS.psd.encode).toEqual([]);
    expect(FORMATS.raw.encode).toEqual([]);
    expect(FORMATS.heic.encode).toEqual([]);
  });
});
