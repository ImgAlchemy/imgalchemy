/**
 * Installs the example from the packed packages, builds it, then opens it in Chromium, built and
 * in development. Converts files that need a worker, a codec, and each plugin. Fails on an error
 * in the console and on any request that leaves localhost. Run it after `pnpm build`.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

import { packAll, ROOT } from './pack.ts';

const DIR = fileURLToPath(new URL('examples/vite/', ROOT));
const FILES = ['sunset.jpg', 'sunset.heic', 'sunset.pdf', 'sunset.psd', 'sunset.jxl'];

function run(...args: string[]): void {
  console.log(`$ pnpm ${args.join(' ')}`);
  const { status } = spawnSync('pnpm', args, { cwd: DIR, stdio: 'inherit' });
  if (status !== 0) throw new Error(`pnpm ${args.join(' ')} failed`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

async function waitFor(url: string, server: ChildProcess): Promise<void> {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error(`The server stopped (${server.exitCode})`);
    if (
      await fetch(url).then(
        (response) => response.ok,
        () => false,
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} does not answer`);
}

async function open(url: string, to: string): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const problems: string[] = [];
    let workers = 0;
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) problems.push(message.text());
    });
    page.on('worker', () => workers++);
    page.context().on('request', (request) => {
      if (!request.url().startsWith(url) && !/^(blob|data):/.test(request.url())) {
        problems.push(`Request to ${request.url()}`);
      }
    });
    await page.goto(url);
    await page.locator('#to').selectOption(to);
    await page
      .locator('#files')
      .setInputFiles(FILES.map((name) => fileURLToPath(new URL(`fixtures/${name}`, ROOT))));
    const done = page.locator('#results li', { hasText: 'bytes' });
    await done
      .nth(FILES.length - 1)
      .waitFor({ timeout: 60_000 })
      .catch(() => problems.push('Not every file was converted'));
    console.log((await page.locator('#results li').allTextContents()).join('\n'));
    if (workers === 0) problems.push('No worker was started');
    if (problems.length > 0) throw new Error(`${url} to ${to}:\n  ${problems.join('\n  ')}`);
  } finally {
    await browser.close();
  }
}

async function serve(...command: string[]): Promise<void> {
  const port = String(await freePort());
  const args = ['exec', 'vite', ...command, '--port', port, '--strictPort'];
  console.log(`\n$ pnpm ${args.join(' ')}`);
  // Its own process group, to stop it with its children.
  const server = spawn('pnpm', args, { cwd: DIR, stdio: 'inherit', detached: true });
  try {
    const url = `http://localhost:${port}/`;
    await waitFor(url, server);
    await open(url, 'webp');
    await open(url, 'avif');
  } finally {
    if (server.pid && server.exitCode === null) process.kill(-server.pid);
  }
}

await packAll();
// Without a lockfile, for the new tarballs to be read.
await rm(new URL('examples/vite/pnpm-lock.yaml', ROOT), { force: true });
await rm(new URL('examples/vite/node_modules/', ROOT), { recursive: true, force: true });
run('install', '--no-frozen-lockfile');
run('build');
await serve('preview');
await serve();
console.log('\nThe example works.');
