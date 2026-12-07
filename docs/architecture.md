# Architecture

The tracker is a client-side JavaScript app deployed as static files. It uses native ES modules in source, the existing esbuild dependency for deployment, Node's test runner for unit checks, and Playwright for browser regressions.

```text
src/
  app.js                     Startup, state publication and service/event coordination
  application/               Portfolio actions, persistence boundary, market data, app updates
  domain/                    Pure portfolio, valuation and tax calculations
  storage/                   Versioned local persistence, migration and writer ownership
  backup/                    Backup format, file autosave and cloud synchronization
    onedrive/                MSAL authentication, Graph transport and redirect entry
  ui/
    views/                   Dashboard, Trading, Holdings, History and backup Settings
    components/              Shared rows, labels, dialogs, search, reorder and pull refresh
    portfolio-handlers.js    View events and messages around portfolio actions
public/                      HTML, CSS, icons, manifest, examples and worker template
scripts/                     Build, asset metadata, artifact checks and local HTTP server
test/                        Unit tests importing production modules directly
browser-tests/               Workflow, accessibility, responsive and offline regressions
docs/                        Developer and integration documentation
```

## Boundaries

Domain functions calculate values without browser APIs. Portfolio actions read the current portfolio through an explicit reader, build detached proposals, and call the supplied commit boundary. They own undo state and update it only after a successful commit. The persistence boundary delegates validation and the single storage write to the portfolio store, then publishes the committed state. UI handlers schedule backups and redraw after successful actions. See [persistence](persistence.md) for the full ordering and migration rules.

Views receive state readers and explicit callbacks rather than importing mutable application state. Dashboard owns selection/hover state. History owns date-filter handlers. Shared item rows, dialogs, item search and gestures are reused across views and screen sizes. Responsive styling stays in one stylesheet under `public/`. Shared dialogs track pointer versus keyboard input so pointer-restored button, summary and select focus has no lingering outline while keyboard focus remains visible. Live-priced position cards share one expanded activity selection; Coins and RS3 Spirit shards have no activity expansion.

Backup parsing and comparison live in `src/backup/format.js`, shared by file and cloud autosave. File access and OneDrive authentication/transport remain separate. The cloud engine handles pending data, retries and conflicts. The OneDrive settings view connects those services to existing controls. Graph ETags, account binding and autosave permission handling retain their existing contracts.

## Navigation state

`src/app.js` coordinates the top-level pages and Trading sub-tabs. Session storage keeps the current page (`rs3-current-page`), last Trading sub-tab (`rs3-trading-page`), holdings filter (`rs3-holdings-filter`) and last specific holding destination (`rs3-holdings-group`). Returning to Trading restores a valid saved sub-tab, defaulting to Market Activity when none is saved. These preferences survive reloads in the same browser session and are shared between game views in that session; they are not part of portfolio backups. Legacy Holdings and trade-group selections are migrated at startup.

## Build and tests

The build emits one application entry and a separately shared dialog module, plus the local MSAL SDK and isolated authentication bridge. `public/sw.js` is a template. The build derives the entry/CSS version and worker cache contents from generated assets, excluding authentication callbacks. App-update checks compare versions for inequality because content-based versions are not chronological.

Unit tests import exported production factories and use injected storage, network, time or minimal DOM adapters. They do not slice or evaluate application source. Browser tests serve `dist/` so they exercise the deployed bundles, asset paths and worker. Legacy-shaped fixture access remains test-only, with initial seeds exercising real migration. Existing OneDrive mocks retain real conditional-write and account checks.

Prefer a focused module when adding functionality. Keep portfolio changes inside the existing persistence boundary, keep UI work in views/components, and run the [development checks](development.md) before changing deployed behavior.
