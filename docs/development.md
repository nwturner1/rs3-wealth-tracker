# Development

Use Node.js 24 and npm:

```sh
npm ci
npm run build
npm run check
npm run dev
```

Open [localhost:8765](http://127.0.0.1:8765/). The server serves `dist/`, the deployed artifact. Rebuild and reload after source or asset changes. Local development uses isolated browser-storage test backups, not your desktop OneDrive folder. Real Microsoft sign-in requires the registered production origin.

On PowerShell systems that block `npm.ps1` or `npx.ps1`, use `npm.cmd` and `npx.cmd`.

## Checks and commits

```sh
npm run format:check
npm test
npm run test:browser
```

Install browser engines first:

- Windows with Edge installed: `npx playwright install webkit`
- Other platforms: `npx playwright install --with-deps chromium webkit`

`npm run test:browser` builds before testing. See [browser checks](../browser-tests/README.md) for engine overrides, CI and testing limits.

`npm run format` applies Prettier. Generated output, dependencies and the lockfile are excluded. The Husky pre-commit hook formats staged files through lint-staged, preserves unstaged edits and stops the commit on failure. If dependencies were installed with lifecycle scripts disabled, run `npm run prepare` to enable hooks.

Use [Conventional Commits](https://www.conventionalcommits.org/), such as `fix: preserve selected Trading tab`. Keep documentation plain and concise.

## Build and deployment

`npm run build` copies `public/` into `dist/` and bundles the application, shared dialog, MSAL SDK and isolated redirect bridge. Asset contents determine versions and the offline cache list. Do not edit generated files or manually change version numbers. `npm run check` validates asset paths, imports, versions and authentication callback exclusions.

GitHub Actions builds once, runs unit and browser checks, then deploys only `dist/`. Pushes changing only Markdown files or files under `docs/` skip the workflow. Mixed code/documentation changes still run it, and manual runs remain available. The browser projects run in parallel against that same artifact. Keep the production OAuth redirect URI unchanged when reorganizing source.

For module boundaries, storage rules and price requests, see [architecture](architecture.md), [persistence](persistence.md) and [Wiki API notes](wiki-api-notes.md).

## Content Security Policy

Both the tracker and authentication callback declare a CSP immediately after the charset. Scripts and workers load only from this origin. Inline scripts, eval, plugins, base-URL changes and native form submissions are blocked. Images come from local assets or Jagex, and authentication frames may use this origin, `login.microsoftonline.com` or `login.live.com`.

Inline styles remain allowed for charts, dialogs and gestures. HTTPS connections remain allowed because Graph supplies preauthenticated download URLs on variable storage hosts. This deliberately preserves the verified transport contract rather than adding a download-host allowlist. The policy restricts script execution but does not provide a narrow network-exfiltration boundary.

The meta policy cannot provide report-only mode or `frame-ancestors`. Do not add unsupported directives or COOP headers to the MSAL callback. Build checks verify the core restrictions, and browser tests exercise blocking, permitted requests, MSAL initialization and offline use. After policy changes, repeat real-account sign-in, token renewal and backup download/upload checks before treating the policy as verified on those flows.

## Screenshots

Build before running either capture script:

- `node browser-tests/capture-responsive.mjs` writes light/dark layouts at 390px, 768px and 1280px to ignored `test-results/layouts/`.
- `node browser-tests/capture-install-screenshots.mjs` updates `public/screenshots/`. Keep manifest dimensions aligned with viewport changes and rebuild afterward.

Both use `scripts/server.mjs`.
