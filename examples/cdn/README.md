# ImgAlchemy without a bundler

One HTML page, which loads [`@imgalchemy/cdn`](../../packages/cdn) from jsDelivr. The library comes
from the CDN; your images stay on your device.

Serve the folder with any web server, once the package is published:

```bash
npx serve examples/cdn
```

In this repository, `pnpm examples:check cdn` opens the page with the package built from the
sources, served from another origin as a CDN does.
