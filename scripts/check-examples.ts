/**
 * Checks the examples with the packages as npm would receive them. The pages are built, served
 * and opened in Chromium, where they convert files that need a worker, a codec, and each plugin. Fails
 * on a message in the console, and on any request that leaves this machine.
 *
 * `pnpm examples:check [vite] [next] [cdn] [node]`, after `pnpm build`. All of them by default.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { type RequestListener, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

import { packAll, ROOT } from './pack.ts';

const FILES = ['sunset.jpg', 'sunset.heic', 'sunset.pdf', 'sunset.psd', 'sunset.jxl'];
const ENV = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };

const example = (name: string): string => fileURLToPath(new URL(`examples/${name}/`, ROOT));

function run(cwd: string, command: string, ...args: string[]): void {
  console.log(`$ ${command} ${args.join(' ')}`);
  execFileSync(command, args, { cwd, env: ENV, stdio: 'inherit' });
}

function listen(handler: RequestListener): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer(handler);
    server.on('error', reject);
    server.listen(0, () => resolve({ server, port: (server.address() as AddressInfo).port }));
  });
}

async function freePort(): Promise<number> {
  const { server, port } = await listen(() => undefined);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitFor(url: string, server: ChildProcess): Promise<void> {
  for (let i = 0; i < 240; i++) {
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

/** The library warns when its workers don't start: a message is a failure. */
const isProblem = (type: string): boolean => type === 'error' || type === 'warning';

async function open(url: string, to: string): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const problems: string[] = [];
    let workers = 0;
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (isProblem(message.type())) problems.push(message.text());
    });
    page.on('worker', () => workers++);
    page.context().on('request', (request) => {
      const { protocol, hostname } = new URL(request.url());
      if (!['blob:', 'data:'].includes(protocol) && hostname !== 'localhost') {
        problems.push(`Request to ${request.url()}`);
      }
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('#to').selectOption(to);
    await page
      .locator('#files')
      .setInputFiles(FILES.map((name) => fileURLToPath(new URL(`fixtures/${name}`, ROOT))));
    await page
      .locator('#results li', { hasText: 'bytes' })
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

async function openAll(url: string): Promise<void> {
  await open(url, 'webp');
  await open(url, 'avif');
}

async function serve(name: string, ...command: string[]): Promise<void> {
  const port = String(await freePort());
  const args = ['exec', ...command, '--port', port];
  console.log(`\n$ pnpm ${args.join(' ')}`);
  // Its own process group, to stop it with its children.
  const server = spawn('pnpm', args, {
    cwd: example(name),
    env: ENV,
    stdio: 'inherit',
    detached: true,
  });
  try {
    const url = `http://localhost:${port}/`;
    await waitFor(url, server);
    await openAll(url);
  } finally {
    if (server.pid && server.exitCode === null) process.kill(-server.pid);
  }
}

async function install(name: string): Promise<void> {
  const dir = example(name);
  // Without a lockfile, for the new tarballs to be read.
  await rm(join(dir, 'pnpm-lock.yaml'), { force: true });
  await rm(join(dir, 'node_modules'), { recursive: true, force: true });
  run(dir, 'pnpm', 'install', '--no-frozen-lockfile');
}

async function build(name: string): Promise<void> {
  await install(name);
  run(example(name), 'pnpm', 'build');
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};

/** The page on one origin, the package on another. */
async function checkCdn(): Promise<void> {
  const files = await mkdtemp(join(tmpdir(), 'imgalchemy-cdn-'));
  run(files, 'tar', '-xzf', fileURLToPath(new URL('examples/.tarballs/imgalchemy-cdn.tgz', ROOT)));
  const cdn = await listen((request, response) => {
    const path = normalize(new URL(request.url ?? '/', 'http://localhost').pathname);
    readFile(join(files, 'package', path)).then(
      (content) => {
        response.writeHead(200, {
          'content-type': TYPES[extname(path)] ?? 'text/plain',
          'access-control-allow-origin': '*',
        });
        response.end(content);
      },
      () => response.writeHead(404).end(),
    );
  });
  const source = await readFile(join(example('cdn'), 'index.html'), 'utf8');
  const html = source.replace(
    /https:\/\/cdn\.jsdelivr\.net\/npm\/@imgalchemy\/cdn@[^/]+/,
    `http://localhost:${cdn.port}`,
  );
  if (html === source) throw new Error('The page does not load @imgalchemy/cdn');
  const page = await listen((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' }).end(html);
  });
  try {
    await openAll(`http://localhost:${page.port}/`);
  } finally {
    for (const { server } of [cdn, page]) {
      server.closeAllConnections();
      server.close();
    }
    await rm(files, { recursive: true, force: true });
  }
}

const CHECKS: Record<string, () => Promise<void>> = {
  async vite() {
    await build('vite');
    await serve('vite', 'vite', 'preview', '--strictPort');
    await serve('vite', 'vite', '--strictPort');
  },
  async next() {
    await build('next');
    await serve('next', 'next', 'start');
    await serve('next', 'next', 'dev');
  },
  cdn: checkCdn,
  async node() {
    await install('node');
    const files = FILES.map((name) => fileURLToPath(new URL(`fixtures/${name}`, ROOT)));
    await rm(join(example('node'), 'out'), { recursive: true, force: true });
    for (const to of ['webp', 'avif']) {
      for (const file of files) run(example('node'), 'node', 'index.js', to, file);
    }
  },
};

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CHECKS);
await packAll();
for (const name of names) {
  const check = CHECKS[name];
  if (!check) throw new Error(`Unknown example: ${name}`);
  console.log(`\n=== examples/${name}`);
  await check();
}
console.log(`\nWorks: ${names.join(', ')}`);
