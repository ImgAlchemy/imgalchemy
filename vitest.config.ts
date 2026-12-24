import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import imgalchemy from './packages/imgalchemy/src/vite.ts';

/** `BROWSERS=chromium,firefox,webkit` runs the browser tests in several of them. */
const browsers = (process.env.BROWSERS ?? 'chromium').split(',') as Array<
  'chromium' | 'firefox' | 'webkit'
>;

export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          alias: {
            '#runtime/page': `${import.meta.dirname}/packages/core/src/runtime/page-web.ts`,
            '#runtime/engine': `${import.meta.dirname}/packages/core/src/runtime/engine-web.ts`,
          },
        },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['packages/*/src/**/*.test.ts'],
          testTimeout: 15_000,
        },
      },
      {
        // The same tests, on the same files, in Node.
        test: {
          name: 'node',
          root: 'packages/imgalchemy',
          environment: 'node',
          include: ['test/**/*.test.ts'],
          testTimeout: 60_000,
          // Run by Node itself, as an application would.
          server: { deps: { external: [/\/dist\//] } },
        },
      },
      {
        // The packages as they are published: these tests read `dist/`, so build first.
        root: 'packages/imgalchemy',
        plugins: [imgalchemy()],
        server: { fs: { allow: ['../..'] } },
        test: {
          name: 'browser',
          include: ['test/**/*.test.ts'],
          testTimeout: 60_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            screenshotFailures: false,
            instances: browsers.map((browser) => ({
              browser,
              // Playwright turns off the color profiles of images: back to what Firefox does.
              provider: playwright({
                launchOptions: { firefoxUserPrefs: { 'gfx.color_management.mode': 2 } },
              }),
            })),
          },
        },
      },
    ],
  },
});
