# Changelog

From 1.1.3 on, this file is written by [release-please](https://github.com/googleapis/release-please) from the Conventional Commits merged to `main`.

## [1.3.5](https://github.com/r3m-tech/prumo/compare/v1.3.4...v1.3.5) (2026-12-29)


### Bug Fixes

* **deps:** Bump html-validate from 11.29.0 to 11.30.0 ([#65](https://github.com/r3m-tech/prumo/issues/65)) ([1151c60](https://github.com/r3m-tech/prumo/commit/1151c604d583326b23774ae6158ee37465f43f67))

## [1.3.4](https://github.com/r3m-tech/prumo/compare/v1.3.3...v1.3.4) (2026-12-24)


### Bug Fixes

* **deps:** Bump image-size from 2.3.0 to 2.4.0 ([#58](https://github.com/r3m-tech/prumo/issues/58)) ([c032ad0](https://github.com/r3m-tech/prumo/commit/c032ad05a8260e3f56455fcff13c26a0fa8d6133))

## [1.3.3](https://github.com/r3m-tech/prumo/compare/v1.3.2...v1.3.3) (2026-12-23)


### Bug Fixes

* **deps:** Bump html-validate from 11.27.0 to 11.28.0 ([#51](https://github.com/r3m-tech/prumo/issues/51)) ([40d4560](https://github.com/r3m-tech/prumo/commit/40d4560a63f5f31293fda0aa2fae9da09786ff59))
* **deps:** Bump html-validate from 11.28.0 to 11.29.0 ([#55](https://github.com/r3m-tech/prumo/issues/55)) ([4ed0611](https://github.com/r3m-tech/prumo/commit/4ed0611c9ffee7eaa569f909fe6b2cbf64c01959))

## [1.3.2](https://github.com/r3m-tech/prumo/compare/v1.3.1...v1.3.2) (2026-12-16)


### Bug Fixes

* **deps:** Bump html-validate from 11.25.0 to 11.27.0 ([#46](https://github.com/r3m-tech/prumo/issues/46)) ([49c9533](https://github.com/r3m-tech/prumo/commit/49c9533ea131d3ad60860fe5b25d6bd8670c4f07))

## [1.3.1](https://github.com/r3m-tech/prumo/compare/v1.3.0...v1.3.1) (2026-12-11)


### Bug Fixes

* **deps:** Bump html-validate from 11.24.0 to 11.25.0 ([#43](https://github.com/r3m-tech/prumo/issues/43)) ([02b4c6c](https://github.com/r3m-tech/prumo/commit/02b4c6c0b4495d32788b7125c79f65c63bd5e16e))

## [1.3.0](https://github.com/r3m-tech/prumo/compare/v1.2.6...v1.3.0) (2026-12-09)


### Features

* check every page's external origins against its CSP ([#38](https://github.com/r3m-tech/prumo/issues/38)) ([4129459](https://github.com/r3m-tech/prumo/commit/41294591e4446e9af774781902f4b7feaf142dd0))
* prumo live checks the published site ([#39](https://github.com/r3m-tech/prumo/issues/39)) ([1f8ce2c](https://github.com/r3m-tech/prumo/commit/1f8ce2c827ddd5a009ada1515d6b077f839ebf88))

## [1.2.6](https://github.com/r3m-tech/prumo/compare/v1.2.5...v1.2.6) (2026-12-08)


### Bug Fixes

* **deps:** Bump html-validate from 11.23.0 to 11.24.0 ([#36](https://github.com/r3m-tech/prumo/issues/36)) ([2ba0430](https://github.com/r3m-tech/prumo/commit/2ba043046574e2f3c8895ffde237603ab12dec7b))
* **deps:** Bump image-size from 2.2.0 to 2.3.0 ([#37](https://github.com/r3m-tech/prumo/issues/37)) ([10cf2e3](https://github.com/r3m-tech/prumo/commit/10cf2e35294c0a7c21b5ae2ea134824c20b6c080))


### Documentation

* order the README badges and add Release and License ([#34](https://github.com/r3m-tech/prumo/issues/34)) ([9b3270c](https://github.com/r3m-tech/prumo/commit/9b3270c717b91de2c10016579159829bcbc30e6b))

## [1.2.5](https://github.com/r3m-tech/prumo/compare/v1.2.4...v1.2.5) (2026-11-30)


### Bug Fixes

* compare CSP hosts exactly, not as substrings ([#30](https://github.com/r3m-tech/prumo/issues/30)) ([c8538b1](https://github.com/r3m-tech/prumo/commit/c8538b197513765e7316b0fe6dd7b28ba40bf382))
* drop dead code from the bundle (undici, prompts) ([51f83f1](https://github.com/r3m-tech/prumo/commit/51f83f166c03519830e187c8c6f884d9249a822e))
* keep each report line on one line, so text from the audited site can't become a workflow command ([51f83f1](https://github.com/r3m-tech/prumo/commit/51f83f166c03519830e187c8c6f884d9249a822e))
* show the job summary's table cells as text (Markdown and HTML escaped) ([51f83f1](https://github.com/r3m-tech/prumo/commit/51f83f166c03519830e187c8c6f884d9249a822e))
* skip the action outputs with a note when GITHUB_OUTPUT is missing, instead of failing ([51f83f1](https://github.com/r3m-tech/prumo/commit/51f83f166c03519830e187c8c6f884d9249a822e))

## [1.2.4](https://github.com/r3m-tech/prumo/compare/v1.2.3...v1.2.4) (2026-11-30)


### Documentation

* action and README describe what Prumo checks today ([#28](https://github.com/r3m-tech/prumo/issues/28)) ([e1ff680](https://github.com/r3m-tech/prumo/commit/e1ff6805526f35311e9e15d6518d40c5d9bf8ec7))

## [1.2.3](https://github.com/r3m-tech/prumo/compare/v1.2.2...v1.2.3) (2026-11-30)


### Bug Fixes

* the npm package no longer installs its bundled dependencies ([#26](https://github.com/r3m-tech/prumo/issues/26)) ([577c177](https://github.com/r3m-tech/prumo/commit/577c177d32253ad44be476a0e8258f9d5a705617))

## [1.2.2](https://github.com/r3m-tech/prumo/compare/v1.2.1...v1.2.2) (2026-11-30)


### Documentation

* npm badge ([#23](https://github.com/r3m-tech/prumo/issues/23)) ([760adcc](https://github.com/r3m-tech/prumo/commit/760adcc1b58cb4335aee98c8c4a65fa7a613be09))

## [1.2.1](https://github.com/r3m-tech/prumo/compare/v1.2.0...v1.2.1) (2026-11-30)


### Bug Fixes

* publish to npm as @r3m-tech/prumo ([#21](https://github.com/r3m-tech/prumo/issues/21)) ([df4c14b](https://github.com/r3m-tech/prumo/commit/df4c14bd3aee4b2c06ace2bd528581878f2734fd))

## [1.2.0](https://github.com/r3m-tech/prumo/compare/v1.1.5...v1.2.0) (2026-11-30)


### Features

* npm package with signed build provenance on every release ([#20](https://github.com/r3m-tech/prumo/issues/20)) ([c5d567c](https://github.com/r3m-tech/prumo/commit/c5d567c9f2a46b73ca67fae90a5f5c333b12a59e))


### Documentation

* OpenSSF Best Practices badge (passing) ([#18](https://github.com/r3m-tech/prumo/issues/18)) ([89ae347](https://github.com/r3m-tech/prumo/commit/89ae3475bc63b4f46e23530a31979b7e1f51ede2))

## [1.1.5](https://github.com/r3m-tech/prumo/compare/v1.1.4...v1.1.5) (2026-11-29)


### Bug Fixes

* don't crash on a numeric entity past U+10FFFF in a page with a FAQ ([60e197c](https://github.com/r3m-tech/prumo/commit/60e197c68ba8f0c6d5e7b61b25657390f3cba26c))
* don't crash on a stray % in a link or an in-page anchor ([60e197c](https://github.com/r3m-tech/prumo/commit/60e197c68ba8f0c6d5e7b61b25657390f3cba26c))
* don't crash on JSON-LD nested thousands of levels deep (deeper than 64 levels is ignored, with a warning) ([60e197c](https://github.com/r3m-tech/prumo/commit/60e197c68ba8f0c6d5e7b61b25657390f3cba26c))
* report a canonical that isn't an absolute URL instead of crashing ([60e197c](https://github.com/r3m-tech/prumo/commit/60e197c68ba8f0c6d5e7b61b25657390f3cba26c))

## [1.1.4](https://github.com/r3m-tech/prumo/compare/v1.1.3...v1.1.4) (2026-11-29)


### Bug Fixes

* **deps:** Bump html-validate from 11.21.1 to 11.23.0 ([#9](https://github.com/r3m-tech/prumo/issues/9)) ([ce112ef](https://github.com/r3m-tech/prumo/commit/ce112effc72c69738396433b14e98944ed08916d))
* **deps:** Bump image-size from 2.1.0 to 2.2.0 ([#7](https://github.com/r3m-tech/prumo/issues/7)) ([469eac7](https://github.com/r3m-tech/prumo/commit/469eac76c46b5edb7bfb30f92325c4cc26ee0442))

## [1.1.3](https://github.com/r3m-tech/prumo/compare/v1.1.2...v1.1.3) (2026-11-29)


### Bug Fixes

* a home with no fetchpriority image is INFO, not WARN ([#4](https://github.com/r3m-tech/prumo/issues/4)) ([493ba0a](https://github.com/r3m-tech/prumo/commit/493ba0a9097e56e7ddba6ac45ed134cb475c9e81))

## [1.1.2](https://github.com/r3m-tech/prumo/compare/v1.1.1...v1.1.2) (2026-11-29)


### Bug Fixes

* quote the action description (a colon broke action.yml) ([#3](https://github.com/r3m-tech/prumo/issues/3)) ([bb70647](https://github.com/r3m-tech/prumo/commit/bb7064743cce8b168ca2e493edfdf73c3bba8dd5))

## [1.1.1](https://github.com/r3m-tech/prumo/compare/v1.1.0...v1.1.1) (2026-11-29)

Broken: `action.yml` doesn't load (unquoted colon in the description). Use 1.1.2.

### Bug Fixes

* shorten the action description for the Marketplace (under 125 characters) ([#2](https://github.com/r3m-tech/prumo/issues/2)) ([5505f91](https://github.com/r3m-tech/prumo/commit/5505f917c9c322a7db7ed59870480bb3d86e2cfe))

## [1.1.0](https://github.com/r3m-tech/prumo/compare/v1.0.0...v1.1.0) (2026-11-29)


### Features

* host profiles for Cloudflare Pages and GitHub Pages: a `host` input (auto, cloudflare-pages, github-pages) with rules for each host, inline scripts allowed by their sha256 in the CSP, `#id` checks in SVG sprites ([#1](https://github.com/r3m-tech/prumo/issues/1)) ([bb33d41](https://github.com/r3m-tech/prumo/commit/bb33d411ae9b0abd2a4c9bb0ce298dcbc28f2fd5))

## 1.0.0 (2026-11-28)

First release: local references and unused files, sitemap, inline code, SEO and JSON-LD, security headers, web manifest and HTML (html-validate).
