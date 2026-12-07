# Development

Use Node.js 24 and npm. Install dependencies and build the bundled Microsoft authentication SDK before serving the project:

```sh
npm ci
npm run build
npm run check
```

Start the local server after building:

```sh
npm run dev
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) in your browser. The server serves `dist/`, the same artifact deployed to GitHub Pages. Rebuild after changing source or static assets, then reload. Alternatively, serve `dist/` with your preferred static server.

Local development uses isolated browser-storage test backups where supported. It does not write to your desktop OneDrive folder or connect to Microsoft. Direct OneDrive sign-in currently requires the published tracker and its registered redirect URI.

## Formatting and commit hooks

`npm ci` installs the Husky pre-commit hook automatically. Each commit runs
Prettier on staged JavaScript, JSON, CSS, HTML, Markdown, YAML and web manifest
files through lint-staged, then includes the formatted changes in the commit.
Unstaged edits in partially staged files are preserved. If formatting fails,
the commit stops so you can fix the error and try again.

```sh
npm run format
npm run format:check
```

Use `format` to format the repository and `format:check` to check it without
changing files. Generated output, dependencies and the npm lockfile are excluded.
The deployment workflow also checks formatting. After installing dependencies
with lifecycle scripts disabled, run `npm run prepare` to enable the hooks.

## Tests

With Node.js 24, npm and Microsoft Edge installed on Windows:

```sh
npm ci
npx playwright install webkit
npm test
npm run test:browser
```

On other platforms, install Chromium and WebKit with `npx playwright install --with-deps chromium webkit` before running the tests. The browser tests use Edge on Windows and include WebKit checks for Safari-style behavior. See the [browser test notes](../browser-tests/README.md) for browser overrides, testing limits and screenshot updates.

Technical details about price requests are in the [Wiki API notes](wiki-api-notes.md).

On Windows PowerShell systems that block `npm.ps1` or `npx.ps1`, use `npm.cmd` and `npx.cmd` for the commands above.

Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, such as `fix: preserve selected Trading tab` or `docs: update backup guidance`.

## Source and deployment

See the [architecture overview](architecture.md) for module boundaries and the [persistence notes](persistence.md) for local data and concurrency rules.

`npm run build` copies `public/` to `dist/`, bundles `src/app.js` and the shared dialog module, and builds MSAL and its isolated redirect bridge. Asset contents determine the generated version and offline cache list. Do not edit generated files or manually change asset-version numbers. `npm run check` validates the artifact, its imports, matching entry/CSS/cache versions, and authentication callback exclusions.

GitHub Actions runs unit tests, the build checks and browser regressions before deploying `dist/`. No source files, documentation, node_modules or development server are deployed. Keep the published OAuth redirect URI unchanged when reorganizing source.

For screenshot capture, build first, then run `node browser-tests/capture-responsive.mjs` or `node browser-tests/capture-install-screenshots.mjs`. Both use the shared static server in `scripts/server.mjs`. Responsive captures go to ignored `test-results/layouts/`; install captures update `public/screenshots/`. Rebuild after regenerating install screenshots so `dist/` includes them.
