# ImgAlchemy

Convert images with one function, in the browser and in Node.js. No server, no upload.

- **Reads** JPEG, PNG, WebP, AVIF, GIF, JPEG XL, HEIC, SVG, BMP, ICO, TIFF, PSD, camera RAW and PDF
- **Writes** JPEG, PNG, WebP, AVIF, GIF, BMP, ICO and PDF
- Resizes, turns, crops, hides areas, adds a watermark, aims at a file size
- Keeps animations between GIF, WebP and PNG
- Removes metadata, the GPS position included, unless you ask to keep it
- Works in Web Workers: the page stays responsive
- About 8 kB on your page. Each codec is downloaded the first time a file needs it.

```bash
npm install imgalchemy
```

```ts
import { convert } from 'imgalchemy';

const { blob, width, height } = await convert(file, 'webp', { quality: 80 });
```

`file` is a `File`, a `Blob`, or the bytes of a file. Its format is detected from its content, not from its name.

## Set up your bundler

The library is made of ES modules only, and finds its workers and `.wasm` files with
`new URL('…', import.meta.url)`, which current bundlers understand.

With **Vite**, add the plugin. Without it, the development server moves the packages away from the
files that they load:

```ts
// vite.config.ts
import imgalchemy from 'imgalchemy/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [imgalchemy()] });
```

With **Next.js** and Turbopack, there is nothing to set. Call the library from a client component.

**Without a bundler**, load it from a CDN, with the exact version in the address:

```html
<script type="module">
  import { convert } from 'https://cdn.jsdelivr.net/npm/@imgalchemy/cdn@1.0.0/dist/index.js';
</script>
```

[`examples/`](examples) has a complete project for each: [Vite](examples/vite),
[Next.js](examples/next), [CDN](examples/cdn) and [Node.js](examples/node). They are built and tested with every change.

## Node.js

The same functions, in worker threads, with WebAssembly codecs only: no native module to compile
or to download. Node.js 22.12 or later.

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { convert } from 'imgalchemy';

const { blob } = await convert(await readFile('photo.heic'), 'webp');
await writeFile('photo.webp', blob.stream());
```

- SVG files are not read: they need a browser to draw them.
- Pixels, for `encode()` and watermarks, are `{ data, width, height }` objects in RGBA.
- If your server code goes through a bundler, leave the library out of it. With Next.js:
  `serverExternalPackages: ['imgalchemy', '@imgalchemy/core']`.

## Usage

### Options

```ts
await convert(file, 'jpg', {
  quality: 82,
  maxBytes: 500_000, // lowers the quality until the file fits
  background: '#ffffff', // behind transparent pixels

  // Done first, in pixels of the original picture
  transform: { rotate: 90, flip: 'horizontal', crop: { x: 0, y: 0, width: 800, height: 600 } },
  resize: { width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true },

  // Places are fractions of the picture (0 to 1)
  hide: { areas: [{ x: 0.4, y: 0.2, width: 0.1, height: 0.1 }], mode: 'pixelate' },
  watermark: { image: logoCanvas, place: 'bottomRight', size: 20, opacity: 60 },

  metadata: 'none', // 'none' (default), 'keep-safe' (date and orientation) or 'all'

  signal: controller.signal, // cancels: rejects with an AbortError
  onProgress: (step) => console.log(step), // 'read', 'decode', 'edit', 'encode', 'metadata'
});
```

Some formats have their own: `lossless` and `effort` (WebP), `effort` (AVIF), `progressive`
(JPEG), `optimize` (PNG), `colors` and `dithering` (GIF), `sizes` (ICO), `pageSize` and `margin`
(PDF), `loop`, `speed` and `dropFrames` (animations), `page` (PDF and TIFF input). Your editor
shows them with their documentation, and the [API reference](docs/api.md) lists them all with
their defaults.

To hide something for good, use `mode: 'cover'`: what is blurred or pixelated can sometimes be
guessed.

### Result

`convert()` gives `{ blob, format, mime, width, height, info }`. `info` says what isn't visible:
pages in the file, animated frames kept, metadata kept, whether `maxBytes` was missed. To name the
file:

```ts
import { outputName } from 'imgalchemy';

outputName('photo.heic', 'webp'); // 'photo.webp'
```

### Colors

Everything comes out in sRGB. Photos in Display P3 (iPhones and others) or Adobe RGB are converted; colors
that sRGB can't show become the closest ones. JPEG files made for printing (CMYK) go through their
own profile, with the same result in every browser and in Node.js; without a profile, they get the
plain formula that Chrome and Firefox use. In PSD and TIFF files, profiles made for printers are
ignored.

### Pixels

```ts
import { decode, encode } from 'imgalchemy';

const { pixels } = await decode(file, { maxSide: 1024 }); // ImageData, from any input format
const blob = await encode(canvas, 'avif', { quality: 60 }); // pixels, ImageBitmap or canvas
```

### Previews

`imgalchemy/tools` is for the interface of an application: it draws and computes on the page what
a conversion will do, without converting. About 4 kB, no codec.

```ts
import { drawWatermark, hideAreas, mayBeAnimated, mergePdfs, resizedSize } from 'imgalchemy/tools';

resizedSize(4032, 3024, { width: 1200 }); // { width: 1200, height: 900 }
drawWatermark(ctx, canvas.width, canvas.height, logo, layout); // as `watermark` places it
hideAreas(imageData, areas, { mode: 'blur', strength: 60 }); // changes the pixels in place
mergePdfs([first, second]); // one PDF from several that `convert()` made
```

### What can be converted

```ts
import { canConvert, detect } from 'imgalchemy';

canConvert('heic', 'jpg'); // true
canConvert('jpg', 'jxl'); // 'needs-server': no encoder light enough for a browser
canConvert('jpg', 'svg'); // false
```

### Errors

Every error is an `ImgAlchemyError` with a stable `code`, except the `AbortError` of a cancelled
conversion.

```ts
import { isImgAlchemyError } from 'imgalchemy';

try {
  await convert(file, 'png');
} catch (error) {
  if (isImgAlchemyError(error, 'CORRUPT_FILE')) showDamagedFile();
}
```

| Code                  | Meaning                                                        |
| --------------------- | -------------------------------------------------------------- |
| `CORRUPT_FILE`        | The file is damaged                                            |
| `UNSUPPORTED_PAIR`    | Unknown file, or no way between these formats                  |
| `TOO_MANY_PIXELS`     | The image is too large, in all or for the output format        |
| `ANIMATION_TOO_LARGE` | Too many frames for their size                                 |
| `NO_COMPOSITE`        | PSD saved without its flattened image                          |
| `COLOR_MODE`          | PSD in a color mode that isn't read (Lab, duotone…)            |
| `NO_PREVIEW`          | RAW file without a built-in preview                            |
| `NEEDS_PLUGIN`        | `@imgalchemy/heic` or `@imgalchemy/pdf` is missing             |
| `NEEDS_SERVER`        | Only a server can do it (JPEG XL or TIFF output, 10-bit AVIF…) |
| `INVALID_ARGUMENT`    | An option is wrong                                             |
| `INTERNAL`            | Anything else, with its `cause`                                |

### Workers and `.wasm` files

```ts
import { configure, createConverter } from 'imgalchemy';

// For the whole page, before the first conversion
configure({
  workers: { max: 2, idleTimeoutMs: 10_000 }, // default: cores - 1, 4 at most, 30 seconds
  wasm: { baseUrl: '/codecs/' }, // files copied from @imgalchemy/core/dist/wasm
});

// Or apart from the rest
const converter = createConverter({ workers: 1 });
await converter.convert(file, 'webp');
converter.destroy();
```

`workers: { max: 0 }` converts on the page. This is also what happens, with a warning in the
console, where workers can't start.

With a content security policy, allow `script-src 'wasm-unsafe-eval'` and `worker-src 'self'`.

## Packages

| Package                                   | Content                                                        |
| ----------------------------------------- | -------------------------------------------------------------- |
| [`imgalchemy`](packages/imgalchemy)       | Everything, ready to use                                       |
| [`@imgalchemy/core`](packages/core)       | The engine, without HEIC and PDF input                         |
| [`@imgalchemy/heic`](packages/heic)       | Plugin: reads HEIC in every browser (libheif, **LGPL-3.0**)    |
| [`@imgalchemy/pdf`](packages/pdf)         | Plugin: reads PDF pages (PDFium, through PDF Bastion)          |
| [`@imgalchemy/formats`](packages/formats) | What is known of each format, and detection. No other code.    |
| [`@imgalchemy/cdn`](packages/cdn)         | `imgalchemy` in ready-made files, for a page without a bundler |

With `@imgalchemy/core`, you choose the plugins. The ones that run in a worker, such as HEIC, need
a worker file of yours:

```ts
// worker.ts
import { serve } from '@imgalchemy/core/worker';
import { heic } from '@imgalchemy/heic/worker';

serve({ plugins: [heic] });
```

```ts
import { createConverter } from '@imgalchemy/core';
import { heic } from '@imgalchemy/heic';

const converter = createConverter({
  plugins: [heic()],
  worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
});
```

## Limits

- **RAW**: gives the JPEG preview that the camera put in the file, not a development of the sensor
  data.
- **PSD**: gives the flattened image. **JPEG XL** and **AVIF** animations: the first frame.
- Tested in Chromium, Firefox, WebKit and Node.js 24.
- Versions follow semantic versioning: a change that breaks the API comes with a new major version.
  Changes are in the [changelog](packages/imgalchemy/CHANGELOG.md).

## License

[MIT](LICENSE). The codecs have their own licenses, all listed in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). One of them matters if you redistribute your
application: `@imgalchemy/heic`, which `imgalchemy` includes, uses **libheif under LGPL-3.0**. It
stays in a file of its own, unmodified and loaded only for HEIC files. To do without it, use
`@imgalchemy/core`.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)
