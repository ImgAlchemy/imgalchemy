# @imgalchemy/pdf

## 1.0.3

### Patch Changes

- Updated dependencies [d676e51]
  - @imgalchemy/core@1.0.3

## 1.0.2

### Patch Changes

- 29c783b: Update ag-psd to 34.2.10 (PSD files) and `@pdfbastion/core` to 1.3.0 (PDF pages).
- Updated dependencies [f8e6002]
- Updated dependencies [29c783b]
  - @imgalchemy/core@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [1049d66]
- Updated dependencies [92604ec]
  - @imgalchemy/core@1.0.1

## 1.0.0

### Minor Changes

- 54968f4: Works in Node.js too, in worker threads and without any native module: every format but SVG input.
  `convert()` and `decode()` also take the bytes of a file, `encode()` and watermarks take pixels as
  `{ data, width, height }`. Photos that the browser can't read by itself are now turned as their
  file says.

### Patch Changes

- ec03429: An image with a side too long for its output format (16383 pixels for WebP) is refused with
  `TOO_MANY_PIXELS` and an explanation, instead of `INTERNAL`.
- Updated dependencies [ec03429]
- Updated dependencies [42145bf]
- Updated dependencies [0b6129c]
- Updated dependencies [70b0078]
- Updated dependencies [54968f4]
  - @imgalchemy/core@1.0.0

## 0.1.0

### Minor Changes

- First release: converts images in the browser, from 14 formats to 8, in Web Workers.

### Patch Changes

- Updated dependencies
  - @imgalchemy/core@0.1.0
