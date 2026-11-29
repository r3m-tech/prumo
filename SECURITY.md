# Security policy

## Reporting a vulnerability

Please don't open a public issue. Report it privately through GitHub's
[private vulnerability reporting](https://github.com/r3m-tech/prumo/security/advisories/new),
or by email to raul@r3m.tech.

Include what you found, how to reproduce it (a minimal `docs/` folder or workflow helps) and
the version (`r3m-tech/prumo@<sha>` or the tag). You'll get an answer within a few days; fixes
are released as a patch version and noted in the [changelog](CHANGELOG.md).

## Supported versions

Only the latest release of the current major (`v1`) gets security fixes.

## Using Prumo safely

Pin the action to a commit SHA (`uses: r3m-tech/prumo@<sha> # vX.Y.Z`) and let Dependabot
bump it: a tag can be moved to other code. Prumo only reads the files of the folder it is
given and makes no network requests.
