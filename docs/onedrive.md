# OneDrive autosave

OneDrive is optional and runs entirely in the browser on GitHub Pages. There is no backend, client secret or paid hosting service. The integration requests only Microsoft Graph delegated `Files.ReadWrite.AppFolder`, alongside MSAL's standard OpenID Connect scopes, for personal Microsoft accounts.

Prefer local file autosave on desktop browsers that support it: it updates a chosen backup directly and avoids a separate Microsoft sign-in. A file in the desktop OneDrive sync folder can still receive cloud protection through OneDrive itself. Direct OneDrive autosave primarily serves browsers without local file autosave, particularly mobile browsers. Its backup lives in the application's OneDrive Apps folder. Desktop file autosave must select that same synced file if both methods are to share a backup.

## Configuration and deployment

The public Entra client ID is `9cefd23f-3946-47aa-969f-da26aab56e1b`, the authority is `https://login.microsoftonline.com/consumers`, and the registered **SPA** callback must remain exactly `https://nwturner1.github.io/rs3-wealth-tracker/redirect.html`. Do not enable an implicit flow or add a client secret. The app uses MSAL Browser 5.31.0's authorization-code flow with PKCE. Work/school accounts and broader file scopes are not supported.

`npm ci`, `npm run build` and `npm run check` produce and validate `dist/`, including locally bundled MSAL and the dedicated redirect bridge. Generated `vendor/` and `dist/` are ignored. The runtime is static JavaScript. No server is deployed. The GitHub Actions workflow runs unit/browser checks and publishes only `dist/`. Its built-in token needs `pages:write` and `id-token:write`. No custom secret is needed. If the Pages source is still set to branch deployment, select **Settings → Pages → Source → GitHub Actions** and rerun the workflow. Local development keeps the tracker and existing test autosave available. Real OneDrive sign-in is restricted to the registered production origin.

The service worker does not intercept `redirect.html`, its bridge script, or any cross-origin authentication/Graph/download request. Callback markup runs only the MSAL bridge, with no tracker initialization, routing or custom OAuth response parsing. The main SDK is cached with the app shell for offline use. Do not add callback or API responses to the precache, or add COOP headers to the callback.

## Behavior and safety

- **Connect** opts in, saves a pending backup locally, and redirects to Microsoft. The account's app folder contains `rs3-portfolio-backup.json` with the existing JSON structure and both game portfolios. No tokens are added to backups. MSAL owns authentication/token caching.
- Each local save immediately updates the durable pending backup. Uploads debounce for 1.5 seconds and run serially. Network failures retain pending data and use bounded backoff. HTTP 429/5xx retry delays are respected. Returning online or to the foreground retries. A closed or suspended mobile app cannot run background uploads: reopen it to finish pending work.
- **Retry OneDrive backup** appears only after a backup error while changes remain pending. Waiting, uploading, offline and successful states do not show it. Authentication failures use Reconnect, and conflicts use the restore workflow.
- An opted-in startup first handles the callback and attempts silent auth. If necessary it makes one top-level `prompt: "none"` attempt while displaying **Restoring OneDrive connection...**. A session guard prevents redirect loops. Existing game/view/filter data stays local. The view and scroll position are retained. Foreground failures never redirect or close a draft. A non-blocking **Reconnect OneDrive** notice offers explicit sign-in.
- Unknown or changed remote data is never automatically replaced. Read metadata/content is validated and version checked. Updates send the original ETag with `If-Match`. Creation requests fail on existing names. Failed conditional writes pause syncing. Download a local copy, then choose **Restore OneDrive backup** if the cloud copy is correct. Restore reuses the existing validation and refuses to replace an active draft or newer local edits.
- Pending backups are bound to the authenticated account. Another account cannot receive a queued backup. Reconnect the original account if notified of an account mismatch. Disconnect stops future uploads, cancels follow-up work, clears this app's sign-in cache, and leaves the cloud file and local portfolio intact. A request already sent to OneDrive may still finish. Disconnect does not sign out other Microsoft apps.
- **Clear all items** is disabled while either cloud or desktop file autosave is enabled. Disconnect/turn off both providers before clearing. Manual import/export and existing desktop file conflict detection remain unchanged.

## Automated verification

`npm test` covers silent/interactive auth boundaries, callback outcomes, loop prevention, editing/offline suppression, account binding, durable/debounced queues, concurrent edits, retry/backoff, validation, read/write conflicts, safe anonymous downloads and conditional Graph requests. `npm run test:browser` covers mocked Microsoft/Graph flows in desktop Chromium, mobile Chromium and WebKit, plus the existing tracker workflows and desktop file autosave. Mocks do not prove Microsoft consent, actual iOS system behavior or service-side ETag enforcement.

## Manual live testing

Use a separate local JSON export before testing. Do not clear site data or reinstall the PWA to refresh the app. That can discard local changes. After deployment, use Update app or relaunch, and confirm the callback and MSAL bundles return HTTP 200.

1. On iPhone Safari, open the published tracker. In Backup settings, connect a **personal** account and consent to the app-folder permission. Confirm the app returns to the same game/view, the restore screen clears, and Settings shows a last successful backup. Repeat in the installed iOS PWA, Android Chrome/installed PWA, and a desktop browser.
2. In OneDrive's **Apps** folder, locate the application's backup. Edit a holding twice quickly: the final quantity should save locally immediately, then appear in the JSON after the debounce. Confirm only the app folder is accessible.
3. Enable airplane mode. Make an edit, reload/reopen the tracker and confirm the edit/pending state remains. Reconnect: while the app is active, the queued JSON should upload without another edit. Repeat by closing the app offline, returning online and reopening it.
4. Expire/revoke the Microsoft session or use browser privacy restrictions. Reload: expect at most one noninteractive top-level reconnect attempt with the themed screen, then the reconnect notice if interaction is needed. Repeated foreground events must not cause redirects. Open an edit draft and switch away/back: the draft must remain intact. Explicit Reconnect should restore syncing without losing pending changes.
5. On a second device using the same account, restore the cloud backup before editing. Change/upload there, then edit on the first device: it must report a conflict and leave the second device's data untouched. Confirm Restore validates/applies both game portfolios only after confirmation. If a draft opens during download, restore must stop.
6. Verify Graph on the real account with **stale ETags** and concurrent creation: an outdated conditional update must return 412 without modifying the file, and two creates of the missing filename must result in one creation and one conflict. Never remove conditions or broaden scopes if Microsoft rejects an operation. Keep the pending local backup and investigate. Provider notes document the API table limitations.
7. Simulate a network error, 429 or 503 in DevTools. Confirm pending data/error status, delayed retry, and eventual success. Disconnect during a pending upload and confirm no later uploads follow. Reconnect with a different personal account and verify the original account's pending backup is blocked.
8. On desktop, enable file autosave and cloud autosave together. Edit, confirm both backups, then disconnect cloud: Clear must stay disabled until file autosave is also off. Verify manual export/import and the file-access renewal notice still work.

## Implementation references

See [authentication notes](onedrive-auth-notes.md) and [Graph transport notes](onedrive-provider-notes.md) for primary Microsoft documentation, cache keys, callback behavior, limits and remaining real-account verification. The provider-neutral queue in `cloud-backup.js` depends only on `read`/conditional `write`. No second cloud provider is implemented.
