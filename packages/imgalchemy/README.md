# imgalchemy

Convert images in the browser with one function. No server, no upload.

```bash
npm install imgalchemy
```

```ts
import { convert } from 'imgalchemy';

const { blob } = await convert(file, 'webp', { quality: 80 });
```

- **Reads** JPEG, PNG, WebP, AVIF, GIF, JPEG XL, HEIC, SVG, BMP, ICO, TIFF, PSD, camera RAW, PDF
- **Writes** JPEG, PNG, WebP, AVIF, GIF, BMP, ICO, PDF
- Works in Web Workers. About 7 kB on your page; codecs are downloaded when a file needs them.

With Vite, add the plugin to `vite.config.ts`:

```ts
import imgalchemy from 'imgalchemy/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [imgalchemy()] });
```

[Documentation](https://github.com/ImgAlchemy/imgalchemy#readme)

## License

MIT. This package includes `@imgalchemy/heic`, which uses libheif under **LGPL-3.0**, unmodified
and in a file of its own. To do without it, use `@imgalchemy/core`. See the
[third-party licenses](https://github.com/ImgAlchemy/imgalchemy/blob/main/THIRD_PARTY_LICENSES.md).
