import { describe, expect, it } from 'vitest';

import { buildPdf, layout } from './pdf.ts';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe('buildPdf', () => {
  const pdf = buildPdf(JPEG, 400, 300);
  const body = text(pdf);

  it('writes a PDF with the JPEG stored as it is', () => {
    expect(body.startsWith('%PDF-1.4\n')).toBe(true);
    expect(body.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(body).toContain('/Filter /DCTDecode /Length 9');
    const at = pdf.findIndex((_, i) => pdf[i] === 0xff && pdf[i + 1] === 0xd8);
    expect([...pdf.slice(at, at + JPEG.length)]).toEqual([...JPEG]);
  });

  it('points the cross-reference table at every object', () => {
    const start = Number(/startxref\n(\d+)/.exec(body)?.[1]);
    expect(body.slice(start, start + 4)).toBe('xref');
    const offsets = [...body.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(offsets).toHaveLength(5);
    offsets.forEach((offset, i) =>
      expect(body.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true),
    );
  });

  it('carries no document information', () => {
    expect(body).not.toMatch(/\/Info|\/Producer|\/CreationDate|\/Author/);
  });
});

describe('layout', () => {
  it('makes the page the size of the image by default (96 px per inch)', () => {
    expect(layout(400, 300, 'fit', 0)).toEqual({ page: [300, 225], box: [0, 0, 300, 225] });
  });

  it('adds the margin around the image on a fitted page', () => {
    const { page, box } = layout(400, 300, 'fit', 10);
    expect(page[0]).toBeCloseTo(300 + 2 * 28.35, 1);
    expect(box[0]).toBeCloseTo(28.35, 1);
  });

  it('turns A4 to landscape for a landscape photo and scales it down to fit', () => {
    const { page, box } = layout(4000, 3000, 'a4', 0);
    expect(page).toEqual([841.89, 595.28]);
    expect(box[3]).toBeCloseTo(595.28, 1);
    expect(box[0]).toBeGreaterThan(0);
  });

  it('never enlarges a small image on a Letter page', () => {
    const { page, box } = layout(200, 100, 'letter', 0);
    expect(page).toEqual([792, 612]);
    expect(box[2]).toBe(150);
  });
});

describe('mergePdfs', () => {
  it('reads back the pages it wrote and joins them in order', async () => {
    const { mergePdfs, readOwnPdf } = await import('./pdf.ts');
    const a = buildPdf(JPEG, 400, 300);
    const b = buildPdf(JPEG, 300, 400, 'a4', 10);
    expect(readOwnPdf(b)?.[0]?.page).toEqual([595.28, 841.89]);
    const merged = mergePdfs([a, b]);
    expect(merged).not.toBeNull();
    const pages = readOwnPdf(merged ?? new Uint8Array());
    expect(pages?.map((p) => p.page)).toEqual([
      [300, 225],
      [595.28, 841.89],
    ]);
    expect(text(merged ?? new Uint8Array())).toContain('/Count 2');
  });

  it('refuses a PDF it did not write', async () => {
    const { mergePdfs } = await import('./pdf.ts');
    expect(mergePdfs([new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')])).toBeNull();
  });
});
