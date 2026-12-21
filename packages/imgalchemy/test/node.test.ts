import { describe, expect, it, vi } from 'vitest';

import { canConvert, createConverter, isImgAlchemyError } from '../dist/index.js';
import { INPUTS, IN_NODE, colorAt, expectGradient, fixture, readBack } from './helpers.ts';

/** Runs a script in a process of its own. */
function run(script: string): Promise<{ code: number | null; output: string; ms: number }> {
  const { spawn } = process.getBuiltinModule('node:child_process');
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: new URL('..', import.meta.url),
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (code) => resolve({ code, output, ms: performance.now() - start }));
  });
}

describe.runIf(IN_NODE)('in Node', () => {
  it('lets the process end once the work is done, without destroy()', async () => {
    const { code, output, ms } = await run(`
      import { readFile } from 'node:fs/promises';
      import { convert, createConverter } from 'imgalchemy';
      const file = await readFile('../../fixtures/sunset.jpg');
      const { width } = await convert(file, 'webp', { onProgress: () => undefined });
      const base = import.meta.resolve('@imgalchemy/core/wasm/webp_enc.wasm').replace(/[^/]+$/, '');
      const other = createConverter({ wasm: { resolve: (asset) => base + asset } });
      console.log(width, (await other.convert(file, 'png')).width);
    `);
    expect(output.trim()).toBe('64 64');
    expect(code).toBe(0);
    // Idle workers would wait for 30 seconds.
    expect(ms).toBeLessThan(15_000);
  });

  it('does without a worker that does not start', async () => {
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const converter = createConverter({ worker: () => new Worker('/nowhere.js') });
    expect((await converter.convert(await fixture('sunset.heic'), 'webp')).width).toBe(64);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('turns photos as their file says', async () => {
    const converter = createConverter({ workers: 0 });
    const sideways = new Uint8Array(await (await fixture('sunset.jpg')).arrayBuffer());
    // A minimal EXIF block, orientation 6: turn it to the right to look at it.
    const exif = [
      0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12,
      0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
    ];
    const photo = new Uint8Array([0xff, 0xd8, ...exif, ...sideways.subarray(2)]);
    const result = await converter.convert(photo, 'png');
    expect([result.width, result.height]).toEqual([48, 64]);
    const pixels = await readBack(result);
    // Red, which grew to the right, now grows downwards.
    expect(colorAt(pixels, 0.5, 0.9)[0]).toBeGreaterThan(200);
    expect(colorAt(pixels, 0.5, 0.1)[0]).toBeLessThan(60);
  });

  it('reads the files it is given from a folder', async () => {
    const assetsBase = new URL('../../core/dist/wasm', import.meta.url).href;
    const converter = createConverter({ assetsBase });
    expectGradient(await readBack(await converter.convert(await fixture('sunset.jpg'), 'png')));
    converter.destroy();
  });

  it('never hangs nor fails without a reason on damaged files', async () => {
    let seed = 7;
    const random = (max: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor((seed / 0x80000000) * max);
    };
    const converter = createConverter();
    const wrong: string[] = [];
    for (const [name, open] of Object.entries(INPUTS)) {
      const file = new Uint8Array(await (await open()).arrayBuffer());
      await Promise.all(
        Array.from({ length: 12 }, async (_, i) => {
          const damaged = i % 3 === 0 ? file.slice(0, random(file.length)) : file.slice();
          for (let n = 0; n < i % 3; n++) damaged[random(damaged.length)] = random(256);
          await converter.convert(damaged, 'png', { metadata: 'all' }).catch((error: unknown) => {
            if (!isImgAlchemyError(error) || error.code === 'INTERNAL') {
              wrong.push(`${name} ${i}: ${String(error)}`);
            }
          });
        }),
      );
    }
    converter.destroy();
    expect(wrong).toEqual([]);
  });

  it('says that SVG needs a browser', () => {
    expect(canConvert('svg', 'png')).toBe(false);
    expect(canConvert('heic', 'png')).toBe(true);
  });
});
