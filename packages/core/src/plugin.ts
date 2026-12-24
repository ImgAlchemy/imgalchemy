import type { FormatId } from '@imgalchemy/formats';

import type { Decoder, Decoders } from './codecs/codecs.ts';

export type { Decoder, Decoders };

/** The part of a plugin that runs in a worker: give it to `serve()`. */
export interface WorkerPlugin {
  name: string;
  decoders: Decoders;
}

export interface PageDecodeOptions {
  /** From 1. */
  page: number;
  /** Longest side wanted, when the picture is going to be reduced to it. */
  maxSide?: number;
  signal?: AbortSignal;
}

/** A picture decoded on the page, or an image file of another format, for the worker to read. */
export type PageDecoded = ({ bitmap: ImageBitmap } | { input: ArrayBuffer; from: FormatId }) & {
  /** Pages in the file. */
  pages?: number;
};

/** What a plugin adds to a converter: give it to `createConverter()`. */
export interface ImgAlchemyPlugin {
  name: string;
  /** Formats it reads. */
  decodes: readonly FormatId[];
  /** Code that has to run on the page. */
  page?: {
    decode(file: Blob, from: FormatId, options: PageDecodeOptions): Promise<PageDecoded>;
  };
  /**
   * Its worker part, loaded here only where workers can't start. In a worker, `serve()` receives
   * it directly.
   */
  worker?: () => Promise<WorkerPlugin>;
}

export function decodersOf(plugins: readonly WorkerPlugin[]): Decoders {
  return Object.assign({}, ...plugins.map((plugin) => plugin.decoders)) as Decoders;
}
