# ImgAlchemy with Next.js

App Router and Turbopack. Converts the images you choose, on your device: nothing is sent to the
server, and there is nothing to set in `next.config.ts`.

In this repository, the example installs the packages built from the sources. At the root:

```bash
pnpm install
pnpm build
pnpm examples:pack
cd examples/next
pnpm install
pnpm dev
```

In your own project, `pnpm add imgalchemy` and use it in a client component, such as
[`app/converter.tsx`](app/converter.tsx).
