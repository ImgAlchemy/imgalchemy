import { describe, expect, it } from 'vitest';

import { planConversion } from './capabilities.ts';
import type { ImgAlchemyPlugin } from './plugin.ts';

const heic: ImgAlchemyPlugin = { name: 'heic', decodes: ['heic'] };

describe('planConversion', () => {
  it('prefers the codecs of the browser, unless an option needs ours', () => {
    expect(planConversion('png', 'webp', {}, [])).toEqual({ can: true, engine: 'native' });
    expect(planConversion('png', 'webp', { lossless: true }, [])).toEqual({
      can: true,
      engine: 'wasm',
    });
    expect(planConversion('jpg', 'avif', {}, [])).toEqual({ can: true, engine: 'wasm' });
  });

  it('asks for a plugin', () => {
    expect(planConversion('heic', 'webp', {}, []).can).toBe('needs-plugin');
    expect(planConversion('heic', 'webp', {}, [heic]).can).toBe(true);
    expect(planConversion('pdf', 'png', {}, [heic]).can).toBe('needs-plugin');
  });

  it('asks for a server, or says no', () => {
    expect(planConversion('png', 'jxl', {}, []).can).toBe('needs-server');
    expect(planConversion('tga', 'png', {}, []).can).toBe('needs-server');
    expect(planConversion('png', 'avif', { bitDepth: 10 }, []).can).toBe('needs-server');
    expect(planConversion('png', 'svg', {}, []).can).toBe(false);
  });
});
