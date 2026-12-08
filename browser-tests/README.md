# Browser checks

Follow [development setup](../docs/development.md) to install Node.js 24, dependencies and browser engines, then run `npm run test:browser`. It builds first. For an existing build, use `npx playwright test`, optionally with `--project=desktop`, `--project=mobile` or `--project=webkit-mobile`.

Chromium projects use Edge on Windows. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome instead. WebKit mobile checks help catch Safari differences but do not replace real iPhone testing.

Each worker serves `dist/` on its own loopback port through `scripts/server.mjs`. Contexts use isolated storage and synthetic portfolios. Failure traces go to ignored `test-results/`.

## CI

GitHub Actions builds and checks `dist/` once, then shares it with three parallel jobs: desktop Chromium, mobile Chromium and mobile WebKit. Jobs invoke Playwright directly to avoid rebuilding. Browser jobs run in the official Playwright container, which includes Chromium, WebKit and their Linux system dependencies. The workflow no longer installs browser dependencies or restores a separate browser cache. Keep the container tag aligned with the Playwright version in `package-lock.json` when upgrading; Node.js 24 and npm dependencies are still set up in each job. Deployment waits for all checks and publishes the tested artifact.

## Coverage and fixtures

- **UI:** Startup keeps placeholder status text hidden while preserving saved-data errors. Item images for both portfolios warm in the background without immediate-use preload hints. Navigation and remembered Trading tabs, item search/edit/sale/undo, independent card expansion, accessible sales disclosures, ordering, date filters, keyboard focus after DevTools return, mobile gestures, quote formatting, manifests and layouts from 320px to 1280px.
- **Welcome:** Both game examples include cash, sample sales and seven daily snapshots with a visible wealth graph without creating a saved portfolio. Start fresh requires confirmation, preserves the other game and respects writer/autosave locks. Restore opens the backup options, and the card disappears after starting or importing a portfolio.
- **CSP:** Both entry pages reject inline/external scripts. Allowed HTTPS requests and dynamic styles remain usable. The existing SDK, mocked OneDrive and offline suites run with the policy enforced. Real-account authentication and storage-host variations still require live checks after policy changes.
- **Persistence:** Failed saves and undo recovery, atomic two-game restore, writer-lock handoff, offline reloads with real Chromium service workers, and Chromium-only file autosave.
- **OneDrive:** Mocked MSAL/Graph flows, actual bundled SDK initialization, account binding, pending uploads, conflicts, and restoration on startup/foreground. Tests cover empty devices, late downloads, open drafts and delayed desktop file synchronization.

Legacy-shaped fixtures use a test-only adapter for the consolidated storage record. Initial seeds still exercise real migration. Tests requiring new startup quotes clear or expire the market cache before reload. Cached-repricing tests wait for rendering rather than a skipped fetch. Timer tests fast-forward to refresh instead of processing every intermediate tick.

Mocks do not prove Microsoft consent or service-side conditional-write enforcement. Browser-storage file handles do not reproduce native Windows/OneDrive file handling or installed-app crashes. Use the [live OneDrive checklist](../docs/onedrive.md#manual-live-testing) for those checks.

## Visual and device checks

See [screenshot commands](../docs/development.md#screenshots) for responsive and install captures. Simulated viewport resizing does not replace hardware-keyboard or real iPhone testing.

The mobile status-bar tests check theme colors, orientation, scrolling, navigation and an opaque, noninteractive surface at least 11px high, even with zero safe-area inset. They cannot reproduce iOS system compositing. After deployment, relaunch the installed iPhone app and inspect its top edge. No settings change or reinstall is required. Background: [iOS edge-sampling investigation](https://github.com/rexdotsh/ios-pwa-top-blur).
