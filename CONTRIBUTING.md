# Contributing to ImgAlchemy

Bug reports, format requests and code are welcome. By taking part you agree to follow the
[code of conduct](./CODE_OF_CONDUCT.md).

## Report a bug or ask for a feature

- Search the [existing issues](https://github.com/ImgAlchemy/imgalchemy/issues) first.
- For a bug, give the browser, the bundler, the formats and the steps to reproduce it.
- Never attach private images. If a file is needed, share one without personal content.
- Report security problems privately: see [SECURITY.md](./SECURITY.md).

## Set up the project

You need Node.js 24 (`.nvmrc`) and pnpm, through Corepack.

```bash
git clone https://github.com/ImgAlchemy/imgalchemy.git && cd imgalchemy
corepack enable && pnpm install
pnpm exec playwright install chromium
pnpm build && pnpm test
```

The tests of `packages/imgalchemy` read `dist/`: build again after a change. They run in Node.js
(`pnpm test:node`) and in browsers; `BROWSERS=chromium,firefox,webkit pnpm test:browser` takes the
three engines.

## Make a change

1. **Branch from `develop`** (Git Flow): `feature/<slug>`, `fix/<slug>`, `docs/<slug>`.
   `main` only receives releases.
2. **Commit** with [Conventional Commits](https://www.conventionalcommits.org/):
   `type(scope): description`, 72 characters at most. Scopes: `formats`, `core`, `heic`, `pdf`,
   `imgalchemy`, `cdn`, `examples`, `ci`, `deps`, `docs`, `release`. A Git hook checks the message.
3. **Describe it for users** with `pnpm changeset`, if it changes a published package.
4. **Run the checks**:

   ```bash
   pnpm lint && pnpm format:check && pnpm build && pnpm typecheck && pnpm test
   pnpm size && pnpm packages:check && pnpm examples:check
   ```

5. **Open a pull request into `develop`**. Its title follows the same format as commits.

## Release

1. From `develop`, a branch `release/<version>`: `pnpm changeset version` writes the versions and
   the changelogs. Commit them as `chore(release): version <version>`.
2. A pull request into `main`. Once it is merged, `main` goes back into `develop`.
3. The tag `v<version>` on the merge commit of `main`, pushed: the
   [Release](./.github/workflows/release.yml) workflow tests the packages and publishes them to
   npm, with their provenance. It needs no token: on npmjs.com, each package trusts this workflow.

## Guidelines

- **Privacy**: nothing leaves the device. No request but for the files of the library.
- **Size**: the page entry stays under 8 kB compressed. Codecs are loaded on demand.
- **Licenses**: no GPL code. A new codec goes in
  [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md); under another license than a permissive
  one, it goes in a plugin of its own.
- **Formats**: `packages/formats/src/registry.ts` is the only place that says what can be read and
  written.
- **Fixtures**: generated for this project, never someone's picture.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](./LICENSE).
