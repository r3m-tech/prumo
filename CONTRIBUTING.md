# Contributing

Thanks for helping. Issues and pull requests are welcome: a false positive, a missing check,
a clearer message.

## Setup

Node 24 (`.node-version`):

```sh
npm ci
npm run all        # type-check, tests, build dist/
npm run test:coverage
node dist/cli.js path/to/docs   # run it on a site
```

## Pull requests

- **Title** in [Conventional Commits](https://www.conventionalcommits.org/): `feat:` (new check
  or input), `fix:` (wrong result), `docs:`, `refactor:`, `test:`, `ci:`, `chore:`. The title
  becomes the commit on `main` and the [changelog](CHANGELOG.md) entry; a breaking change is
  `feat!:` with a `BREAKING CHANGE:` note.
- **Tests:** a new or changed check comes with a test in `test/audit.test.ts` that edits the
  good fixture (`test/fixtures/good/docs`) to trigger it. Coverage is 100% (lines, statements,
  functions and branches; `vitest.config.ts`): test both outcomes of every check.
- **`dist/` is committed**: the action runs it directly. Run `npm run build` and commit it; CI
  fails when it doesn't match the source.
- **Workflows** are checked by actionlint and zizmor; every action is pinned to a commit SHA
  with its version in a comment. The one exception is Prumo itself in CI's `action` job:
  `uses: $/` (self-repository syntax) runs the action from the commit under test, which is
  as fixed as a SHA, so don't change it back to `./` or pin it.

## Releases

Automated: merging to `main` updates a `chore(main): release X.Y.Z` PR (release-please);
merging that PR tags the release and moves `v1`. That PR skips CI and the title check (it only bumps the version
and the CHANGELOG, already tested on `main`); skipped checks count as passed, so it can be merged.
