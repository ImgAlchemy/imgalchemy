import { afterEach, describe, expect, it, vi } from 'vitest';

import { prepare, setWasmSettings } from './wasm.ts';

/** The smallest valid WebAssembly file. */
const EMPTY = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
const reply = () => new Response(EMPTY);

afterEach(() => {
  setWasmSettings({});
  vi.unstubAllGlobals();
});

describe('prepare', () => {
  it('lets the codec find its own file by default', async () => {
    const init = vi.fn();
    await prepare('a', 'webp_dec.wasm', init);
    await prepare('a', 'webp_dec.wasm', init);
    expect(init).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('reads from baseUrl', async () => {
    const fetch = vi.fn(async (_url: string) => reply());
    vi.stubGlobal('fetch', fetch);
    setWasmSettings({ baseUrl: 'https://cdn.example/wasm' });
    const module = await prepare('b', 'webp_dec.wasm', (compiled) => compiled);
    expect(module).toBeInstanceOf(WebAssembly.Module);
    expect(fetch).toHaveBeenCalledWith('https://cdn.example/wasm/webp_dec.wasm');
  });

  it('prefers resolve, which gives bytes or an address', async () => {
    const fetch = vi.fn(async (_url: string) => reply());
    vi.stubGlobal('fetch', fetch);
    setWasmSettings({ baseUrl: 'https://unused.example', resolve: () => EMPTY });
    expect(await prepare('c', 'webp_dec.wasm', (m) => m)).toBeInstanceOf(WebAssembly.Module);
    expect(fetch).not.toHaveBeenCalled();
    setWasmSettings({ resolve: async (asset) => `/files/${asset}` });
    await prepare('d', 'webp_dec.wasm', (m) => m);
    expect(fetch).toHaveBeenCalledWith('/files/webp_dec.wasm');
  });

  it('tries again after a failure', async () => {
    const fetch = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(reply());
    vi.stubGlobal('fetch', fetch);
    setWasmSettings({ baseUrl: 'https://cdn.example' });
    await expect(prepare('e', 'webp_dec.wasm', (m) => m)).rejects.toMatchObject({
      code: 'INTERNAL',
      message: expect.stringContaining('503'),
    });
    expect(await prepare('e', 'webp_dec.wasm', (m) => m)).toBeInstanceOf(WebAssembly.Module);
  });
});
