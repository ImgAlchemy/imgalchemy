import { ImgAlchemyError, type ImgAlchemyPlugin, abortError } from '@imgalchemy/core';

export interface PdfOptions {
  /** Resolution of the pages. Default 144: twice their size on screen. */
  dpi?: number;
}

const DEFAULT_DPI = 144;
const MAX_DPI = 600;
const POINTS_PER_INCH = 72;

/**
 * Reads PDF files: one page at a time, drawn on the device with PDFium, through PDF Bastion. It
 * is loaded with the first PDF, and works in workers of its own.
 */
export const pdf = ({ dpi = DEFAULT_DPI }: PdfOptions = {}): ImgAlchemyPlugin => ({
  name: '@imgalchemy/pdf',
  decodes: ['pdf'],
  page: {
    async decode(file, _from, { page, maxSide, signal }) {
      const bastion = await import('@pdfbastion/core');
      try {
        const document = bastion.pdf(file);
        const { pageCount, pages } = await document.info({ signal });
        const size = pages[page - 1];
        if (pageCount === 0) throw new ImgAlchemyError('CORRUPT_FILE', 'No page in this file.');
        if (!size) {
          throw new ImgAlchemyError('INVALID_ARGUMENT', `This file has ${pageCount} page(s).`);
        }
        // Sharp at the size that is wanted, whichever side it is given for.
        const wanted = maxSide && (maxSide * POINTS_PER_INCH) / Math.min(size.width, size.height);
        const [image] = await document.toImages({
          pages: [page],
          dpi: Math.min(MAX_DPI, Math.ceil(wanted ?? dpi)),
          format: 'png',
          signal,
        });
        if (!image) throw new ImgAlchemyError('CORRUPT_FILE', 'Could not draw this page.');
        const input = image.bytes.slice().buffer as ArrayBuffer;
        return { input, from: 'png', pages: pageCount };
      } catch (cause) {
        if (signal?.aborted) throw abortError();
        if (!bastion.isPdfBastionError(cause)) throw cause;
        const { code, message } = cause;
        throw new ImgAlchemyError(
          code === 'LIMIT_EXCEEDED'
            ? 'TOO_MANY_PIXELS'
            : code === 'WORKER_FAILED' || code === 'ENGINE_LOAD_FAILED' || code === 'INTERNAL'
              ? 'INTERNAL'
              : 'CORRUPT_FILE',
          message,
          { cause },
        );
      }
    },
  },
});
