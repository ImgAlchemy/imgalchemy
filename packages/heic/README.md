# @imgalchemy/heic

Reads HEIC and HEIF images in every browser and in Node.js, for
[`@imgalchemy/core`](https://github.com/ImgAlchemy/imgalchemy#readme). The `imgalchemy` package
already has it.

```bash
npm install @imgalchemy/core @imgalchemy/heic
```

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
const { blob } = await converter.convert(file, 'jpg');
```

In Node.js the worker is a `Worker` from `node:worker_threads`, on a JavaScript file. To do without
a worker, on the main thread: `createConverter({ plugins: [heic()], workers: 0 })`.

The decoder (about 720 kB compressed) is downloaded with the first HEIC image. Safari reads HEIC by
itself, but it draws in the HDR gain map of recent iPhones, which makes their photos brighter than
anywhere else: with this plugin, Safari uses the decoder too. Without the plugin, Safari reads
HEIC with its own decoder.

## License

The code of this package is MIT. Its dependency
[libheif-js](https://github.com/catdad-experiments/libheif-js) (libheif and libde265) is under
**LGPL-3.0**. It is used unmodified and stays in a file of its own, which can be replaced by
another build. If you redistribute it with your application, the conditions of the LGPL apply to
that file: mention it, with its license and a link to its source.

HEVC, the video format inside HEIC, is patented in some countries.
