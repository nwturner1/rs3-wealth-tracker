# Browser checks

Use Node.js 24 and npm. On Windows with Microsoft Edge installed, run `npm ci`, `npx playwright install webkit`, `npm test`, and `npm run test:browser`. The browser-test command builds the MSAL bundles and deployment files first.

The browser suite uses Microsoft Edge on Windows and includes WebKit mobile checks. Elsewhere, install both engines and their system dependencies with `npx playwright install --with-deps chromium webkit`. Set `PLAYWRIGHT_CHANNEL` to override the Chromium browser channel, for example `chrome` to use an installed Google Chrome. WebKit checks help catch Safari differences but do not replace testing on an actual iPhone.

Each worker serves the built `dist/` app on its own loopback port using `scripts/server.mjs`. Build first when invoking Playwright directly. Browser contexts use isolated storage and synthetic portfolios. Settings, backup restore, navigation, and manifest images are exercised on desktop and mobile layouts. Traces from failures are saved under the ignored `test-results/` directory.

GitHub Actions builds and checks `dist/` once, then shares that artifact with three parallel browser jobs: desktop Chromium, mobile Chromium, and mobile WebKit. Each job runs `npx playwright test --project=<project>` directly to avoid the npm pretest rebuild. Browser downloads are cached by operating system, architecture, engine, and lockfile; Linux system dependencies are installed on every runner, and browser downloads run only on cache misses. Deployment waits for the build and all three browser projects to pass and publishes the same build artifact. Local `npm run test:browser` still builds first.

To regenerate the manifest's example-portfolio images, build first, then run `node browser-tests/capture-install-screenshots.mjs`. Keep manifest dimensions in sync if viewport sizes change.

Structure checks also cover remembered Trading sub-tabs after navigation and reload, card expansion, collapsed holding quote visibility, sales menu spacing from 320px to 1280px, pointer dismissal without losing keyboard focus indicators, and clearing the overflow-trigger highlight after a second tap closes the menu on mobile (including WebKit).

Responsive workflow tests cover search → details → final add, cancel/validation, keyboard focus and reorder, pricing refresh during a draft, sale/undo, game separation, and small viewports. Offline editor checks run with real service workers in Chromium. File autosave checks are Chromium-only.

Tests that require a fresh startup quote clear or expire the game's market cache before reloading. Cached-repricing checks wait for the rendered app instead of a network refresh that is intentionally skipped. The draft-preservation test fast-forwards the clock to the five-minute refresh rather than running every intermediate timer tick.

Atomic persistence checks cover failed edits and undo recovery, both-game backup restoration in one write, and competing windows with lock handoff after reload. Unit tests also cover migration, malformed records, validation and storage failures. Existing legacy-shaped test seeds and assertions use a test-only adapter for the consolidated record. Initial seeds still exercise migration through the real localStorage API.

OneDrive workflow tests mock MSAL and Graph responses, including missing download URLs resolved by file ID. Device-switch checks cover automatic restoration on reload and foreground, empty-device adoption, late example loading, and draft deferral. Linked file-autosave checks also cover external changes on return and reload. A separate smoke test initializes the actual bundled MSAL SDK. These checks do not exercise a real Microsoft account or prove service-side conditional writes. See the [live OneDrive test checklist](../docs/onedrive.md#manual-live-testing) for those checks.

The delayed-file test advances the date on desktop startup, checks that a new snapshot causes no file write, then delivers a mobile backup after startup and verifies automatic restoration without a second focus event. Tests use browser-storage file handles, so native Windows/OneDrive file handling and installed-app crashes still require separate testing.

Run `node browser-tests/capture-responsive.mjs` to capture Dashboard, Trading's three views, History, and the shared editor at 390px, 768px, and 1280px in both light and dark themes. Images are written to the ignored `test-results/layouts/` directory. Keyboard resizing is simulated through the visual viewport API. Hardware keyboard and actual iPhone testing remain separate checks.

The mobile status-bar surface supplies a fixed, full-width opaque background intended to prevent iOS top-edge blur, including when the safe-area inset is zero. It is at least 11px high and cannot intercept taps. The status-bar tests verify theme colors, portrait/landscape geometry, scrolling and navigation. They do not reproduce iOS system compositing. Confirm the installed app on a real iPhone after relaunching the updated app. The fix does not require changing iPhone settings or reinstalling the app. Background: [iOS edge-sampling investigation and device results](https://github.com/rexdotsh/ios-pwa-top-blur).
