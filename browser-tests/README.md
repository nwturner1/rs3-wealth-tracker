# Browser checks

Run `npm ci`, `npx playwright install webkit`, `npm test`, and `npm run test:browser`.

The browser suite uses Microsoft Edge on Windows and includes WebKit mobile checks. Elsewhere, install both engines with `npx playwright install chromium webkit`. Set `PLAYWRIGHT_CHANNEL` to override the Chromium browser channel. WebKit checks help catch Safari differences but do not replace testing on an actual iPhone.

Each worker serves the app on its own loopback port. Browser contexts use isolated storage and synthetic portfolios; Settings, backup restore, navigation, and manifest images are exercised on desktop and mobile layouts. Traces from failures are saved under the ignored `test-results/` directory.

To regenerate the manifest's example-portfolio images, run `node browser-tests/capture-install-screenshots.mjs`. Keep manifest dimensions in sync if viewport sizes change.
