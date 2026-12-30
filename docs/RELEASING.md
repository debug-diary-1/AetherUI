# Releasing AetherUI

A release consists of seven packages: `@aetherui-kit/tokens`, `@aetherui-kit/core`, `@aetherui-kit/accordion`, `@aetherui-kit/grid`, `@aetherui-kit/agent`, `@aetherui-kit/mcp`, and `@aetherui-kit/router`. `@aetherui-kit/datatable` was removed from the repository; its last version on npm, 0.1.0, is deprecated in favour of the grid. Publish in that order so internal dependencies are available first.

## First public release

Complete the account setup before tagging a release:

1. Confirm ownership of the `@aetherui-kit` npm scope and publishing access for all seven packages. Log in with `npm login`, then verify with `npm whoami`. Never commit credentials.
2. Make the GitHub repository public when the source and its history are ready to share. Run a history scan first: `gitleaks git --log-opts='--all' --redact`. Check licensing and package contents as part of the release checks below.
3. Enable private vulnerability reporting in GitHub's repository security settings and verify the link in `SECURITY.md` from an external account. Confirm the maintainer receives notifications.
4. Verify GitHub Actions can start jobs. If a check says the job could not start because of billing or a spending limit, resolve that in account settings before relying on CI.
5. Arrange the initial publication for packages that do not yet exist on npm. Configure each package's trusted publisher to authorize GitHub owner `debug-diary-1`, repository `AetherUI`, workflow filename `publish.yml`, with direct publishing allowed. Follow [npm's trusted-publisher setup](https://docs.npmjs.com/trusted-publishers/) for the current account and package setup requirements. The workflow alone does not grant access to an npm namespace.

Verify first-publication authentication before pushing a version tag. If a package must first be created using an authenticated local publish, run the checks below and publish only that reviewed version. Do not subsequently attempt to publish the same version again from CI; npm versions are immutable.

## Trusted publishers

npm keeps a trusted publisher in the settings of a package (npmjs.com → Packages → the package → Settings → Trusted publishing), so the package has to exist on npm first. The fields are: GitHub Actions, organization or user `debug-diary-1`, repository `AetherUI`, workflow filename `publish.yml`, no environment, and direct `npm publish` allowed (new configurations allow only `npm stage publish` unless that is chosen).

A new configuration expires unless a publish through it succeeds within 2 days. Create it shortly before the tag that will use it, not ahead of time.

`@aetherui-kit/router` 0.1.0 was published by hand on 2026-12-30, without provenance, and has no trusted publisher yet. Create one just before tagging the release that carries the next router version.

### A package that is not on npm yet

1. Run the release checks below on the commit to publish.
2. In the package's folder, set its version to a pre-release such as `0.1.0-rc.0` without committing the change, and publish it under another tag than `latest`: `pnpm publish --access public --tag next --no-git-checks`. Use `pnpm publish`, which rewrites `catalog:` and `workspace:` ranges to real versions. Revert the version afterwards.
3. An account that stages its publishes shows the version on the registry only after the staged publish is approved on npmjs.com; until then the package has a single `0.0.0-stage` version.
4. Create the trusted publisher for the new package, then push the release tag within 2 days. The workflow publishes the real version with provenance, and that publish validates the configuration.

Publishing the final version by hand instead (as happened for the router) works, but the tag then skips that version, so leave the trusted publisher for the next one.

## Verify a release

Use Node 24 or later and the pnpm version pinned by `packageManager` (currently 12.30.1).

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
FORCE_TEST=true TURBO_FORCE=true pnpm check:release
```

`check:release` includes formatting, lint, type checks, browser tests, generated artifact checks, release contracts, builds, React types, agent evaluations, package validation, packed-consumer tests, a production dependency audit, coverage thresholds, three browser engines, story interaction tests against the built Storybook, and end-to-end flows. The publish workflow runs the same command on the tag.

The audit gate fails on high or critical findings. Review lower-severity findings as well, including those in private docs and tooling packages.

## Publish an update

1. Bump the version of each package whose published contents change; leave unchanged packages at their published versions. Update `CHANGELOG.md` with the release date and actual behavior changes. Keep workspace dependency ranges valid and refresh the lockfile with pnpm.
2. Run the release checks against the intended commit and obtain a green CI result on that commit.
3. Confirm every package this tag will publish has npm trusted publishing configured (see [Trusted publishers](#trusted-publishers) for the router and for new packages). The tag-triggered workflow publishes each package whose version is not yet on npm and skips the rest.
4. Tag the reviewed commit using `v<version>`, matching the changelog release heading, and push the tag. `.github/workflows/publish.yml` rebuilds from a clean checkout, runs the full release gate in a separate job with read-only permissions, then rebuilds from the committed lockfile in the OIDC publishing job and publishes with provenance. The publishing job does not consume artifacts or caches from the verification job.
5. Check the registry versions of the released packages and test a fresh application installed from npm, including React event delivery and the MCP executable. Packed-consumer tests verify local tarballs; they cannot prove the registry publication succeeded.
6. Publish release notes and confirm the public docs and Storybook URLs show the actual sites.

If a multi-package publication partially succeeds, inspect npm and resolve the authentication or registry failure, then rerun the publish job. It skips versions already on npm and publishes only the missing packages at the reviewed versions.

## Documentation deployment

GitHub Pages builds docs into `packages/docs/dist` and Storybook into root `storybook-static`. Both builds, uploads, downloads, and entry-point checks must succeed before deployment. Failed or missing artifacts stop the workflow and preserve the previous site.

## Dependency maintenance

The workspace catalog pins direct tools and libraries to stable releases. Keep
Node typings on the Node 24 LTS line, matching CI and the runtime pin, rather than
using typings for APIs available only in Node 26.

Type checking and TypeScript package builds use the native TypeScript 7 compiler
through the `@typescript/native` alias. The `typescript` alias points to
`@typescript/typescript6` for the JavaScript compiler API used by declaration
generation, artifact analysis, and browser-test transforms. TypeScript 7 does not
yet provide that stable API; this follows the
[TypeScript migration guidance](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).

Vite 8 uses Rolldown and Oxc. Build configuration uses `rolldownOptions`, playground
chunk groups use `codeSplitting`, and consumer JSX uses `oxc.jsx`. Legacy Lit
decorator settings come from tsconfig. Declarations use `unplugin-dts/vite`;
accordion declarations retain their public core re-export instead of bundling
core's declarations. See the [Vite migration guide](https://vite.dev/guide/migration).

pnpm configuration lives in `pnpm-workspace.yaml`, with explicit `allowBuilds`
decisions. The one-day release-age policy permits only the exact reviewed
same-day versions listed in `minimumReleaseAgeExclude`. Keep transitive packages
within upstream compatibility ranges; the remaining security overrides cover
API Extractor's pinned minimatch, AJV, and lodash, plus Storybook test runner's
uuid (the patched CommonJS-compatible major). Recheck their necessity with
`pnpm audit` on each upgrade.

After changing versions, run `pnpm outdated -r`, `pnpm peers check`,
`pnpm audit`, a frozen-lockfile install, and the release checks above. Some
upstream test tools still use deprecated packages; do not force incompatible
majors solely to suppress deprecation messages.
