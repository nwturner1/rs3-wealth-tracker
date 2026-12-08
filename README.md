# RuneScape Wealth Tracker

Track RuneScape 3 and Old School RuneScape wealth in separate portfolios.

[Open the tracker](https://nwturner1.github.io/rs3-wealth-tracker/)

## Getting started

Switch games with the button at the top. Item images for both saved portfolios (or their examples when absent) preload in the background at startup. Each game opens with example holdings, cash, sales and seven daily wealth snapshots so the History graph is populated. Use the welcome card to **Start fresh** with zero Coins after confirmation, or **Restore a backup** through the existing backup options. You can keep exploring the example until you’re ready.

- **Dashboard:** See total wealth, Cash, Owned items, Investments and GE trading capital, with an allocation chart showing how your wealth is distributed.
- **Trading:** View Market Activity, Active Flips and Long-term Holdings. Add items with **Add item** or **Add flip**, filter holdings by Owned or Invested, and use each row's **⋯** menu to manage it. Item cards expand independently so you can compare several at once. The app remembers your selected Trading tab within the browser session.
- **Prices:** Expand item cards for timestamps beneath the latest saved buy/sell quotes and older saved records below, without repeating the latest quotes. Expanded Active Flips also show net margin per item (instant buy minus GE tax minus instant sell) and net ROI (net margin divided by instant sell), using the selected game's GE tax rules. Expanded Long-term Holdings show estimated net profit/loss for the full holding, net ROI after GE tax, and cost basis. These details are available independently of pricing warnings; missing cost hides the performance metrics and cost details. A missing price makes performance unavailable, and zero cost makes ROI unavailable. Automatic valuations use the midpoint, a single available quote or a saved price. Manual prices stay unchanged, and stale or missing prices are labelled. Each game reuses prices fetched within five minutes. Automatic checks run every five minutes and update the price footer quietly. Mobile pull-to-refresh always fetches fresh prices and shows its refresh indicator until complete. Failed refreshes show a visible error.
- **Cash:** Edit the permanent Coins holding to set your balance. Owned RS3 Spirit shards count as Cash at a fixed 25 GP each. This rule does not apply to OSRS.
- **History:** Review wealth snapshots and filter recorded sales by date. Sales show GE tax and net proceeds, with a tax-free direct-trade option. Enter a cost basis to see profit and return. Use View details or Hide details in a sales card menu to expand or collapse its breakdown. The wealth trend appears after snapshots exist for more than one day.

Confirmed edits save immediately. See [valuation and tax rules](docs/valuation-and-tax.md) for calculation details.

## Saving and backups

Portfolios save in your browser. Back up before clearing browser data or changing devices. One backup can contain both games. Only one window can edit at a time. Close that window and reload another to transfer editing access. Failed saves preserve your previous portfolio and undo history.

Manage backups in **Settings → Backup**:

- **OneDrive autosave (recommended):** Connect a personal Microsoft account on each device to share the backup in the app's OneDrive **Apps** folder, with server-checked conflict protection. Edits save locally first, and pending uploads survive offline use. Keep or reopen the app online to finish uploads. Closed or suspended mobile apps cannot upload in the background.
- **Local file autosave:** Where supported, choose a backup file without connecting a Microsoft account through the app. A desktop sync client may lag behind the cloud, so prefer direct OneDrive for switching devices. If using both methods, choose a separate file for the additional local backup. Use **Allow file access** if access expires. Edits continue saving locally while access is paused.
- **Manual backups:** Use **Download a copy** or **Choose file** with either autosave method or on their own.

Opening or returning to the app checks the linked backup. Remote changes restore automatically when there are no unsynced local edits, waiting until any open edit dialog closes. Conflicting edits require manual resolution. Settings shows backup status and recovery controls. **Clear all items** stays disabled while either autosave method is enabled.

See the [OneDrive guide](docs/onedrive.md) for setup, synchronization limits and recovery details.

## Privacy

The app has no developer-run backend, analytics or telemetry. Portfolio and authentication data are not sent to developer-controlled services.

- **Microsoft** handles optional OneDrive sign-in and receives backups directly in the app folder. MSAL manages authentication in your browser.
- **GitHub Pages** hosts the app and receives ordinary hosting metadata, including IP addresses and browser headers, without portfolio or authentication data. OAuth responses are processed locally.
- **RuneScape Wiki and Jagex** receive bulk price/catalog requests and item-image requests respectively. Image requests include item IDs, without quantities, costs or full portfolios. Both games use a bundled [Wiki 10k Coins image](https://runescape.wiki/w/File:Coins_10000.png).

Local file autosave writes to your chosen file. If its folder is synced, that folder's sync service handles uploads. Manual and local file backups do not require Microsoft sign-in through the app.

## Development

See the [development guide](docs/development.md) for setup, tests and deployment, and the [architecture overview](docs/architecture.md) for code organization.

Keep documentation plain and concise. Prefer separate sentences or commas over semicolons, except where required by code or syntax.
