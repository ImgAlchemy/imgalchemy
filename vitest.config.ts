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
        test: {
          name: 'unit',
          environment: 'node',
          include: ['packages/*/src/**/*.test.ts'],
          testTimeout: 15_000,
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
            instances: browsers.map((browser) => ({ browser })),
          },
        },
      },
    ],
  },
});
