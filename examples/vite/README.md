# ImgAlchemy with Vite

Converts the images you choose, on your device.

In this repository, the example installs the packages built from the sources. At the root:

```bash
pnpm install
pnpm build
pnpm examples:pack
cd examples/vite
pnpm install
pnpm dev
```

In your own project, `pnpm add imgalchemy` and the two files that matter are enough:
[`vite.config.ts`](vite.config.ts) and [`src/main.ts`](src/main.ts).
