# API reference

Everything that `imgalchemy` exports, with its options and their defaults. The
[README](../README.md) shows how to install and set up the library; this page is for looking
something up. `@imgalchemy/core` exports the same, without the `heic` and `pdf` plugins.

- [Functions](#functions): `convert`, `decode`, `encode`, `canConvert`, `createConverter`,
  `configure`, `detect`, `isFormatId`, `outputName`
- [Options](#options): conversion, output formats, metadata
- [Results](#results)
- [Errors](#errors)
- [Formats](#formats)
- [Plugins and workers](#plugins-and-workers)
- [`imgalchemy/tools`](#imgalchemytools)

## Functions

### `convert(file, to, options?)`

```ts
convert(file: Blob | ArrayBuffer | Uint8Array, to: FormatId, options?: ConvertOptions):
  Promise<ConvertResult>
```

Converts an image file. The input format is found from the file's first bytes, not from its name
(`options.from` skips that). Rejects with an [`ImgAlchemyError`](#errors), or with an `AbortError`
when `options.signal` is aborted.

### `decode(file, options?)`

```ts
decode(file: Blob | ArrayBuffer | Uint8Array, options?: DecodeOptions): Promise<DecodeResult>
```

The pixels of an image file, in RGBA and in sRGB, turned as the file says. Animations: the first
frame.

| Option    | Type          | Default | Meaning                                       |
| --------- | ------------- | ------- | --------------------------------------------- |
| `maxSide` | `number`      |         | Shrinks the picture so that no side is longer |
| `page`    | `number`      | `1`     | Page of a PDF or TIFF file                    |
| `from`    | `FormatId`    |         | Format of the file, when it is already known  |
| `signal`  | `AbortSignal` |         | Cancels                                       |

### `encode(source, format, options?)`

```ts
encode(source: EncodeSource, format: FormatId, options?: EncodeOptions & { signal?: AbortSignal }):
  Promise<Blob>
```

An image file from pixels. `source` is an `ImageData`, any `{ data, width, height }` object in
RGBA, an `ImageBitmap`, an `HTMLCanvasElement` or an `OffscreenCanvas`. In Node.js, pixels only.
Options: [output formats](#output-formats).

### `canConvert(from, to, options?)`

```ts
canConvert(from: FormatId, to: FormatId, options?: { bitDepth?: 8 | 10 }): Capability
```

Whether a pair of formats can be converted here, without reading a file:

| Value            | Meaning                                                              |
| ---------------- | -------------------------------------------------------------------- |
| `true`           | Yes                                                                  |
| `'needs-plugin'` | With `@imgalchemy/heic` or `@imgalchemy/pdf` (`imgalchemy` has both) |
| `'needs-server'` | Not in a browser: no codec light enough (TIFF or JPEG XL output…)    |
| `false`          | Nowhere (SVG output, or SVG input in Node.js)                        |

### `createConverter(options?)`

```ts
createConverter(options?: ConverterOptions): Converter
```

A converter of its own, with its own workers and plugins. `convert`, `decode`, `encode` and
`canConvert` above use one that is shared by the page. A converter has the same four functions,
plus `destroy()`, which stops its workers (it starts new ones if it is used again).

| Option       | Type                                           | Default  | Meaning                                                      |
| ------------ | ---------------------------------------------- | -------- | ------------------------------------------------------------ |
| `workers`    | `'auto' \| number \| WorkerSettings`           | `'auto'` | Workers at the same time; `0` converts on the page           |
| `worker`     | `() => Worker`                                 | built in | Starts a worker of yours that calls `serve()`                |
| `plugins`    | `ImgAlchemyPlugin[]`                           | `[]`     | `heic()`, `pdf()`; `imgalchemy` adds both                    |
| `assetsBase` | `string`                                       | package  | Folder or CDN serving the `.wasm` files                      |
| `wasm`       | `{ baseUrl?: string; resolve?: (asset) => … }` | package  | Where the `.wasm` files are: `resolve` first, then `baseUrl` |

`WorkerSettings`: `{ max?: 'auto' | number; idleTimeoutMs?: number }`. `auto` is one less than
the processor's cores, 4 at most; an unused worker stops after `idleTimeoutMs` (30 seconds).

### `configure(config)`

```ts
configure({ workers?: WorkerSettings, wasm?: WasmSettings }): void
```

The same settings for every converter that doesn't have its own. Call it before the first
conversion: workers that have started keep what they had.

### `detect(bytes, fileName?)`

```ts
detect(bytes: Uint8Array, fileName?: string): FormatId | null
```

The format of a file from its first bytes (4100 are enough). The name only helps for TGA, which
has no signature, and for RAW files that look like TIFF (NEF, ARW, DNG).

### `isFormatId(value)` and `outputName(name, format)`

`isFormatId('webp')` is `true`. `outputName('photo.heic', 'webp')` gives `'photo.webp'`.

## Options

### Conversion

`ConvertOptions` has every [output format option](#output-formats), and:

| Option       | Type                                                     | Default    | Meaning                                                  |
| ------------ | -------------------------------------------------------- | ---------- | -------------------------------------------------------- |
| `transform`  | `{ rotate?, flip?, crop? }`                              |            | Done first, on the original picture                      |
| `resize`     | `{ width?, height?, fit?, withoutEnlargement? }`         |            | After `transform`                                        |
| `hide`       | `{ areas, mode?, strength? }`                            |            | Blurs, pixelates or covers parts of the picture          |
| `watermark`  | `{ image, place?, size?, margin?, opacity?, rotation? }` |            | Draws a text or a logo over the picture                  |
| `metadata`   | `'none' \| 'keep-safe' \| 'all' \| { keep, location }`   | `'none'`   | See [metadata](#metadata)                                |
| `page`       | `number`                                                 | `1`        | Page of a PDF or TIFF input                              |
| `loop`       | `'source' \| 'forever' \| number`                        | `'source'` | Animated output                                          |
| `speed`      | `number`                                                 | `1`        | Animated output, 0.5 to 2                                |
| `dropFrames` | `boolean`                                                | `false`    | Animated output: keeps one frame out of two              |
| `from`       | `FormatId`                                               |            | Format of the input, when it is already known            |
| `signal`     | `AbortSignal`                                            |            | Cancels: rejects with an `AbortError` and stops the work |
| `onProgress` | `(step) => void`                                         |            | `'read'`, `'decode'`, `'edit'`, `'encode'`, `'metadata'` |

- `transform.rotate`: `0`, `90`, `180` or `270`, clockwise. `transform.flip`: `'horizontal'`,
  `'vertical'` or `'both'`. `transform.crop`: `{ x, y, width, height }`, in pixels of the picture
  once turned and flipped.
- `resize.fit`: `'inside'` (default: the whole picture in the box), `'cover'` (fills the box,
  cropped in the middle) or `'fill'` (stretched). With one side only, the other follows.
  `withoutEnlargement` leaves smaller pictures as they are.
- `hide.areas`: `{ x, y, width, height }` as fractions of the picture (0 to 1). `mode`: `'blur'`
  (default), `'pixelate'` or `'cover'` (black: nothing of the original is left). `strength`: 1 to
  100, default 60.
- `watermark.image`: anything `encode()` takes; it is copied, so the same one can serve again.
  `place`: `'topLeft'`, `'top'`, `'topRight'`, `'left'`, `'center'`, `'right'`, `'bottomLeft'`,
  `'bottom'`, `'bottomRight'` (default) or `'tiled'`. `size`: width of the mark in % of the
  picture's width (default 30). `margin`: % of the short side (default 3). `opacity`: 1 to 100
  (default 60). `rotation`: degrees, clockwise (default 0).

### Output formats

Each option applies to the formats named; the others ignore it.

| Option        | Formats               | Default                         | Meaning                                           |
| ------------- | --------------------- | ------------------------------- | ------------------------------------------------- |
| `quality`     | JPEG, WebP, AVIF      | 82 (JPEG), 80 (WebP), 60 (AVIF) | 1 to 100                                          |
| `maxBytes`    | JPEG, WebP, AVIF, GIF |                                 | Largest file: lowers the quality, or the colors   |
| `lossless`    | WebP                  | `false`                         |                                                   |
| `effort`      | WebP, AVIF            | 4                               | Slower and smaller: WebP 0–6, AVIF 0–9            |
| `bitDepth`    | AVIF                  | 8                               | 10 bits needs a server                            |
| `progressive` | JPEG                  | `true`                          | With MozJPEG: smaller, slower                     |
| `optimize`    | PNG                   | `false`                         | Smaller file with OxiPNG, same pixels             |
| `background`  | JPEG, BMP, PDF        | `'#ffffff'`                     | Behind transparent pixels                         |
| `colors`      | GIF                   | 256                             | 2 to 256                                          |
| `dithering`   | GIF                   | `true`                          |                                                   |
| `sizes`       | ICO                   | `[16, 32, 48, 256]`             | Pictures in the icon, 256 at most                 |
| `pageSize`    | PDF                   | `'fit'`                         | `'fit'` (size of the picture), `'a4'`, `'letter'` |
| `margin`      | PDF                   | 0                               | In millimeters                                    |

When `maxBytes` can't be reached, the file is the smallest that could be made and
`info.targetMissed` is `true`. A WebP asked `lossless` is then made lossy.

### Metadata

By default, **nothing** is kept: not the date, not the camera, not the place where a photo was
taken.

| Value                               | Kept                                                      |
| ----------------------------------- | --------------------------------------------------------- |
| `'none'`                            | Nothing                                                   |
| `'keep-safe'`                       | Date and orientation                                      |
| `'all'`                             | Everything the output can hold, **GPS position included** |
| `{ keep: 'all', location: false }`  | Everything but the position                               |
| `{ keep: 'date', location: false }` | Same as `'keep-safe'`                                     |

`info.kept` lists what the output really has: `'date'`, `'camera'`, `'text'`, `'location'`.

## Results

`convert()` gives a `ConvertResult`:

| Field    | Type          | Meaning                        |
| -------- | ------------- | ------------------------------ |
| `blob`   | `Blob`        | The file, with its MIME type   |
| `format` | `FormatId`    | `to`                           |
| `mime`   | `string`      | `'image/webp'`…                |
| `width`  | `number`      | Size of the output, in pixels  |
| `height` | `number`      |                                |
| `info`   | `ConvertInfo` | What isn't visible in the file |

`ConvertInfo`, every field optional:

| Field            | Meaning                                                             |
| ---------------- | ------------------------------------------------------------------- |
| `pages`          | Pages in the input (TIFF, PDF): one was converted                   |
| `frames`         | Frames of an animated input whose first frame only was converted    |
| `animatedFrames` | Frames of the output, when it is animated too                       |
| `preview`        | RAW: size of the camera's JPEG preview, which is what was converted |
| `targetMissed`   | `maxBytes` couldn't be reached                                      |
| `kept`           | With `metadata`: what the output has (empty: the input had none)    |

`decode()` gives `{ pixels, format, width, height, info }`: `pixels` is an `ImageData` (in
Node.js, an object of the same shape), `format` the format of the file, `info` its `pages` and
`preview`.

## Errors

The library throws `ImgAlchemyError` only, except the standard `AbortError` (a `DOMException`)
of a cancelled conversion. `isImgAlchemyError(error, code?)` recognizes them, also when they come
from another copy of the package. `ERROR_CODES` lists the codes:

| Code                  | When                                                                    |
| --------------------- | ----------------------------------------------------------------------- |
| `CORRUPT_FILE`        | The file is damaged, or its content doesn't match its format            |
| `UNSUPPORTED_PAIR`    | Unknown input, or a pair of formats that can't be converted             |
| `TOO_MANY_PIXELS`     | Too large for the device, or for the output format (WebP: 16383 a side) |
| `ANIMATION_TOO_LARGE` | Too many frames for their size                                          |
| `NO_COMPOSITE`        | PSD saved without its flattened image ("Maximize compatibility" off)    |
| `COLOR_MODE`          | PSD in Lab, duotone or multichannel                                     |
| `NO_PREVIEW`          | RAW file without a JPEG preview inside                                  |
| `NEEDS_PLUGIN`        | HEIC or PDF input without its plugin                                    |
| `NEEDS_SERVER`        | Only a server can do it                                                 |
| `INVALID_ARGUMENT`    | A wrong option or argument (unknown format, page out of range…)         |
| `INTERNAL`            | Anything else; `cause` has the original error                           |

## Formats

`FormatId` is one of `jpg`, `png`, `webp`, `avif`, `gif`, `bmp`, `ico`, `tiff`, `heic`, `psd`,
`raw`, `svg`, `pdf`, `jxl`, `tga`.

| Format                                        | Read     | Written | Notes                                                       |
| --------------------------------------------- | -------- | ------- | ----------------------------------------------------------- |
| JPEG                                          | yes      | yes     | CMYK files through their own profile                        |
| PNG, APNG                                     | yes      | yes     | Animations kept to GIF, WebP and APNG                       |
| WebP                                          | yes      | yes     | Animations too                                              |
| AVIF                                          | yes      | yes     | 8 bits; 10 bits needs a server. Animations: the first frame |
| GIF                                           | yes      | yes     | Animations too                                              |
| BMP, ICO                                      | yes      | yes     |                                                             |
| TIFF                                          | yes      | server  | Pages: `page`. CMYK, except compressed as JPEG              |
| HEIC, HEIF                                    | plugin   | no      | `@imgalchemy/heic`                                          |
| PSD                                           | yes      | no      | The flattened image                                         |
| RAW (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2…) | yes      | no      | The camera's JPEG preview                                   |
| SVG                                           | browsers | no      | Drawn by the browser; not in Node.js                        |
| PDF                                           | plugin   | yes     | Input: `@imgalchemy/pdf`, one page at a time                |
| JPEG XL                                       | yes      | server  | Animations: the first frame                                 |
| TGA                                           | server   | server  |                                                             |

Every output is in sRGB: photos in Display P3 or Adobe RGB, and JPEG and TIFF files in CMYK, are converted.

## Plugins and workers

A plugin reads formats that the core doesn't: `heic()` and `pdf({ dpi? })` (`dpi` 144 by
default). `imgalchemy` has both. With `@imgalchemy/core`, give them to `createConverter()`, and
give the worker part of `heic` to `serve()` in a worker file of yours:

```ts
// worker.ts
import { serve } from '@imgalchemy/core/worker';
import { heic } from '@imgalchemy/heic/worker';

serve({ plugins: [heic] });
```

`serve({ plugins })` answers the converter's jobs in a worker. A plugin is an
`ImgAlchemyPlugin`: `{ name, decodes, page?, worker? }`; its worker part is a `WorkerPlugin`:
`{ name, decoders }`, where a decoder takes the file's bytes and `{ maxPixels }` and gives
`{ data, width, height }` in RGBA.

The `.wasm` files are found next to the package's code. To serve them yourself, copy
`@imgalchemy/core/dist/wasm/` and set `wasm.baseUrl`, or give their address or bytes one by one
with `wasm.resolve(asset)`.

## `imgalchemy/tools`

For the interface of an application: what a conversion will do, computed or drawn on the page,
without converting. About 4 kB, no codec.

| Export                                            | Gives                                                          |
| ------------------------------------------------- | -------------------------------------------------------------- |
| `resizedSize(width, height, resize)`              | The size that `resize` will give: `{ width, height }`          |
| `drawWatermark(ctx, width, height, mark, layout)` | Draws the mark as `watermark` places it                        |
| `hideAreas(pixels, areas, { mode, strength })`    | Hides the areas as `hide` does, in place, and gives the pixels |
| `mayBeAnimated(bytes, format)`                    | Whether a GIF, WebP or PNG file has several frames             |
| `mergePdfs(files)`                                | One PDF from several that `convert()` made, or `null`          |
| `DEFAULT_MARK`, `DEFAULT_HIDE`, `PLACES`          | The defaults of `watermark` and `hide`, and the places         |
