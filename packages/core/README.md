# @imgalchemy/core

The engine of [imgalchemy](https://github.com/ImgAlchemy/imgalchemy#readme): converts images in the
browser, in Web Workers, and in Node.js, in worker threads. Everything but HEIC and PDF input, which are the plugins
[`@imgalchemy/heic`](https://www.npmjs.com/package/@imgalchemy/heic) and
[`@imgalchemy/pdf`](https://www.npmjs.com/package/@imgalchemy/pdf).

```bash
npm install @imgalchemy/core
```

```ts
import { convert, decode, encode } from '@imgalchemy/core';

const { blob } = await convert(file, 'webp', { quality: 80 });
const { pixels } = await decode(file, { maxSide: 1024 });
const avif = await encode(canvas, 'avif');
```

To have everything ready to use, install `imgalchemy` instead: it has the same functions.

- `@imgalchemy/core/worker`: `serve({ plugins })`, for a worker of your own.
- `@imgalchemy/core/wasm/*`: the WebAssembly files, to serve them yourself with `wasm.baseUrl`.

[Documentation](https://github.com/ImgAlchemy/imgalchemy#readme)

## License

MIT. The licenses of the codecs are in `dist/licenses/`.
