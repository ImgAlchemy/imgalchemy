/** Checks the packages as npm would receive them: publint, then the types with attw. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { packAll, ROOT } from './pack.ts';

let failed = false;

for (const { name, tarball } of await packAll()) {
  console.log(`\n=== ${name}`);
  const checks = [['publint', '--strict', tarball]];
  // A page without a bundler has no types to read.
  if (name !== '@imgalchemy/cdn') {
    // `/wasm/*` are files, not modules. ES modules only: CommonJS isn't looked at.
    checks.push(['attw', tarball, '--profile', 'esm-only', '--exclude-entrypoints', './wasm/*']);
  }
  for (const args of checks) {
    const { status } = spawnSync('pnpm', ['exec', ...args], {
      cwd: fileURLToPath(ROOT),
      stdio: 'inherit',
    });
    if (status !== 0) failed = true;
  }
}

process.exitCode = failed ? 1 : 0;
