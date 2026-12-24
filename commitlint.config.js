/** Conventional Commits. */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 72],
    'scope-enum': [
      2,
      'always',
      [
        'formats',
        'core',
        'heic',
        'pdf',
        'imgalchemy',
        'cdn',
        'examples',
        'ci',
        'deps',
        'docs',
        'release',
      ],
    ],
  },
};
