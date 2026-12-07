# RuneScape Wealth Tracker

A simple browser app for keeping track of your RuneScape wealth. It supports RuneScape 3 and Old School RuneScape, with a separate portfolio for each game.

[Open the tracker](https://nwturner1.github.io/rs3-wealth-tracker/)

## What you can do

- Track the items you own, your investments, and active flips.
- Check the latest reported prices from the RuneScape Wiki.
- Record sales and see your profit or loss and percentage return when you enter a cost basis.
- Review your wealth over time and filter sales by date.

Switch games using the button at the top. The app starts with an example portfolio. Restore a backup or clear the example under **Settings** to start your own.

Use **Add item** or **Add flip** to search, select a result, and enter its details before adding it. A row's **⋯** menu lets you edit details, record a sale, move a holding, or remove it. Changes save immediately when confirmed. These shared dialogs appear as bottom sheets on phones and centered windows on larger screens. Expand a sale in History to inspect its costs and return. Its menu also lets you delete the record.

Trading opens on **Market Activity**, followed by **Active Flips** and **Long-term Holdings**. Long-term Holdings shows one list with **Invested** and **Owned** labels. Use its dropdown to show all holdings or filter by either type. Add items or manage them through a row's actions. Quote freshness and the Wiki source appear together in the footer. History shows your current wealth above its chart. The trend appears once snapshots exist for more than one day.

Automatic prices use the latest buy/sell midpoint, falling back to a single quote or saved price. Manual prices stay under your control. Stale and unavailable values are identified. Recorded sales show GE tax and net proceeds, with a tax-free direct-trade option. Historical sales remain unchanged. See [valuation and tax rules](docs/valuation-and-tax.md).

## Keeping your data

Your portfolio is saved in your browser. Use **Settings** to save or restore a backup before clearing browser data or moving to another device. One backup can hold both game portfolios.

Both game portfolios are stored together in one versioned browser-storage record. Changes are validated and saved before the displayed portfolio or undo history changes. A failed save keeps the previous data intact. Existing per-game storage migrates automatically, with the old records retained for recovery and no longer updated. Restoring a backup containing both games saves them together.

Only one tracker window can edit data at a time. Other windows show a read-only notice and cannot autosave over the editing window. Close the editing window and reload another window to edit there. This protection uses Web Locks in supported browsers over HTTPS (or localhost), including offline use. If the API is unavailable, the tracker stays read-only. Reloading and switching games release the previous window's lock.

**Direct OneDrive autosave is the recommended default on desktop and mobile.** Choose **Settings → Backup → OneDrive autosave → Connect OneDrive** and sign in with a personal Microsoft account. It checks the cloud directly for safer switching between devices, without waiting for a desktop sync client. Connecting is optional and requires your consent. Edits save on this device first, and pending backups survive offline use. Keep or reopen the app online to finish uploads. A closed or suspended mobile app cannot upload in the background. Settings shows pending changes, errors and the last successful backup, with reconnect and retry controls when needed.

**Local file autosave remains an alternative if you prefer not to connect OneDrive.** Where supported, use **Settings → Backup → Local file autosave → Enable autosave** and choose a file. No Microsoft sign-in through the app is needed. Existing file-autosave setups stay enabled until you turn them off.

Direct OneDrive autosave stores its backup in the application's OneDrive **Apps** folder. Use direct OneDrive on each device to share that backup. If you also keep file autosave, prefer a separate file as an additional local backup. Selecting the app-folder file through the desktop sync client still has the local-file synchronization limitations below.

Desktop file autosave checks the local file for incoming changes while the app is visible. Price refreshes and automatic snapshots do not rewrite an otherwise unchanged portfolio. They remain saved in the browser and are included with the next portfolio edit. The local file can still lag behind the cloud while the desktop OneDrive client is syncing. For server-checked conflict protection when switching devices, use direct OneDrive autosave on both devices. If you also keep desktop file autosave, a separate file can serve as an additional local backup.

Once connected or linked, opening or returning to the app checks for changes in that backup. A changed backup restores automatically when this device has no unsynced user edits. Automatic price refreshes and wealth snapshots do not prevent this. Active edit dialogs defer restoration until they close. An empty device can adopt an existing backup on its first connection. If both devices have different unsynced edits, or a populated device has never synced with that backup, the app keeps the conflict and manual restore controls.

Manual **Download a copy** and **Choose file** import remain available with either method. **Clear all items** is disabled while either autosave method is enabled.

See [OneDrive setup and live mobile testing](docs/onedrive.md) for authentication, deployment and recovery checks.

If autosave loses file access, a notice appears on the current page with an **Allow file access** button. Changes still save locally while access is paused. Granting access resumes backup updates.

## Privacy

The app has no developer-run backend, analytics or telemetry. It does not send personal names, email addresses, account identifiers, authentication tokens or portfolio contents to developer-controlled services.

- **Microsoft:** Handles OneDrive sign-in and authentication tokens. If you connect OneDrive, your portfolio backup is sent directly to your OneDrive app folder. Authentication data is managed by MSAL in your browser and Microsoft.
- **GitHub Pages:** Hosts the app files and receives ordinary web requests and hosting metadata, such as your IP address and browser headers. The app does not include portfolio or authentication data in those requests. OAuth responses are processed locally in the browser.
- **RuneScape services:** The Wiki receives bulk price/catalog requests. Jagex receives item-image requests containing item IDs, without quantities, costs or full portfolio contents.

Local file autosave writes to the file you choose. If it is in a synced folder, that folder's sync client uploads it to its service. You can use local file autosave and manual backups without connecting a Microsoft account through the app.

## Run locally

Use Node.js 24 and npm. Install dependencies and build the bundled Microsoft authentication SDK before serving the project:

```sh
npm ci
npm run build
npm run check
```

Serve the project folder with a local web server. For example, if you have Python installed:

```sh
python -m http.server 8765 --bind 127.0.0.1
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) in your browser.

Local development uses isolated browser-storage test backups where supported. It does not write to your desktop OneDrive folder or connect to Microsoft. Direct OneDrive sign-in currently requires the published tracker and its registered redirect URI.

## Tests

With Node.js 24, npm and Microsoft Edge installed on Windows:

```sh
npm ci
npx playwright install webkit
npm test
npm run test:browser
```

On other platforms, install Chromium and WebKit with `npx playwright install --with-deps chromium webkit` before running the tests. The browser tests use Edge on Windows and include WebKit checks for Safari-style behavior. See the [browser test notes](browser-tests/README.md) for browser overrides, testing limits and screenshot updates.

Technical details about price requests are in the [Wiki API notes](docs/wiki-api-notes.md).
