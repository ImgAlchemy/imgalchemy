# imgalchemy

## 1.0.3

### Patch Changes

- Updated dependencies [d676e51]
  - @imgalchemy/core@1.0.3
  - @imgalchemy/heic@1.0.3
  - @imgalchemy/pdf@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [f8e6002]
- Updated dependencies [29c783b]
  - @imgalchemy/core@1.0.2
  - @imgalchemy/pdf@1.0.2
  - @imgalchemy/heic@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [1049d66]
- Updated dependencies [92604ec]
  - @imgalchemy/core@1.0.1
  - @imgalchemy/heic@1.0.1
  - @imgalchemy/pdf@1.0.1

## 1.0.0

### Major Changes

- First stable version: the API now follows semantic versioning, and changes that break it will
  come with a new major version.

### Minor Changes

- 70b0078: `imgalchemy/tools`: what the interface of an application needs to show a conversion before it is
  made (`resizedSize`, `drawWatermark`, `hideAreas`, `mayBeAnimated`), and `mergePdfs`.
- 54968f4: Works in Node.js too, in worker threads and without any native module: every format but SVG input.
  `convert()` and `decode()` also take the bytes of a file, `encode()` and watermarks take pixels as
  `{ data, width, height }`. Photos that the browser can't read by itself are now turned as their
  file says.

### Patch Changes

- Updated dependencies [ec03429]
- Updated dependencies [42145bf]
- Updated dependencies [0b6129c]
- Updated dependencies [70b0078]
- Updated dependencies [54968f4]
  - @imgalchemy/core@1.0.0
  - @imgalchemy/pdf@1.0.0
  - @imgalchemy/heic@1.0.0

## 0.1.0

### Minor Changes

- First release: converts images in the browser, from 14 formats to 8, in Web Workers.

### Patch Changes

- Updated dependencies
  - @imgalchemy/core@0.1.0
  - @imgalchemy/heic@0.1.0
  - @imgalchemy/pdf@0.1.0
