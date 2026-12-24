# ImgAlchemy with Node.js

Converts images from the command line, in worker threads. No native module to install.

In this repository, the example installs the packages built from the sources. At the root:

```bash
pnpm install
pnpm build
pnpm examples:pack
cd examples/node
pnpm install
node index.js webp ../../fixtures/sunset.heic ../../fixtures/sunset.pdf
```

In your own project, `pnpm add imgalchemy` is enough.
