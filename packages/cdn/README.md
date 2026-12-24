# @imgalchemy/cdn

[imgalchemy](https://github.com/ImgAlchemy/imgalchemy#readme) in ready-made files, for a page
without a bundler:

```html
<script type="module">
  import { convert } from 'https://cdn.jsdelivr.net/npm/@imgalchemy/cdn@1.0.0/dist/index.js';

  const { blob } = await convert(file, 'webp', { quality: 80 });
</script>
```

The functions are those of `imgalchemy`. Write the exact version in the address: the files load
each other, and have to come from the same one.

The page downloads a few kilobytes, then each codec when a file needs it. Workers start from the
CDN too. You can also copy `dist/` to your own server.

With a content security policy, allow the CDN in `script-src` and `connect-src`, and
`'wasm-unsafe-eval'` in `script-src`, and `worker-src blob:`.

With a bundler, install `imgalchemy` instead.

## License

MIT. The licenses of what it contains are in `dist/THIRD_PARTY_LICENSES.md` and `dist/licenses/`.
One of them is **LGPL-3.0**: libheif, unmodified and in a file of its own (`libheif-bundle-*.js`),
loaded for HEIC files only.
