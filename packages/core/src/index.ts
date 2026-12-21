import { type Converter, createConverter } from './converter.ts';

export {
  type Converter,
  type ConverterOptions,
  type ConvertResult,
  type DecodeResult,
  type EncodeSource,
  type ImageInput,
  createConverter,
  outputName,
} from './converter.ts';
export type {
  ConvertOptions,
  DecodeOptions,
  EncodeOptions,
  HideOptions,
  MetadataOption,
  ResizeOptions,
  TransformOptions,
  WatermarkOptions,
} from './options.ts';
export type { Capability } from './capabilities.ts';
export type { WasmAsset, WasmResolver, WasmSettings } from './codecs/wasm.ts';
export { type Config, type WorkerSettings, configure } from './config.ts';
export type { Area, HideMode, HideSpec } from './edit/areas.ts';
export type { MarkLayout, Place } from './edit/settings.ts';
export {
  ERROR_CODES,
  type ErrorCode,
  ImgAlchemyError,
  abortError,
  isImgAlchemyError,
} from './errors.ts';
export type { MetadataChoice, MetadataKind } from './metadata/types.ts';
export type {
  Decoder,
  ImgAlchemyPlugin,
  PageDecodeOptions,
  PageDecoded,
  WorkerPlugin,
} from './plugin.ts';
export type { PixelSource } from './page/rgba.ts';
export type { NodeWorker, StartedWorker } from './runtime/types.ts';
export type { ConvertInfo, Step } from './types.ts';
export { type FormatId, detect, isFormatId } from '@imgalchemy/formats';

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
