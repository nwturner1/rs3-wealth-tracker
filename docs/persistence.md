# Portfolio persistence

Both games share one versioned browser-storage record. Validation and storage succeed before displayed state or undo history changes. Failed saves preserve previous data. Two-game imports commit atomically.

## Record and migration

`src/storage/portfolio-store.js` owns `rs3-wealth-portfolios`:

```js
{ version: 1, revision, portfolios: { rs3, osrs } }
```

An uninitialized game is `null`. Market/catalog caches, UI preferences and backup/authentication metadata stay outside this record. Backup JSON retains the independent `{ portfolios }` envelope.

An existing canonical record takes precedence. Otherwise startup validates both games' legacy keys and migrates them in one write, retaining the old keys for recovery without updating them again. Invalid records and unsupported versions never replace stored data.

Normalization:

- Adds zero-balance Coins when normal cash is absent, including older version-1 records. Existing cash and investment balances are preserved, and both games normalize in one write.
- Filters history with invalid date shapes or values and retains the last 730 entries.
- Rejects invalid sales, duplicate flips and duplicate non-Coins holdings within one ownership group. Duplicate Coins in a group are merged.

`src/application/portfolio-persistence.js` validates and commits before publishing state. Actions update undo metadata afterward, then queue backups. Imports validate every supplied game before committing.

## Concurrent windows

The editing document holds the origin-wide `rs3-wealth-portfolio-writer` Web Lock. Other windows remain read-only and cannot commit or initialize autosave providers. Close the editing window and reload another to transfer ownership.

Web Locks require a supported browser on HTTPS or localhost and work offline. Without the API, editing stays disabled. `pagehide` releases the lock during closing, reloads and game switches. Back/forward-cache restores reload before editing.

Each commit also checks the raw record against the loaded revision. External changes require reload instead of silent overwrite. This local lock is independent of OneDrive's server-side ETag checks.

## Coins and backup comparison

Zero-balance default Coins do not count as user edits in backup comparisons. Nonzero balances do. File autosave recognizes the previous comparison hash so existing clean links can still restore newer backups after normalization.

Portfolio actions prohibit adding, moving or removing Coins, and both cached and new searches exclude it.

## Verification

Unit tests cover validation, migration, storage failures, stale revisions, writer ownership and undo recovery. Browser tests cover failed-save retries, two-game imports, competing windows, game switching and offline reloads. See [browser checks](../browser-tests/README.md) and the [live OneDrive checklist](onedrive.md#manual-live-testing).
