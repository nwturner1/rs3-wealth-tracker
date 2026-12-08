# OneDrive autosave

Direct OneDrive is the recommended backup method for switching between desktop and mobile. Connect a personal Microsoft account on each device to share `rs3-portfolio-backup.json` in the app's OneDrive **Apps** folder. It runs entirely in the browser, requesting delegated `Files.ReadWrite.AppFolder` plus MSAL's standard OpenID Connect scopes. See [Privacy](../README.md#privacy) for data destinations.

Local file autosave remains available without Microsoft sign-in through the app. It checks the chosen file every five seconds while visible, but cannot tell whether a desktop sync client has downloaded the latest cloud copy. Price/history-only changes do not trigger file writes. If using both providers, choose a separate local file for the additional backup. Existing file links are not automatically migrated.

## Configuration and deployment

- **Client ID:** `9cefd23f-3946-47aa-969f-da26aab56e1b`
- **Authority:** `https://login.microsoftonline.com/consumers`
- **SPA callback:** `https://nwturner1.github.io/rs3-wealth-tracker/redirect.html` (must match exactly)
- **SDK:** MSAL Browser 5.31.0, authorization-code flow with PKCE

Do not add a client secret, implicit flow or broader file scopes. Work/school accounts are unsupported. Real sign-in requires the registered production origin.

Follow the [development guide](development.md) to build and check `dist/`. GitHub Pages must use **Settings → Pages → Source → GitHub Actions**. The workflow uses its built-in token with `pages:write` and `id-token:write`, without custom secrets.

The callback runs only the MSAL redirect bridge, not the tracker or custom OAuth parsing. The service worker excludes the callback, bridge and cross-origin authentication/Graph/download requests. The main SDK is cached for offline use. Do not precache callback/API responses or add COOP headers to the callback.

## Behavior and safety

- **Connection:** Connect saves a durable pending backup before redirecting to Microsoft. Consent/account selection belongs to Microsoft. Startup processes the callback and checks saved credentials in the background, including after a portfolio switch or reload. Successful silent checks do not show a reconnect banner or blocking restoration screen. The restoration screen appears only when a top-level `prompt:none` attempt is actually needed for a previously connected user; startup waits until authentication finishes before offering Reconnect. A session guard prevents loops. Foreground failures show Reconnect without redirecting or interrupting drafts.
- **Uploads:** Edits save locally first. Pending backups survive reloads and offline use. Uploads debounce for 1.5 seconds and run serially. Retry backoff doubles from 1 second to a 256-second cap, honoring longer HTTP 429/5xx retry delays. Returning online or to the foreground retries. Reopen closed or suspended mobile apps to finish uploads.
- **Restoration:** Startup/foreground checks read the remote backup even without pending uploads. A clean device adopts remote changes automatically, including a new device showing only the example. Quote updates and generated history do not count as user edits. Restoration waits for drafts to close and rechecks local state after downloading. Versions and content, not device clocks, identify changes.
- **Conflicts:** Different local/remote edits or a populated device without a shared baseline require explicit restore. Existing updates send the original ETag with `If-Match`, and creates fail on existing names. Download a local copy before choosing **Restore OneDrive backup**. It confirms and validates supplied portfolios, refusing replacement if a draft or newer edit intervenes. File import and linked-file Restore validate without an extra confirmation dialog.
- **Account ownership:** Queued data is bound to its account. Reconnect that account after a mismatch. Disconnect cancels follow-up work and clears this app's sign-in cache, leaving local data, cloud files and other Microsoft sessions intact. An already-sent request may still finish.
- **Controls:** Settings shows status, errors and last successful backup. Retry appears only after an error with pending data. Authentication errors use Reconnect, and conflicts use Restore. Clear stays disabled until both autosave providers are off. Manual import/export remains available.

## Automated verification

Unit tests cover authentication boundaries, durable queues, account binding, concurrent edits, deadlines, retries, validation and conditional requests. Browser tests cover mocked Microsoft/Graph flows across desktop/mobile Chromium and WebKit, plus SDK initialization and file autosave. They do not prove actual consent, iOS system behavior or server-side ETag enforcement. See [browser checks](../browser-tests/README.md).

## Manual live testing

The user verified stale-ETag rejection (HTTP 412), conflicting offline edits in both device reconnection orders, and desktop/mobile switching. An isolated live test also verified concurrent creation against a unique missing filename: one HTTP 201, one HTTP 409, and no replacement on a further create attempt. That test used concurrent requests in one browser session, not two physical devices. Conflict protection is verified for these scenarios. The checklist below includes regression testing and additional browser/device coverage. See the [recorded results](onedrive-provider-notes.md#live-account-verification).

Export a separate local backup first. After deployment, use Update app or relaunch and confirm the callback/MSAL bundles return HTTP 200. Do not clear site data or reinstall to update, which can discard local changes.

1. **Connect:** Test a personal account in iPhone Safari, installed iOS PWA, Android Chrome/PWA and desktop. Confirm app-folder consent, return to the same game/view, and a successful backup status.
2. **Save:** Locate the backup in OneDrive's Apps folder. Edit a holding twice quickly. Local state updates immediately and the final value uploads after debounce. Confirm access is limited to the app folder.
3. **Offline:** Edit in airplane mode, reload or close, then reopen online. Pending changes must survive and upload while active without another edit.
4. **Authentication:** Revoke/expire the session or apply privacy restrictions. Expect at most one automatic reconnect attempt, then a notice. Foreground events must not redirect or discard drafts. Explicit Reconnect must retain pending changes.
5. **Device switching:** Confirm a new device adopts the cloud backup, and a clean existing device restores changes without uploading old data. Test drafts and edits made during downloads, divergent offline edits, confirmed OneDrive Restore and validated file import/Restore. For linked desktop files, let the sync client finish first. No draft or newer edit may be overwritten.
6. **Conditional writes:** Recheck stale-ETag rejection: the PUT must return 412 without changing content. Using a unique test filename, recheck that concurrent creates yield one success and one conflict, and that a further create attempt leaves the winning content and ETag unchanged. If conditions fail, retain the pending local backup and investigate. Never remove conditions or broaden scopes.
7. **Recovery:** Simulate network errors, 429 and 503. Check status, delayed retries and eventual success. Disconnect during upload and confirm no later uploads. A different account must not receive the original account's pending backup.
8. **Both providers:** Enable cloud and file autosave, edit and confirm both backups. Disconnecting only one must leave Clear disabled. Check manual import/export and file-access renewal.

## Implementation references

[Authentication notes](onedrive-auth-notes.md) cover SDK state and callbacks. [Transport notes](onedrive-provider-notes.md) cover Graph contracts, primary sources and live verification results. The provider-neutral queue in `src/backup/cloud-backup.js` uses `read` and conditional `write`. OneDrive is the only cloud provider.
