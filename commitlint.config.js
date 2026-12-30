/** Conventional Commits. */
export default {
  extends: ['@commitlint/config-conventional'],
  // Dependabot writes its own titles, often longer than 72 characters.
  ignores: [(message) => message.startsWith('chore(deps): bump ')],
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
