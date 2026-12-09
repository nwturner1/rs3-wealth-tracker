# Architecture

A static browser app using native ES modules, esbuild, Node's test runner and Playwright.

```text
src/
  app.js                     Startup, state publication and service coordination
  application/               Actions, persistence boundary, market data, app updates
  domain/                    Pure portfolio, valuation and tax calculations
  storage/                   Versioned records, migration and writer ownership
  backup/                    Backup format, file autosave and cloud synchronization
    onedrive/                MSAL, Graph transport and redirect entry
  ui/
    views/                   Dashboard, Trading, Holdings, History and Settings
    components/              Rows, labels, dialogs, search, reorder and pull refresh
    portfolio-handlers.js    View events and action messages
public/                      HTML, CSS, icons, manifest, examples, worker template
scripts/                     Build, asset metadata, checks and static server
test/                        Unit tests importing production modules
browser-tests/               Workflow, accessibility, responsive and offline tests
docs/                        Developer and integration guides
```

## Boundaries

Domain code has no browser dependencies. Actions build detached proposals and commit through the [persistence boundary](persistence.md), updating undo state only after success. UI handlers then queue backups and redraw.

Views receive state readers and explicit callbacks, not mutable application state. Dashboard owns chart interaction, History owns date filters, and shared components handle rows, dialogs and gestures. Drag ghosts retain the source card's expanded or collapsed quote appearance after moving outside the list. `public/style.css` owns responsive styling. Dialogs distinguish pointer and keyboard focus. Live-priced cards share one expanded activity selection, excluding Coins and RS3 Spirit shards.

`src/backup/format.js` parses and compares backups for both providers. File access and OneDrive authentication/transport remain separate from the cloud queue, which owns pending data, retries and conflicts. The settings view connects them to controls. See [OneDrive](onedrive.md) for account, permission and conditional-write contracts.

## Navigation state

`src/app.js` coordinates pages and Trading tabs. Session storage holds:

| Key                   | Purpose                                         |
| --------------------- | ----------------------------------------------- |
| `rs3-current-page`    | Current top-level page                          |
| `rs3-trading-page`    | Last Trading tab, defaulting to Market Activity |
| `rs3-holdings-filter` | Holdings filter                                 |
| `rs3-holdings-group`  | Last specific holding destination               |

Preferences survive reloads, are shared between games within the session and are excluded from backups. Startup migrates legacy Holdings and trade-group selections.

Scroll offsets are kept in memory per top-level page: Dashboard, Trading, History and Settings. Market Activity, Active Flips and Long-term Holdings share the Trading offset; positions reset on reload.

## Build and tests

The build emits the app, shared dialog, local MSAL SDK and isolated authentication bridge. Generated asset contents determine entry/CSS versions and the worker cache, excluding authentication callbacks. Update checks compare version inequality because content-derived versions are not chronological.

Unit tests import production factories with injected storage, network, time or minimal DOM adapters. They do not evaluate slices of application source. Browser tests serve the deployed `dist/` bundles and exercise migrations through test-only legacy fixtures.

Keep new code in focused modules and portfolio writes inside the persistence boundary. See [development](development.md) and [browser checks](../browser-tests/README.md) for validation.
