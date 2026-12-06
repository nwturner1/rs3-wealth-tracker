# Browser checks

Run `npm ci`, `npx playwright install webkit`, `npm test`, and `npm run test:browser`.

The browser suite uses Microsoft Edge on Windows and includes WebKit mobile checks. Elsewhere, install both engines with `npx playwright install chromium webkit`. Set `PLAYWRIGHT_CHANNEL` to override the Chromium browser channel. WebKit checks help catch Safari differences but do not replace testing on an actual iPhone.

Each worker serves the app on its own loopback port. Browser contexts use isolated storage and synthetic portfolios; Settings, backup restore, navigation, and manifest images are exercised on desktop and mobile layouts. Traces from failures are saved under the ignored `test-results/` directory.

To regenerate the manifest's example-portfolio images, run `node browser-tests/capture-install-screenshots.mjs`. Keep manifest dimensions in sync if viewport sizes change.

Responsive workflow tests cover search → details → final add, cancel/validation, keyboard focus and reorder, pricing refresh during a draft, sale/undo, game separation, and small viewports. Offline editor checks run with real service workers in Chromium. File autosave checks are Chromium-only.

Run `node browser-tests/capture-responsive.mjs` to capture Dashboard, Trading's three views, History, and the shared editor at 390px, 768px, and 1280px in both light and dark themes. Images are written to the ignored `test-results/layouts/` directory. Keyboard resizing is simulated through the visual viewport API; hardware keyboard and actual iPhone testing remain separate checks.

The mobile status-bar surface supplies a fixed, full-width opaque background for iOS edge sampling, including when the safe-area inset is zero. Its minimum 11px height exceeds WebKit's 10px solid-background sampling threshold; it cannot intercept taps. The status-bar tests verify theme colors, portrait/landscape geometry, scrolling and navigation. They do not reproduce iOS system compositing: confirm the installed app on a real iPhone after relaunching the updated app. No settings changes or reinstall are required. Background: [iOS edge-sampling investigation and device results](https://github.com/rexdotsh/ios-pwa-top-blur).
