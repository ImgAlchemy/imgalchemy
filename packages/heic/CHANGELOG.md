# @imgalchemy/heic

## 1.0.3

### Patch Changes

- Updated dependencies [d676e51]
  - @imgalchemy/core@1.0.3

## 1.0.2

### Patch Changes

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

- 42145bf: JPEG files made for printing (CMYK) get the colors of their profile in every browser and in Node.js,
  where they could not be read before. HEIC photos look the same in Safari as elsewhere (Safari drew in
  the HDR gain map of recent iPhones), and those whose turn is only in their EXIF come out upright.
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
