/**
 * A one-page PDF holding one JPEG image (DCTDecode: the JPEG bytes are stored as they are). No
 * library: the file is five objects and a cross-reference table (PDF 1.4, ISO 32000-1 §7.5). It
 * carries no document information (author, dates, producer), like our other outputs.
 */

export type PageSize = 'fit' | 'a4' | 'letter';

/** Page sizes in points (1/72 inch), portrait. */
const PAGES: Record<Exclude<PageSize, 'fit'>, readonly [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

/** Pixels are laid out at 96 per inch (CSS pixels), so a 'fit' page has the image's screen size. */
const PT_PER_PX = 72 / 96;
const PT_PER_MM = 72 / 25.4;

export interface PdfLayout {
  page: [number, number];
  /** Where the image is drawn: x, y from the bottom-left corner, width, height. */
  box: [number, number, number, number];
}

/**
 * The page and the image box. A4 and Letter pages turn to landscape for a landscape image; the
 * image is scaled to fit inside the margins (never enlarged past its own size) and centered.
 */
export function layout(width: number, height: number, size: PageSize, marginMm: number): PdfLayout {
  const margin = Math.max(0, marginMm) * PT_PER_MM;
  const w = width * PT_PER_PX;
  const h = height * PT_PER_PX;
  if (size === 'fit') {
    return { page: [w + 2 * margin, h + 2 * margin], box: [margin, margin, w, h] };
  }
  const [short, long] = PAGES[size];
  const page: [number, number] = width > height ? [long, short] : [short, long];
  const room = [Math.max(1, page[0] - 2 * margin), Math.max(1, page[1] - 2 * margin)] as const;
  const scale = Math.min(room[0] / w, room[1] / h, 1);
  const bw = w * scale;
  const bh = h * scale;
  return { page, box: [(page[0] - bw) / 2, (page[1] - bh) / 2, bw, bh] };
}

/** Numbers as PDF writes them: at most 2 decimals, no exponent. */
const n = (value: number) => String(Math.round(value * 100) / 100);

/** One page: a JPEG image drawn in a box. */
export interface PdfPage extends PdfLayout {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

export function pdfPage(
  jpeg: Uint8Array,
  width: number,
  height: number,
  size: PageSize = 'fit',
  marginMm = 0,
): PdfPage {
  return { jpeg, width, height, ...layout(width, height, size, marginMm) };
}

/** A PDF with one page per entry, in order. Objects: catalog, page tree, then 3 per page. */
export function writePdf(pages: readonly PdfPage[]): Uint8Array {
  const encoder = new TextEncoder();
  const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
  const objects: Array<Array<Uint8Array | string>> = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`],
  ];
  pages.forEach(({ jpeg, width, height, page, box }, i) => {
    const image = 4 + 3 * i;
    const draw = `q ${n(box[2])} 0 0 ${n(box[3])} ${n(box[0])} ${n(box[1])} cm /Im0 Do Q`;
    objects.push(
      [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page[0])} ${n(page[1])}] ` +
          `/Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${image + 1} 0 R >>`,
      ],
      [
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        jpeg,
        '\nendstream',
      ],
      [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
    );
  });

  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  // The binary comment tells tools the file holds binary data (ISO 32000-1 §7.5.2).
  push('%PDF-1.4\n%âãÏÓ\n');
  const offsets = objects.map((parts, i) => {
    const offset = length;
    push(`${i + 1} 0 obj\n`);
    for (const part of parts) push(part);
    push('\nendobj\n');
    return offset;
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export function buildPdf(
  jpeg: Uint8Array,
  width: number,
  height: number,
  size: PageSize = 'fit',
  marginMm = 0,
): Uint8Array {
  return writePdf([pdfPage(jpeg, width, height, size, marginMm)]);
}

const NUM = String.raw`(-?\d+(?:\.\d+)?)`;

/**
 * The pages of a PDF this module wrote (and only those: any other PDF returns null), to merge
 * several converted files into one document without encoding the images again.
 */
export function readOwnPdf(bytes: Uint8Array): PdfPage[] | null {
  const text = new TextDecoder('latin1').decode(bytes);
  if (!text.startsWith('%PDF-1.4\n')) return null;
  const pages: PdfPage[] = [];
  const pageRe = new RegExp(
    String.raw`/MediaBox \[0 0 ${NUM} ${NUM}\][^]*?/Width (\d+) /Height (\d+) [^]*?` +
      String.raw`/Length (\d+) >>\nstream\n`,
    'g',
  );
  for (let match = pageRe.exec(text); match; match = pageRe.exec(text)) {
    const [, pw, ph, w, h, len] = match.map(Number);
    const start = match.index + match[0].length;
    const jpeg = bytes.slice(start, start + (len ?? 0));
    const draw = new RegExp(
      String.raw`stream\nq ${NUM} 0 0 ${NUM} ${NUM} ${NUM} cm /Im0 Do Q`,
    ).exec(text.slice(start + (len ?? 0)));
    if (!draw || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
    const [, bw, bh, bx, by] = draw.map(Number);
    pages.push({
      jpeg,
      width: w ?? 0,
      height: h ?? 0,
      page: [pw ?? 0, ph ?? 0],
      box: [bx ?? 0, by ?? 0, bw ?? 0, bh ?? 0],
    });
    pageRe.lastIndex = start + (len ?? 0);
  }
  return pages.length > 0 ? pages : null;
}

/** One PDF from several of ours, pages in order; null when one of them isn't ours. */
export function mergePdfs(files: readonly Uint8Array[]): Uint8Array | null {
  const pages: PdfPage[] = [];
  for (const file of files) {
    const own = readOwnPdf(file);
    if (!own) return null;
    pages.push(...own);
  }
  return writePdf(pages);
}
