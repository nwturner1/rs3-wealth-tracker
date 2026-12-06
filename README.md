# RuneScape Wealth Tracker

A simple browser app for keeping track of your RuneScape wealth. It supports RuneScape 3 and Old School RuneScape, with a separate portfolio for each game.

[Open the tracker](https://nwturner1.github.io/rs3-wealth-tracker/)

## What you can do

- Track the items you own, your investments, and active flips.
- Check the latest reported prices from the RuneScape Wiki.
- Record sales and see your profit or loss and percentage return when you enter a cost basis.
- Review your wealth over time and filter sales by date.

Switch games using the button at the top. The app starts with an example portfolio; restore a backup or clear the example under **Settings** to start your own.

## Keeping your data

Your portfolio is saved in your browser. Use **Settings** to save or restore a backup before clearing browser data or moving to another device. One backup can hold both game portfolios.

Where supported, you can enable autosave to a backup file in your OneDrive folder. Restore the latest backup before editing on another device.

## Run locally

There is no build step. Serve the project folder with a local web server. For example, if you have Python installed:

```sh
python -m http.server 8765 --bind 127.0.0.1
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) in your browser.

## Tests

With Node.js and npm installed:

```sh
npm ci
npx playwright install webkit
npm test
npm run test:browser
```

The browser tests use Edge on Windows and include WebKit checks for Safari-style behavior. See the [browser test notes](browser-tests/README.md) for other platforms and screenshot updates.

Technical details about price requests are in the [Wiki API notes](docs/wiki-api-notes.md).
