import {
  READS_SVG,
  baseAddress,
  canStartWorkers,
  defaultWorker,
  imageData,
  toPicture,
} from '#runtime/page';
import { type FormatId, getFormat, isFormatId } from '@imgalchemy/formats';

import { type Capability, planConversion } from './capabilities.ts';
import type { WasmSettings } from './codecs/wasm.ts';
import { type WorkerSettings, getConfig } from './config.ts';
import { ImgAlchemyError, abortError } from './errors.ts';
import {
  type ConvertOptions,
  type DecodeOptions,
  type EncodeOptions,
  checkPage,
  toEdit,
  toEngineOptions,
} from './options.ts';
import { detectFormat, openSource } from './page/source.ts';
import type { Pixels } from './pipeline/pixels.ts';
import type { ImgAlchemyPlugin } from './plugin.ts';
import type { WorkerPool } from './pool.ts';
import type { StartedWorker } from './runtime/types.ts';
import type { ConvertInfo, EngineOptions, Job, JobResult, Source, Step } from './types.ts';

export interface ConvertResult {
  blob: Blob;
  format: FormatId;
  mime: string;
  width: number;
  height: number;
  info: ConvertInfo;
}

export interface DecodeResult {
  pixels: ImageData;
  /** Format of the file. */
  format: FormatId;
  /** Size of `pixels`. */
  width: number;
  height: number;
  info: Pick<ConvertInfo, 'pages' | 'preview'>;
}

/** RGBA pixels, 4 bytes each, row by row. An `ImageData` is one. */
export interface PixelSource {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** In Node, pixels only. */
export type EncodeSource = PixelSource | ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

/** A file, or its bytes. */
export type ImageInput = Blob | ArrayBuffer | Uint8Array;

export interface ConverterOptions {
  /** Number of workers, or their settings. 0 runs everything on the page. Default `auto`. */
  workers?: 'auto' | number | WorkerSettings;
  /** Starts a worker that calls `serve()`, needed by the plugins that run in one. */
  worker?: () => StartedWorker;
  plugins?: readonly ImgAlchemyPlugin[];
  /** Folder or CDN that serves the `.wasm` files. Same as `wasm.baseUrl`. */
  assetsBase?: string;
  wasm?: WasmSettings;
}

export interface Converter {
  /** Converts an image file to another format. */
  convert(file: ImageInput, to: FormatId, options?: ConvertOptions): Promise<ConvertResult>;
  /** The pixels of an image file. Animations: the first frame. */
  decode(file: ImageInput, options?: DecodeOptions): Promise<DecodeResult>;
  /** An image file from pixels. */
  encode(
    source: EncodeSource,
    format: FormatId,
    options?: EncodeOptions & { signal?: AbortSignal },
  ): Promise<Blob>;
  /** Whether a pair of formats can be converted here, without a file. */
  canConvert(from: FormatId, to: FormatId, options?: Pick<EncodeOptions, 'bitDepth'>): Capability;
  /** Stops the workers. The converter can be used again: it starts new ones. */
  destroy(): void;
}

const DEFAULT_IDLE_MS = 30_000;

function checkFormat(format: unknown): asserts format is FormatId {
  if (!isFormatId(format)) {
    throw new ImgAlchemyError('INVALID_ARGUMENT', `Unknown format: ${String(format)}.`);
  }
}

function refusal(from: FormatId, to: FormatId, can: Exclude<Capability, true>): ImgAlchemyError {
  if (can === 'needs-plugin') {
    return new ImgAlchemyError('NEEDS_PLUGIN', `Reading ${from} needs @imgalchemy/${from}.`);
  }
  return can === 'needs-server'
    ? new ImgAlchemyError('NEEDS_SERVER', `${from} to ${to} can't be converted in a browser.`)
    : new ImgAlchemyError('UNSUPPORTED_PAIR', `${from} can't be converted to ${to}.`);
}

/** max(1, min(cores - 1, 4)): leaves a core for the page. */
export function poolSize(cores = globalThis.navigator?.hardwareConcurrency ?? 2): number {
  return Math.max(1, Math.min(cores - 1, 4));
}

const toBlob = (file: ImageInput): Blob =>
  file instanceof Blob ? file : new Blob([file as BlobPart]);

function toRgba({ data, width, height }: PixelSource): Pixels {
  if (data.length !== width * height * 4) {
    throw new ImgAlchemyError('INVALID_ARGUMENT', 'Pixels take 4 bytes each: RGBA.');
  }
  const clamped =
    data instanceof Uint8ClampedArray
      ? data
      : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  return { data: clamped as Pixels['data'], width, height };
}

const checkSignal = (signal: AbortSignal | undefined) => {
  if (signal?.aborted) throw abortError();
};

export function createConverter(options: ConverterOptions = {}): Converter {
  const { plugins = [], worker = defaultWorker } = options;
  const own: WorkerSettings =
    typeof options.workers === 'object' ? options.workers : { max: options.workers };

  /** Its own settings, then those of `configure()`, read when they are needed. */
  const maxWorkers = () => {
    const max = own.max ?? getConfig().workers?.max ?? 'auto';
    return max === 'auto' ? poolSize() : max;
  };
  const wasmSettings = (): WasmSettings => {
    const shared = getConfig().wasm;
    const find = options.wasm?.resolve ?? shared?.resolve;
    const base = options.assetsBase ?? options.wasm?.baseUrl ?? shared?.baseUrl;
    // A worker has another address than the page: relative ones are the page's.
    const absolute = (address: string | URL) => new URL(address, baseAddress()).href;
    return {
      baseUrl: base === undefined ? undefined : absolute(base),
      resolve:
        find &&
        (async (asset) => {
          const found = await find(asset);
          return typeof found === 'string' || found instanceof URL ? absolute(found) : found;
        }),
    };
  };

  const workerPlugin = plugins.find((plugin) => plugin.worker);
  if (workerPlugin && !options.worker && own.max !== 0) {
    throw new ImgAlchemyError(
      'NEEDS_PLUGIN',
      `${workerPlugin.name} runs in a worker: give createConverter() a \`worker\` whose file ` +
        `calls serve({ plugins }) from @imgalchemy/core/worker, or use the imgalchemy package.`,
    );
  }

  let pool: Promise<WorkerPool> | null = null;
  /** Fetched with the first conversion: the page only pays for what it uses. */
  const getPool = (): Promise<WorkerPool> => {
    pool ??= import('./pool.ts').then(
      ({ WorkerPool }) =>
        new WorkerPool(
          worker,
          () => ({
            max: Math.max(1, maxWorkers()),
            idleTimeoutMs:
              own.idleTimeoutMs ?? getConfig().workers?.idleTimeoutMs ?? DEFAULT_IDLE_MS,
          }),
          wasmSettings,
        ),
      (error: unknown) => {
        // A failure (network) isn't remembered.
        pool = null;
        throw error;
      },
    );
    return pool;
  };
  let workersFail = false;
  /** Inline jobs run one at a time, for the sake of memory. */
  let inlineQueue: Promise<unknown> = Promise.resolve();

  async function runInline(
    job: Job,
    signal?: AbortSignal,
    onStep?: (step: Step) => void,
  ): Promise<JobResult> {
    const result = inlineQueue.then(async () => {
      checkSignal(signal);
      const inline = await import('./worker/inline.ts');
      return inline.runInline(job, plugins, wasmSettings(), (step) => {
        checkSignal(signal);
        onStep?.(step);
      });
    });
    inlineQueue = result.catch(() => undefined);
    return result;
  }

  async function run(
    job: Job,
    signal?: AbortSignal,
    onStep?: (step: Step) => void,
  ): Promise<JobResult> {
    if (workersFail || maxWorkers() <= 0 || !canStartWorkers()) {
      return runInline(job, signal, onStep);
    }
    try {
      return await (await getPool()).run(job, signal, onStep);
    } catch (error) {
      if (!(error instanceof Error && error.name === 'WorkersUnavailableError')) throw error;
      if (!workersFail) {
        console.warn('ImgAlchemy: workers cannot start, images are converted on the page.', {
          cause: error.cause,
        });
      }
      workersFail = true;
      return runInline(job, signal, onStep);
    }
  }

  /** The way to `to`, or the reason why there is none. */
  function plan(from: FormatId, to: FormatId, engineOptions: EngineOptions) {
    const found = planConversion(from, to, engineOptions, plugins, READS_SVG);
    if (found.can === true) return { to, engine: found.engine };
    // Safari reads HEIC by itself: only the attempt tells.
    if (found.can === 'needs-plugin' && from === 'heic') return { to, engine: 'wasm' as const };
    throw refusal(from, to, found.can);
  }

  return {
    async convert(input, to, convertOptions = {}) {
      const file = toBlob(input);
      const { signal, onProgress, resize } = convertOptions;
      checkFormat(to);
      checkSignal(signal);
      const engineOptions = toEngineOptions(convertOptions);
      onProgress?.('read');
      const from = convertOptions.from ?? (await detectFormat(file));
      checkFormat(from);
      const target = plan(from, to, engineOptions);
      const edit = await toEdit(convertOptions);
      const source = await openSource(file, from, plugins, {
        page: convertOptions.page ?? 1,
        // A cropped picture needs all its pixels.
        maxSide:
          resize && !convertOptions.transform?.crop
            ? Math.max(resize.width ?? 0, resize.height ?? 0) || undefined
            : undefined,
        signal,
        keepMetadata: engineOptions.metadata !== undefined,
      });
      const job: Job = { source, edit, options: engineOptions, target };
      const { output, mime, width, height, info } = await run(job, signal, onProgress);
      checkSignal(signal);
      const blob = new Blob([output as ArrayBuffer], { type: mime });
      return { blob, format: to, mime, width, height, info };
    },

    async decode(input, { maxSide, page, from: known, signal } = {}) {
      const file = toBlob(input);
      checkPage(page);
      checkSignal(signal);
      const from = known ?? (await detectFormat(file));
      checkFormat(from);
      // PNG can be written from any picture: what is refused is the input.
      plan(from, 'png', {});
      const source = await openSource(file, from, plugins, {
        page: page ?? 1,
        maxSide,
        signal,
        keepMetadata: false,
      });
      const engineOptions: EngineOptions = { page };
      if (maxSide) {
        engineOptions.resize = {
          width: maxSide,
          height: maxSide,
          fit: 'inside',
          withoutEnlargement: true,
        };
      }
      const result = await run({ source, options: engineOptions, target: null }, signal);
      checkSignal(signal);
      const { data, width, height } = result.output as Pixels;
      return {
        pixels: imageData({ data, width, height }),
        format: from,
        width,
        height,
        info: result.info,
      };
    },

    async encode(picture, format, { signal, ...encodeOptions } = {}) {
      checkFormat(format);
      checkSignal(signal);
      const engineOptions = toEngineOptions(encodeOptions);
      const target = plan('png', format, engineOptions);
      // Pixels go as they are, copied: a bitmap would lose the colors under their transparency.
      const source: Source =
        'data' in picture
          ? { kind: 'pixels', pixels: toRgba(picture) }
          : { kind: 'bitmap', bitmap: (await toPicture(picture)) as ImageBitmap };
      const { output, mime } = await run({ source, options: engineOptions, target }, signal);
      checkSignal(signal);
      return new Blob([output as ArrayBuffer], { type: mime });
    },

    canConvert(from, to, encodeOptions = {}) {
      if (!isFormatId(from) || !isFormatId(to)) return false;
      return planConversion(from, to, encodeOptions, plugins, READS_SVG).can;
    },

    destroy() {
      pool?.then(
        (started) => started.destroy(),
        () => undefined,
      );
    },
  };
}

/** File name of a converted image: `photo.heic` to `photo.webp`. */
export function outputName(name: string, format: FormatId): string {
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.${getFormat(format).extensions[0]}`;
}
