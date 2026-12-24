import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';

import { packageConfig } from '@imgalchemy/config/tsdown';

/** Copied to `dist/wasm/`, for the applications that serve these files themselves. */
const WASM = [
  'avif/codec/dec/avif_dec.wasm',
  'avif/codec/enc/avif_enc.wasm',
  'jpeg/codec/dec/mozjpeg_dec.wasm',
  'jpeg/codec/enc/mozjpeg_enc.wasm',
  'jxl/codec/dec/jxl_dec.wasm',
  'oxipng/codec/pkg/squoosh_oxipng_bg.wasm',
  'png/codec/pkg/squoosh_png_bg.wasm',
  'webp/codec/dec/webp_dec.wasm',
  'webp/codec/enc/webp_enc.wasm',
  'webp/codec/enc/webp_enc_simd.wasm',
].map((file) => `node_modules/@jsquash/${file}`);

/**
 * CommonJS packages, or packages with a CommonJS dependency: written into the chunks that use
 * them, so that applications have nothing to set in their bundler for them.
 */
const psd = dirname(realpathSync('node_modules/ag-psd'));
const tiff = dirname(realpathSync('node_modules/utif2'));
const BUNDLED = {
  'ag-psd': `${psd}/ag-psd/LICENSE`,
  'base64-js': `${psd}/base64-js/LICENSE`,
  gifenc: 'node_modules/gifenc/LICENSE.md',
  'pako-1': `${tiff}/pako/LICENSE`,
  'pako-2': `${psd}/pako/LICENSE`,
  utif2: `${tiff}/utif2/LICENSE`,
};

/** Licenses of the codecs whose WebAssembly is copied. */
const CODECS = ['jpeg', 'oxipng', 'png', 'webp'];

/** Licenses of the codecs that come without one in their package, and of the code copied in. */
const UPSTREAM = ['brotli', 'jpeg-js', 'libaom', 'libavif', 'libjxl'].map(
  (name) => `licenses/${name}.LICENSE`,
);

export default packageConfig({
  entry: {
    index: 'src/index.ts',
    worker: 'src/worker/serve.ts',
    tools: 'src/tools.ts',
    // Loaded by address from the entry: it has to be a file of its own, next to it.
    'default-worker': 'src/default-worker.ts',
    // `#runtime/…` is one or the other: see `imports` in package.json.
    'page-web': 'src/runtime/page-web.ts',
    'page-node': 'src/runtime/page-node.ts',
    'engine-web': 'src/runtime/engine-web.ts',
    'engine-node': 'src/runtime/engine-node.ts',
  },
  deps: {
    neverBundle: [/^#runtime\//, /^node:/],
    alwaysBundle: [/^(?:ag-psd|base64-js|gifenc|pako|utif2)(?:\/|$)/],
  },
  inputOptions: { resolve: { mainFields: ['module', 'main'] } },
  copy: [
    { from: WASM, to: 'dist/wasm', flatten: true },
    { from: UPSTREAM, to: 'dist/licenses', flatten: true },
    ...Object.entries(BUNDLED).map(([name, from]) => ({
      from,
      to: 'dist/licenses',
      rename: `${name}.LICENSE`,
    })),
    { from: 'node_modules/@jsquash/jpeg/LICENSE', to: 'dist/licenses', rename: 'jsquash.LICENSE' },
    ...CODECS.map((name) => ({
      from: `node_modules/@jsquash/${name}/codec/LICENSE.codec.md`,
      to: 'dist/licenses',
      rename: `jsquash-${name}-codec.LICENSE.md`,
    })),
  ],
});
