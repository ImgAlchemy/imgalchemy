# Third-party licenses

What reaches the browser of your users with ImgAlchemy. Everything is loaded on demand, except
comlink, which comes with the first conversion. Before adding a codec, check its license and add
it here.

## `@imgalchemy/core`

The license texts are in the package, in `dist/licenses/`.

Dependencies, with their WebAssembly files also copied to `dist/wasm/`:

| Package                                                                        | Version | License    | Used for                  | Contains                                                  |
| ------------------------------------------------------------------------------ | ------- | ---------- | ------------------------- | --------------------------------------------------------- |
| [@jsquash/jpeg](https://github.com/jamsinclair/jSquash)                        | 1.6.0   | Apache-2.0 | JPEG                      | MozJPEG (IJG, BSD-3-Clause, Zlib)                         |
| [@jsquash/png](https://github.com/jamsinclair/jSquash)                         | 3.1.1   | Apache-2.0 | PNG                       | image-rs `png` (MIT or Apache-2.0)                        |
| [@jsquash/oxipng](https://github.com/jamsinclair/jSquash)                      | 2.3.0   | Apache-2.0 | Smaller PNG               | OxiPNG (MIT)                                              |
| [@jsquash/webp](https://github.com/jamsinclair/jSquash)                        | 1.5.0   | Apache-2.0 | WebP                      | libwebp (BSD-3-Clause)                                    |
| [@jsquash/avif](https://github.com/jamsinclair/jSquash)                        | 2.1.1   | Apache-2.0 | AVIF                      | libavif, libaom (BSD-2-Clause)                            |
| [@jsquash/jxl](https://github.com/jamsinclair/jSquash)                         | 1.3.0   | Apache-2.0 | JPEG XL input             | libjxl (BSD-3-Clause), Brotli (MIT), Highway (Apache-2.0) |
| [comlink](https://github.com/GoogleChromeLabs/comlink)                         | 4.4.2   | Apache-2.0 | Messages with the workers |                                                           |
| [wasm-feature-detect](https://github.com/GoogleChromeLabs/wasm-feature-detect) | 1.10.1  | Apache-2.0 | WebAssembly features      |                                                           |

This software is based in part on the work of the Independent JPEG Group.

Written into the files of the package:

| Package                                              | Version       | License      | Used for                        |
| ---------------------------------------------------- | ------------- | ------------ | ------------------------------- |
| [utif2](https://github.com/photopea/UTIF.js)         | 4.1.0         | MIT          | TIFF input                      |
| [ag-psd](https://github.com/Agamnentzar/ag-psd)      | 34.2.8        | MIT          | PSD input                       |
| [gifenc](https://github.com/mattdesl/gifenc)         | 1.0.3         | MIT          | GIF output                      |
| [pako](https://github.com/nodeca/pako)               | 1.0.11, 2.1.0 | MIT and Zlib | Compressed data in TIFF and PSD |
| [base64-js](https://github.com/beatgammit/base64-js) | 1.5.1         | MIT          | Used by ag-psd                  |

RAW previews, BMP, ICO and PDF output, animations and metadata are ImgAlchemy's own code.

## `@imgalchemy/heic`

| Package                                                        | Version | License      | Used for   | Contains                     |
| -------------------------------------------------------------- | ------- | ------------ | ---------- | ---------------------------- |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) | 1.23.7  | **LGPL-3.0** | HEIC input | libheif, libde265 (LGPL-3.0) |

It is a dependency, used unmodified, in a file of its own that is loaded with the first HEIC
image: it can be replaced by another build of the same library. Sources:
[libheif](https://github.com/strukturag/libheif), [libde265](https://github.com/strukturag/libde265).
It only decodes HEVC, a patented format in some countries. Nothing in ImgAlchemy encodes it.

## `@imgalchemy/pdf`

| Package                                                            | Version | License | Used for  | Contains                             |
| ------------------------------------------------------------------ | ------- | ------- | --------- | ------------------------------------ |
| [@pdfbastion/core](https://www.npmjs.com/package/@pdfbastion/core) | 1.2.1   | MIT     | PDF input | PDFium (BSD-3-Clause and Apache-2.0) |

## `@imgalchemy/cdn`

Contains all of the above in its own files. The license texts are in the package:
`dist/THIRD_PARTY_LICENSES.md`, made with each build, and `dist/licenses/`.

## Left out on purpose

- Encoders of HEVC (x265 is GPL-2.0) and gifsicle (GPL-2.0).
- The JPEG XL encoder: too heavy for a page.
