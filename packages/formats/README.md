# @imgalchemy/formats

What [imgalchemy](https://github.com/ImgAlchemy/imgalchemy#readme) knows of image formats: names,
extensions, MIME types, signatures, options, and the way from one to another. No dependency, works
anywhere JavaScript does.

```ts
import { FORMATS, detect, route } from '@imgalchemy/formats';

detect(firstBytes, 'IMG_0001.JPG'); // 'heic': the real format, whatever the extension
route('heic', 'jpg'); // 'wasm': on the device
route('jpg', 'jxl'); // 'server'
route('jpg', 'svg'); // null: impossible
FORMATS.webp.mime[0]; // 'image/webp'
```

## `detect(bytes, fileName?)`

Reads the first `DETECT_BYTES` bytes. HEIC, AVIF and CR3 are told apart by the brands of their
`ftyp` box. NEF, ARW and DNG start like any TIFF: the extension decides. SVG is recognized by its
root element. TGA has no signature, and is accepted on its extension only.

## `route(from, to, options?)`

- `native`: the browser's own codecs can do both ends, and no option asks for another encoder.
- `wasm`: on the device, with a codec of `@imgalchemy/core`.
- `server`: no codec light enough for a browser.
- `null`: impossible.

It is what the formats allow, not what the current browser supports.

## Adding a format

1. Add the id to `FORMAT_IDS` (`src/types.ts`).
2. Add its entry to `FORMATS` (`src/registry.ts`), and to `SIGNATURE_ORDER` (`src/detect.ts`) if it
   has a signature.
3. Add detection and routing cases to the tests.

## License

MIT
