/**
 * Bundles and minifies the entries the way an application would, into `.size/<name>/`, for
 * `size-limit` to weigh. Codecs and image formats are loaded on demand: they go to `lazy/`, and
 * only what is downloaded at once stays in `<name>/`.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rolldown } from 'rolldown';

const ROOT = new URL('../', import.meta.url);

const ENTRIES = {
  'core-page': 'packages/core/dist/index.js',
  'core-worker': 'packages/core/dist/worker.js',
  page: 'packages/imgalchemy/dist/index.js',
  worker: 'packages/imgalchemy/dist/worker.js',
  tools: 'packages/imgalchemy/dist/tools.js',
};

const path = (relative: string): string => fileURLToPath(new URL(relative, ROOT));

await rm(path('.size/'), { recursive: true, force: true });

for (const [name, input] of Object.entries(ENTRIES)) {
  const bundle = await rolldown({ input: path(input), platform: 'browser', logLevel: 'silent' });
  const dir = path(`.size/${name}/`);
  const { output } = await bundle.generate({ format: 'esm', minify: true });
  const chunks = new Map(
    output.flatMap((file) => (file.type === 'chunk' ? [[file.fileName, file] as const] : [])),
  );
  const now = new Set<string>();
  const follow = (file: string): void => {
    if (now.has(file) || !chunks.has(file)) return;
    now.add(file);
    chunks.get(file)?.imports.forEach(follow);
  };
  for (const chunk of chunks.values()) if (chunk.isEntry) follow(chunk.fileName);
  await mkdir(`${dir}lazy/`, { recursive: true });
  for (const chunk of chunks.values()) {
    const file = basename(chunk.fileName);
    await writeFile(now.has(chunk.fileName) ? `${dir}${file}` : `${dir}lazy/${file}`, chunk.code);
  }
  await bundle.close();
}
