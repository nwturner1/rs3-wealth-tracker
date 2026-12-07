# RuneScape Wealth Tracker

A simple browser app for keeping track of your RuneScape wealth. It supports RuneScape 3 and Old School RuneScape, with a separate portfolio for each game.

[Open the tracker](https://nwturner1.github.io/rs3-wealth-tracker/)

## What you can do

- Track the items you own, your investments, and active flips.
- Check the latest reported prices from the RuneScape Wiki.
- Record sales and see your profit or loss and percentage return when you enter a cost basis.
- Review your wealth over time and filter sales by date.

Switch games using the button at the top. The app starts with an example portfolio. Restore a backup or clear the example under **Settings** to start your own.

Each game keeps its own price cache. Opening or switching portfolios reuses prices fetched less than five minutes ago; older or missing caches trigger a fresh Wiki request. Automatic refresh checks run every five minutes while the app is open. Pull-to-refresh always requests fresh prices, even when the cache is recent.

Use **Add item** or **Add flip** to search, select a result, and enter its details before adding it. A row's **⋯** menu lets you edit details, record a sale, move a holding, or remove it. Changes save immediately when confirmed. These shared dialogs appear as bottom sheets on phones and centered windows on larger screens. Expand a sale in History to inspect its costs and return. Its menu also lets you delete the record.

Trading has three sub-tabs: **Market Activity**, **Active Flips** and **Long-term Holdings**. It defaults to Market Activity until you choose another sub-tab, then remembers your selection when you leave and return, including after a reload in the same browser session. Long-term Holdings shows one list with **Invested** and **Owned** labels. Use its dropdown to show all holdings or filter by either type. Add items or manage them through a row's actions. Quote freshness and the Wiki source appear together in the footer.

Market Activity uses compact GP values, with exact amounts in tooltips. Instant-buy and instant-sell quote fields show exact GP values. Click a flip or holding card outside its links and controls to expand the latest saved buy/sell reports, ordered newest first. Only one card expands at a time. Expandable cards show a hand pointer on hover, matching sales-history cards. Cards without expansion keep the normal pointer. The cards have no expansion arrows, and keyboard and screen-reader users can use the labelled expansion button. Long-term Holdings hides its instant-buy/sell fields until the card is expanded. Active Flips keeps those fields visible. These reports are the latest available quotes for each side, not a full transaction history.

History shows your current wealth above its chart. The trend appears once snapshots exist for more than one day.

Every portfolio includes Coins. Edit its quantity in Long-term Holdings to set your balance. It cannot be removed or moved and does not appear in item search. Clearing a portfolio resets its balance to zero. RS3 Spirit shards use a fixed 25 GP price and count as Cash when Owned. Their Long-term Holdings cards have no live quote fields or expandable market activity. This fixed-price rule does not apply to OSRS.

Automatic prices use the latest buy/sell midpoint, falling back to a single quote or saved price. Manual prices stay under your control. Stale and unavailable values are identified. Recorded sales show GE tax and net proceeds, with a tax-free direct-trade option. Historical sales remain unchanged. See [valuation and tax rules](docs/valuation-and-tax.md).

## Keeping your data

Your portfolio is saved in your browser. Use **Settings** to save or restore a backup before clearing browser data or moving to another device. One backup can hold both game portfolios.

If a change cannot be saved, your previous portfolio and undo history stay intact. Only one tracker window can edit your data at a time. To edit in another window, close the editing window and reload the other one.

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
- **RuneScape services:** The Wiki receives bulk price/catalog requests. Jagex receives item-image requests containing item IDs, without quantities, costs or full portfolio contents. Coins in both portfolios use a bundled RuneScape 10k stack image, so they load offline without an external image request. The image comes from the [RuneScape Wiki](https://runescape.wiki/w/File:Coins_10000.png).

Local file autosave writes to the file you choose. If it is in a synced folder, that folder's sync client uploads it to its service. You can use local file autosave and manual backups without connecting a Microsoft account through the app.

## Development

For local setup, tests and deployment, see the [development guide](docs/development.md). Contributors can also read the [architecture overview](docs/architecture.md).

Write documentation in plain, natural language. Do not use semicolons in documentation unless they are necessary, such as in code examples or required syntax. Prefer separate sentences or commas in prose.
