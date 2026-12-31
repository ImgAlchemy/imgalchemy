# @imgalchemy/core

## 1.0.3

### Patch Changes

- d676e51: SVG files that don't give both their width and their height are no longer converted to an empty
  picture in Chrome. Those with only a `viewBox` are drawn with a longer side of 1024 pixels, in every
  browser.
- @imgalchemy/formats@1.0.3

## 1.0.2

### Patch Changes

- f8e6002: TIFF files in CMYK are read in every browser and in Node.js, where only Safari could, and their
  colors go through their own profile, as for JPEG files. Those compressed as JPEG
  inside are still read by Safari only.
- 29c783b: Update ag-psd to 34.2.10 (PSD files) and `@pdfbastion/core` to 1.3.0 (PDF pages).
- @imgalchemy/formats@1.0.2

## 1.0.1

### Patch Changes

- 1049d66: A TIFF file cut short is refused with `CORRUPT_FILE`, where a missing page could come out black, or
  not be counted, without an error. In Safari, asking for the second page of a file that only Safari
  can read no longer gives the first one, and `info.pages` says how many there are.
- 92604ec: TIFF files come out the right way up when they are stored turned, as some scanners do. Those that keep
  each color in a plane of its own have the right colors, where they came out garbled without an error.
- @imgalchemy/formats@1.0.1

## 1.0.0

### Minor Changes

- 0b6129c: Photos in Display P3 or Adobe RGB keep their colors in every browser and in Node.js, HEIC, TIFF and
  PSD files included: they are converted to sRGB instead of being read as if they were.
- 70b0078: `imgalchemy/tools`: what the interface of an application needs to show a conversion before it is
  made (`resizedSize`, `drawWatermark`, `hideAreas`, `mayBeAnimated`), and `mergePdfs`.
- 54968f4: Works in Node.js too, in worker threads and without any native module: every format but SVG input.
  `convert()` and `decode()` also take the bytes of a file, `encode()` and watermarks take pixels as
  `{ data, width, height }`. Photos that the browser can't read by itself are now turned as their
  file says.

### Patch Changes

- ec03429: An image with a side too long for its output format (16383 pixels for WebP) is refused with
  `TOO_MANY_PIXELS` and an explanation, instead of `INTERNAL`.
- 42145bf: JPEG files made for printing (CMYK) get the colors of their profile in every browser and in Node.js,
  where they could not be read before. HEIC photos look the same in Safari as elsewhere (Safari drew in
  the HDR gain map of recent iPhones), and those whose turn is only in their EXIF come out upright.
- @imgalchemy/formats@1.0.0

## 0.1.0

### Minor Changes

- First release: converts images in the browser, from 14 formats to 8, in Web Workers.

### Patch Changes

- Updated dependencies
  - @imgalchemy/formats@0.1.0
