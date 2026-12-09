# Prumo

[![npm](https://img.shields.io/npm/v/@r3m-tech/prumo)](https://www.npmjs.com/package/@r3m-tech/prumo)
[![CI](https://github.com/r3m-tech/prumo/actions/workflows/ci.yml/badge.svg)](https://github.com/r3m-tech/prumo/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/r3m-tech/prumo/graph/badge.svg)](https://codecov.io/gh/r3m-tech/prumo)
[![Release](https://github.com/r3m-tech/prumo/actions/workflows/release.yml/badge.svg)](https://github.com/r3m-tech/prumo/actions/workflows/release.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/r3m-tech/prumo/badge)](https://scorecard.dev/viewer/?uri=github.com/r3m-tech/prumo)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17312/badge)](https://www.bestpractices.dev/projects/17312)
[![License: MIT](https://img.shields.io/github/license/r3m-tech/prumo)](LICENSE)

Static site check. *Prumo* is Portuguese for a plumb line, the tool that tells whether a wall is straight. It checks a static site, published from a `docs/` folder, against one shared standard: references and unused files, sitemap, SEO and JSON-LD, accessibility basics, the Content Security Policy (on every page, inline code and external stylesheets and scripts must be allowed by the page's CSP; on Cloudflare Pages, also the security headers in `_headers`), web manifest and valid HTML. It runs as a GitHub Action or from npm (`npx @r3m-tech/prumo`), and reads the files only; nothing is fetched from the live site.

## Usage

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  site:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
      - uses: r3m-tech/prumo@v1
```

Problems show up as annotations on the pull request's files and in the job summary. The step fails when any check fails.

### Inputs

| Input | Default | What it does |
|---|---|---|
| `path` | `docs` | Folder published as the site. |
| `host` | `auto` | `cloudflare-pages` or `github-pages` (see below). `auto` picks GitHub Pages when the folder has a `CNAME` or `.nojekyll`. |
| `site` | canonical of `index.html` | Production URL. Absolute URLs on this host are checked as local files. |
| `creator` | — | `@id` the `WebSite` node's `creator` must reference, for sites made for a client. Also rejects `sameAs` pointing at the creator. |
| `ignore-unused` | — | Globs, one per line, of files kept on purpose without references (e.g. `assets/images/logo*.svg`). |
| `html-validate` | `true` | Run [html-validate](https://html-validate.org/). A `.htmlvalidate.json` in the repo overrides the default `html-validate:standard` preset. |
| `fail-on-warning` | `false` | Fail on warnings too. |

Outputs: `failures` and `warnings` (counts).

## What it checks

- **References**: every local link, image, script, stylesheet, CSS `url()`, manifest icon, sitemap URL and absolute URL on the site's own host points to a file that exists; every file is used by something; every page is in `sitemap.xml`.
- **No inline code**: no `<style>`, `style="…"`, `<script>` with code or `on…=` handlers (JSON-LD is fine), since the CSP blocks them in production.
- **Home page**: canonical (`https://www.…/`), title and description length, Open Graph and Twitter tags, `og-image.jpg` at 1200×630 under 300 KB, icons and manifest links, styles in `assets/css/`, scripts with `defer`/`async`, images with `alt` and sizes, the first image not lazy (a home with no `fetchpriority="high"` image is only noted: the LCP element may be text, which only Lighthouse can tell), one `<h1>`, heading levels, `aria-label` containing the visible text, in-page anchors, images-only links with a name.
- **JSON-LD**: parses, has a `WebSite` node with the right `@id`, no self-serving `Review`/`aggregateRating`, offers as `Service` nodes, FAQ answers identical to the visible text.
- **Security headers** (`_headers`, Cloudflare Pages): CSP without `unsafe-*`, HSTS without `preload`, the other standard headers and `noindex` on `*.pages.dev`.
- **Files**: the standard's required files, manifest fields and icon/screenshot sizes, `robots.txt` sitemap line, `llms.txt` format, 404 page with `noindex`, GA4 only with a consent banner and a privacy page.
- **HTML**: html-validate on every page.

External stylesheets and scripts must be allowed by the CSP of each page that loads them (its `<meta http-equiv>`, or `_headers` on Cloudflare Pages); a page with no CSP may load anything. Inline code fails when a CSP applies (`_headers` on Cloudflare Pages, or a `<meta http-equiv>`), unless the CSP allows that script by its `sha256` hash; with no CSP it is a warning. An `#id` used from an SVG sprite must exist in that SVG.

### By host

| | Cloudflare Pages | GitHub Pages |
|---|---|---|
| `_headers` | required and checked | warning (only Cloudflare Pages reads it); a `<meta http-equiv="Content-Security-Policy">` is the only CSP there |
| `CNAME` | warning (only GitHub Pages reads it) | required, and must match the canonical host |
| `.nojekyll` | warning | required (without it Jekyll drops `.well-known/` and files starting with `_`) |
| `.well-known/security.txt` | warning: configure it in Cloudflare's Security Settings instead | expected in the repo; expiry checked |

## Run locally

From npm (Node 24):

```sh
npx @r3m-tech/prumo path/to/docs [--host github-pages] [--creator ID] [--ignore-unused GLOB]
```

Or from a checkout:

```sh
npm ci
npm run build
node dist/cli.js path/to/docs [--creator ID] [--ignore-unused GLOB]
```

### The published site

`prumo live` checks the site as it is served, what only shows after the deploy:

```sh
npx @r3m-tech/prumo live https://www.example.com/ [--fail-on-warning]
```

- the home page answers 200 (a redirect is followed and warned about: pass the canonical host);
- on Cloudflare, the security headers are really sent (CSP, HSTS without `preload`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`); other hosts are only noted (GitHub Pages sends none);
- production sends no `X-Robots-Tag: noindex`;
- the host without `www` and `http://` answer a permanent redirect to the same path on the home page's origin;
- `robots.txt`, `sitemap.xml` and `llms.txt` answer 200;
- `/.well-known/security.txt` has `Contact` and an `Expires` more than 60 days ahead;
- an unknown address answers 404.

It makes about a dozen requests and no other changes. Links to other sites are left to a link checker such as lychee.

Every release attaches the npm package with a signed build provenance attestation. Check that a package was built by this repository's release workflow:

```sh
gh attestation verify r3m-tech-prumo-X.Y.Z.tgz --repo r3m-tech/prumo
npm audit signatures   # in a project with @r3m-tech/prumo installed
```

## Development

Node 24. `npm run all` type-checks, runs the tests and rebuilds `dist/`, which is committed (the action runs it directly). CI fails when `dist/` doesn't match the source, when coverage drops below the thresholds in `vitest.config.ts` (reported to Codecov), or when actionlint or zizmor find a problem in the workflows. See [CONTRIBUTING.md](CONTRIBUTING.md) and, for vulnerabilities, [SECURITY.md](SECURITY.md).

PR titles follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `ci:`, `chore:` …), checked in CI: they become the commits on `main` and the changelog.

Releases are automated with [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`). Every merge to `main` opens or updates a `chore(main): release X.Y.Z` PR with [`CHANGELOG.md`](CHANGELOG.md) and the `package.json` version (`feat` → minor, `fix` → patch, `feat!` → major). Merging it tags `vX.Y.Z`, publishes the GitHub release and moves `v1` to it. Dependabot proposes dependency and action updates daily; every action is pinned to a commit SHA.

## License

[MIT](LICENSE)
