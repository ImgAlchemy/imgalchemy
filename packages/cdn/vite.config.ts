import { cpSync } from 'node:fs';

import { type Plugin, defineConfig } from 'vite';

/**
 * A page can't start a worker from another origin. A small local one that imports it can, as long
 * as the origin allows it (CORS), which CDNs do.
 */
const START_WORKER = `
const __startWorker = (address, options) => {
  const url = new URL(address, import.meta.url);
  if (url.origin === location.origin) return new Worker(url, options);
  const code = new Blob([\`import \${JSON.stringify(url.href)};\`], { type: 'text/javascript' });
  const local = URL.createObjectURL(code);
  const worker = new Worker(local, options);
  // Read by then, whether it started or not.
  setTimeout(() => URL.revokeObjectURL(local), 60_000);
  return worker;
};
`;

const crossOriginWorkers = (): Plugin => ({
  name: 'cross-origin-workers',
  renderChunk(code) {
    const changed = code.replace(/\bnew Worker\(/g, '__startWorker(');
    return changed === code ? null : { code: START_WORKER + changed, map: null };
  },
});

/** The licenses of what @imgalchemy/core contains, which its own files don't say. */
const coreLicenses = (): Plugin => ({
  name: 'core-licenses',
  writeBundle() {
    cpSync('../core/dist/licenses', 'dist/licenses', { recursive: true });
  },
});

export default defineConfig({
  // Everything is found next to the file that asks for it.
  base: './',
  plugins: [crossOriginWorkers(), coreLicenses()],
  worker: { format: 'es' },
  build: {
    target: 'es2023',
    modulePreload: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 5000,
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
    rolldownOptions: {
      input: 'src/index.ts',
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'index.js' },
    },
  },
});
