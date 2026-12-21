/**
 * Packs the published packages into `examples/.tarballs/`: the exact files npm would receive.
 * Run it after `pnpm build`.
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const ROOT: URL = new URL('../', import.meta.url);
const TARBALLS = new URL('examples/.tarballs/', ROOT);

export interface Packed {
  name: string;
  tarball: string;
}

export async function packAll(): Promise<Packed[]> {
  await rm(TARBALLS, { recursive: true, force: true });
  await mkdir(TARBALLS, { recursive: true });
  const packed: Packed[] = [];
  for (const folder of (await readdir(new URL('packages/', ROOT))).sort()) {
    const dir = new URL(`packages/${folder}/`, ROOT);
    const manifest = await readFile(new URL('package.json', dir), 'utf8').catch(() => null);
    if (!manifest) continue;
    const { name, private: hidden } = JSON.parse(manifest) as { name: string; private?: boolean };
    if (hidden) continue;
    const tarball = fileURLToPath(
      new URL(`${name.replace('@', '').replace('/', '-')}.tgz`, TARBALLS),
    );
    await run('pnpm', ['pack', '--out', tarball], { cwd: dir });
    packed.push({ name, tarball });
  }
  return packed;
}

if (import.meta.main) {
  for (const { name } of await packAll()) console.log(`Packed ${name}`);
}
