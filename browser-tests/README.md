# Browser checks

Run `npm ci`, `npm test`, and `npm run test:browser`.

The browser suite uses Microsoft Edge on Windows. Elsewhere, install the Chromium test browser with `npx playwright install chromium`. Set `PLAYWRIGHT_CHANNEL` to override the browser channel.

Each worker serves the app on its own loopback port. Browser contexts use isolated storage and synthetic portfolios; Settings, backup restore, navigation, and manifest images are exercised on desktop and mobile layouts. Traces from failures are saved under the ignored `test-results/` directory.

To regenerate the manifest's example-portfolio images, run `node browser-tests/capture-install-screenshots.mjs`. Keep manifest dimensions in sync if viewport sizes change.
