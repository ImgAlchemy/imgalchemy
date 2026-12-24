import { type UserConfig, defineConfig } from 'tsdown';

/** Build of every published package: ES modules with their types, for browsers and bundlers. */
export function packageConfig(overrides: UserConfig = {}): UserConfig {
  return defineConfig({
    entry: ['src/index.ts'],
    format: 'esm',
    platform: 'neutral',
    target: 'es2023',
    dts: true,
    sourcemap: false,
    clean: true,
    ...overrides,
  }) as UserConfig;
}
