import { base } from '@imgalchemy/config/eslint';

export default [
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/coverage/',
      '**/.vitest*/',
      '.size/',
      'examples/.tarballs/',
      'examples/*/.next/',
      '**/next-env.d.ts',
      // Copied from jpeg-js as it is.
      'packages/core/src/codecs/jpeg-decoder.js',
    ],
  },
  ...base,
  { files: ['scripts/**', 'examples/node/**'], rules: { 'no-console': 'off' } },
  // An example reads better without the checks of elements that are in its own page.
  { files: ['examples/**'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
];
