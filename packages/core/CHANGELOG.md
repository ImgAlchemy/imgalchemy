# @imgalchemy/core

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
