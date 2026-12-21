import { detect } from '@imgalchemy/formats';
import { describe, expect, it } from 'vitest';

import { buildIco, parseIcoSizes } from './ico.ts';

describe('ico', () => {
  it('parses, deduplicates and sorts sizes', () => {
    expect(parseIcoSizes('256, 16,32,16')).toEqual([16, 32, 256]);
    expect(parseIcoSizes('0,999,abc,48')).toEqual([48]);
    expect(parseIcoSizes(undefined)).toEqual([16, 32, 48, 256]);
  });

  it('builds a directory pointing at each embedded PNG', () => {
    const a = Uint8Array.from([1, 2, 3]);
    const b = Uint8Array.from([4, 5]);
    const out = buildIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ]);
    const view = new DataView(out.buffer);
    expect(detect(out)).toBe('ico');
    expect(view.getUint16(4, true)).toBe(2);
    expect(out[6]).toBe(16);
    expect(out[22]).toBe(0); // 256 is stored as 0
    const first = view.getUint32(6 + 12, true);
    const second = view.getUint32(22 + 12, true);
    expect(first).toBe(6 + 32);
    expect([...out.slice(first, first + 3)]).toEqual([1, 2, 3]);
    expect([...out.slice(second, second + 2)]).toEqual([4, 5]);
  });
});
