/** Errors of the library. Messages are English and meant for developers: translate by `code`. */

/** Stable error codes: adding one is a minor change, removing or renaming one is breaking. */
export const ERROR_CODES = [
  /** The file is damaged, or its content doesn't match its format. */
  'CORRUPT_FILE',
  /** Unknown input, or a pair of formats that can't be converted anywhere. */
  'UNSUPPORTED_PAIR',
  /** For a browser, or for the output format: a WebP image has 16383 pixels a side at most. */
  'TOO_MANY_PIXELS',
  /** Too many frames for their size. */
  'ANIMATION_TOO_LARGE',
  /** PSD saved without its flattened image ("Maximize compatibility" off). */
  'NO_COMPOSITE',
  /** PSD in a color mode that isn't read (Lab, duotone, multichannel). */
  'COLOR_MODE',
  /** RAW file without a built-in JPEG preview. */
  'NO_PREVIEW',
  /** A plugin reads or writes this format (HEIC: `@imgalchemy/heic`, PDF: `@imgalchemy/pdf`). */
  'NEEDS_PLUGIN',
  /** No codec light enough for a browser: only a server can do it. */
  'NEEDS_SERVER',
  /** An option or an argument is wrong (unknown format, page out of range…). */
  'INVALID_ARGUMENT',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** The only error the library throws, except the standard `AbortError` when cancelled. */
export class ImgAlchemyError extends Error {
  override readonly name = 'ImgAlchemyError';

  constructor(
    readonly code: ErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** Also recognizes errors from another copy of the package, where `instanceof` fails. */
export function isImgAlchemyError(error: unknown, code?: ErrorCode): error is ImgAlchemyError {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code: found } = error as { name?: unknown; code?: unknown };
  return (
    name === 'ImgAlchemyError' &&
    (ERROR_CODES as readonly unknown[]).includes(found) &&
    (code === undefined || found === code)
  );
}

export const abortError = (): DOMException =>
  new DOMException('The conversion was cancelled.', 'AbortError');

/** An error as plain data: only the message of an `Error` survives the way out of a worker. */
export interface ErrorData {
  code: ErrorCode;
  message: string;
}

export function toErrorData(error: unknown): ErrorData {
  if (isImgAlchemyError(error)) return { code: error.code, message: error.message };
  return { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) };
}
