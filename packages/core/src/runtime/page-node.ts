import { pathToFileURL } from 'node:url';
import { Worker as ThreadWorker } from 'node:worker_threads';

import { ImgAlchemyError } from '../errors.ts';
import type { Pixels } from '../pipeline/pixels.ts';
import type { Picture } from '../types.ts';
import { portEndpoint } from './port.ts';
import type { Connection, NodeWorker, StartedWorker } from './types.ts';

/** What the calling side needs from Node. Browsers have their own version: page-web.ts. */

export const READS_SVG = false;

export const canStartWorkers = (): boolean => true;

/** Apart from its use, for bundlers not to take the files that are found from it. */
const here = import.meta.url;

/** Without the options of the process, such as `--eval`: some stop a worker from starting. */
export const defaultWorker = (): NodeWorker =>
  new ThreadWorker(new URL('./default-worker.js', here), { name: 'imgalchemy', execArgv: [] });

export function connect(started: StartedWorker): Connection {
  const worker = started as NodeWorker;
  return {
    endpoint: portEndpoint(worker),
    onFailure(fail) {
      worker.on('error', (error) => fail(error as Error));
      worker.on('exit', (code) => fail(new Error(`The worker stopped (${String(code)}).`)));
    },
    stop: () => void worker.terminate(),
    hold: (busy) => (busy ? worker.ref() : worker.unref()),
  };
}

/** What relative addresses start from. */
export const baseAddress = (): string => pathToFileURL(`${process.cwd()}/`).href;

/** A picture that can go to a worker. The one it is given stays usable. */
export async function toPicture(source: Picture | CanvasImageSource): Promise<Picture> {
  if (!('data' in source)) {
    throw new ImgAlchemyError('INVALID_ARGUMENT', 'In Node, pictures are { data, width, height }.');
  }
  const { data, width, height } = source;
  return { data: new Uint8ClampedArray(data), width, height };
}

export const openBitmap = async (): Promise<ImageBitmap | null> => null;

/** Node has no `ImageData`: an object with the same properties. */
export const imageData = ({ data, width, height }: Pixels): ImageData =>
  ({ data, width, height, colorSpace: 'srgb' }) as ImageData;

export async function rasterizeSvg(): Promise<ImageBitmap> {
  throw new ImgAlchemyError('UNSUPPORTED_PAIR', 'SVG files are only read in browsers.');
}
