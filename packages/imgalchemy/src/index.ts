/**
 * Everything in one package: `@imgalchemy/core` with the HEIC and PDF plugins, and a worker that
 * has them. Nothing to set up, and still nothing downloaded before it is needed.
 */
import {
  type Converter,
  type ConverterOptions,
  createConverter as createCoreConverter,
} from '@imgalchemy/core';
import { heic } from '@imgalchemy/heic';
import { pdf } from '@imgalchemy/pdf';

export * from '@imgalchemy/core';
export { type PdfOptions, pdf } from '@imgalchemy/pdf';
export { heic } from '@imgalchemy/heic';

/** A converter with its own settings. It has the HEIC and PDF plugins, unless it is given some. */
export function createConverter(options: ConverterOptions = {}): Converter {
  return createCoreConverter({
    // Literal `new Worker(new URL(…, import.meta.url))`: how bundlers find the file.
    worker: () =>
      new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'imgalchemy' }),
    plugins: [heic(), pdf()],
    ...options,
  });
}

/** Does nothing until its first conversion. */
const shared: Converter = /* @__PURE__ */ createConverter();

/** Converts an image file to another format, on the device. */
export const convert: Converter['convert'] = (file, to, options) =>
  shared.convert(file, to, options);

/** The pixels of an image file. */
export const decode: Converter['decode'] = (file, options) => shared.decode(file, options);

/** An image file from pixels, a bitmap or a canvas. */
export const encode: Converter['encode'] = (source, format, options) =>
  shared.encode(source, format, options);

/** Whether a pair of formats can be converted here, and what is missing otherwise. */
export const canConvert: Converter['canConvert'] = (from, to, options) =>
  shared.canConvert(from, to, options);
