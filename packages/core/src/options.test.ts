import { describe, expect, it } from 'vitest';

import { type ConvertOptions, toEdit, toEngineOptions } from './options.ts';

describe('toEngineOptions', () => {
  it('keeps plain data only, ready for a worker', () => {
    const options: ConvertOptions = {
      quality: 70,
      from: 'png',
      signal: new AbortController().signal,
      onProgress: () => undefined,
      transform: { rotate: 90 },
      sizes: [16, 32],
      resize: { width: 100 },
    };
    expect(structuredClone(toEngineOptions(options))).toEqual({
      quality: 70,
      sizes: '16,32',
      resize: { width: 100, fit: 'inside', withoutEnlargement: false },
    });
  });

  it('keeps the place of a photo only when asked to', () => {
    const metadata = (value: ConvertOptions['metadata']) =>
      toEngineOptions({ metadata: value }).metadata;
    expect(metadata(undefined)).toBeUndefined();
    expect(metadata('none')).toBeUndefined();
    expect(metadata('keep-safe')).toEqual({ keep: 'date', location: false });
    expect(metadata('all')).toEqual({ keep: 'all', location: true });
    expect(metadata({ keep: 'all', location: false })).toEqual({ keep: 'all', location: false });
  });

  it('refuses what makes no sense', () => {
    const wrong = [{ page: 0 }, { page: 1.5 }, { metadata: 'some' }] as ConvertOptions[];
    for (const options of wrong) {
      expect(() => toEngineOptions(options)).toThrow(
        expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
      );
    }
  });
});

describe('toEdit', () => {
  it('is empty when the picture does not change', async () => {
    expect(await toEdit({ quality: 80, hide: { areas: [] } })).toBeUndefined();
  });

  it('fills in the defaults', async () => {
    const area = { x: 0, y: 0, width: 0.5, height: 0.5 };
    expect(await toEdit({ transform: { flip: 'both' }, hide: { areas: [area] } })).toEqual({
      turn: { angle: 0, flipX: true, flipY: true, box: { x: 0, y: 0, w: Infinity, h: Infinity } },
      hide: { areas: [area], spec: { mode: 'blur', strength: 60 } },
    });
  });
});
