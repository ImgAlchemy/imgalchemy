import { type Decoder, ImgAlchemyError, type WorkerPlugin } from '@imgalchemy/core/worker';

/**
 * HEIC/HEIF decoder for browsers that can't read it themselves (everything but Safari): libheif
 * with libde265, compiled to WebAssembly (libheif-js, LGPL-3.0). It is a separate chunk, fetched
 * the first time a HEIC file is converted, and unmodified.
 */

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: ImageData, callback: (result: ImageData | null) => void): void;
  free(): void;
}

interface Libheif {
  HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
}

let libheif: Promise<Libheif> | null = null;

function load(): Promise<Libheif> {
  // The factory instantiates the inlined wasm synchronously and returns the module.
  libheif ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs').then(
    (mod) => mod.default() as Libheif,
  );
  // A failure (network) isn't remembered.
  libheif.catch(() => {
    libheif = null;
  });
  return libheif;
}

/** Decodes the primary image of a HEIC file, rotated and mirrored as the camera recorded it. */
const decodeHeic: Decoder = async (input, { maxPixels }) => {
  const lib = await load();
  const images = new lib.HeifDecoder().decode(new Uint8Array(input));
  const image = images[0];
  if (!image) throw new ImgAlchemyError('CORRUPT_FILE', 'No image in this HEIC file.');
  try {
    const width = image.get_width();
    const height = image.get_height();
    if (width * height > maxPixels) {
      throw new ImgAlchemyError('TOO_MANY_PIXELS', `Image too large: ${width}×${height}.`);
    }
    return await new Promise<ImageData>((resolve, reject) => {
      image.display(new ImageData(width, height), (result) => {
        if (result) resolve(result);
        else reject(new ImgAlchemyError('CORRUPT_FILE', 'Could not decode this HEIC file.'));
      });
    });
  } finally {
    for (const img of images) img.free();
  }
};

/** The worker part of the plugin: `serve({ plugins: [heic] })`. */
export const heic: WorkerPlugin = {
  name: '@imgalchemy/heic',
  decoders: { heic: decodeHeic },
};
