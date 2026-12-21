/**
 * Vite plugin. In development, Vite moves dependencies to a folder of its own, away from the
 * worker and `.wasm` files that they load by address: these packages have to stay in place.
 */

/** Packages with a worker or a `.wasm` file next to their code, and what they import. */
const IN_PLACE = [
  'imgalchemy',
  '@imgalchemy/core',
  '@imgalchemy/formats',
  '@imgalchemy/heic',
  '@imgalchemy/pdf',
  '@jsquash/avif',
  '@jsquash/jpeg',
  '@jsquash/jxl',
  '@jsquash/oxipng',
  '@jsquash/png',
  '@jsquash/webp',
  'comlink',
  'libheif-js',
  'wasm-feature-detect',
  '@pdfbastion/core',
  '@embedpdf/pdfium',
];

const PDF = 'imgalchemy > @imgalchemy/pdf > @pdfbastion/core';

export interface ImgAlchemyVitePlugin {
  name: string;
  config(): {
    optimizeDeps: { exclude: string[]; include: string[] };
    worker: { format: 'es' };
  };
}

export default function imgalchemy(): ImgAlchemyVitePlugin {
  return {
    name: 'imgalchemy',
    config: () => ({
      optimizeDeps: {
        exclude: IN_PLACE,
        // Imported in a worker only, where Vite doesn't look, and partly CommonJS.
        include: [`${PDF} > @cantoo/pdf-lib`, `${PDF} > @cantoo/fontkit`],
      },
      // The workers load their codecs on demand, which only ES modules can do.
      worker: { format: 'es' },
    }),
  };
}
