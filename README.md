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

**On desktop, prefer local file autosave when your browser supports it.** Under **Settings → Backup → Windows autosave**, choose **Enable autosave** and select a backup file. This is the simpler option: the tracker updates the file directly without a separate Microsoft sign-in. Choose a file in your synced OneDrive folder if you want OneDrive to keep a cloud copy.

**For browsers without local file autosave, particularly mobile browsers, use optional direct OneDrive autosave.** Choose **Settings → Backup → OneDrive autosave → Connect OneDrive** and sign in with a personal Microsoft account. Edits save on this device first, and pending backups survive offline use. Keep or reopen the app online to finish uploads. A closed or suspended mobile app cannot upload in the background. Settings shows pending changes, errors and the last successful backup, with reconnect and retry controls when needed.

Direct OneDrive autosave stores its backup in the application's OneDrive **Apps** folder. To share that backup with desktop file autosave, select that same file in your locally synced OneDrive folder. A backup saved elsewhere is a separate file. Allow OneDrive to finish syncing before switching devices.

Desktop file autosave checks the local file for incoming changes while the app is visible. Price refreshes and automatic snapshots do not rewrite an otherwise unchanged portfolio. They remain saved in the browser and are included with the next portfolio edit. The local file can still lag behind the cloud while the desktop OneDrive client is syncing. For server-checked conflict protection when switching devices, use direct OneDrive autosave on both devices. If you also keep desktop file autosave, a separate file can serve as an additional local backup.

Once connected or linked, opening or returning to the app checks for changes in that backup. A changed backup restores automatically when this device has no unsynced user edits. Automatic price refreshes and wealth snapshots do not prevent this. Active edit dialogs defer restoration until they close. An empty device can adopt an existing backup on its first connection. If both devices have different unsynced edits, or a populated device has never synced with that backup, the app keeps the conflict and manual restore controls.

Manual **Download a copy** and **Choose file** import remain available with either method. **Clear all items** is disabled while either autosave method is enabled.

See [OneDrive setup and live mobile testing](docs/onedrive.md) for authentication, deployment and recovery checks.

If autosave loses file access, a notice appears on the current page with an **Allow file access** button. Changes still save locally while access is paused. Granting access resumes backup updates.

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
