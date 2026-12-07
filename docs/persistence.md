# Portfolio persistence

Both game portfolios are stored together in one versioned browser-storage record. Changes are validated and saved before the displayed portfolio or undo history changes. A failed save keeps the previous data intact. Existing per-game storage migrates automatically, with the old records retained for recovery and no longer updated. Restoring a backup containing both games saves them together.

Only one tracker window can edit data at a time. Other windows show a read-only notice and cannot autosave over the editing window. Close the editing window and reload another window to edit there. This protection uses Web Locks in supported browsers over HTTPS (or localhost), including offline use. If the API is unavailable, the tracker stays read-only. Reloading and switching games release the previous window's lock.

## Record and migration

`src/storage/portfolio-store.js` owns the canonical localStorage key `rs3-wealth-portfolios`. Version 1 contains `{ version, revision, portfolios: { rs3, osrs } }`. An uninitialized game is `null`. Market/catalog caches, UI preferences and authentication/backup metadata remain separate from the portfolio record.

At startup, an existing canonical record takes precedence. Otherwise both games are read from the legacy per-game keys, validated, and migrated in one write. Legacy records are retained for recovery but are never updated after migration. Every initialized portfolio includes a Coins holding with a zero balance if no normal cash balance was present. Existing version-1 records missing that default are normalized and persisted together in one write. Existing balances, including investment balances, are preserved. Invalid portfolio records and unsupported versions fail without replacing stored data. Validation also normalizes supported legacy fields: history entries with an invalid date shape or value are filtered out, history is limited to the last 730 entries, and invalid sales, duplicate flips and duplicate non-Coins holdings within the same ownership group are rejected. Duplicate Coins holdings in the same group are merged.

`src/application/portfolio-persistence.js` validates and commits through the store before publishing application state. Actions record or consume undo metadata only after that call succeeds. Backups are queued after successful publication. Imports validate all supplied games and commit them together. The JSON backup envelope remains `{ portfolios }`, independently of the local record's version and revision.

## Concurrent windows

A document holds the origin-wide `rs3-wealth-portfolio-writer` Web Lock for its editing lifetime. Secondary documents can view saved data but cannot commit or initialize autosave providers. Closing, reloading or switching games releases the lock on `pagehide`. A document restored from the back/forward cache reloads before editing. Browsers without Web Locks fail closed in read-only mode.

Before each commit the store also checks that the raw persisted record matches its loaded revision. External changes require a reload rather than a silent overwrite. Local writer ownership is independent of network connectivity. OneDrive continues to use its existing server ETag conditional-write protection.

## Verification

Unit tests cover validation, storage failures, migration, stale revisions, writer ownership and undo recovery. Browser tests exercise failed editing and undo retries, both-game import in one write, competing documents, game switching and offline reloads. See the [browser testing notes](../browser-tests/README.md) and [OneDrive live testing checklist](onedrive.md#manual-live-testing).

Default zero-balance Coins are ignored by the backup edit signature so normalization cannot make a clean device appear to have unsynced user edits. Nonzero balances remain part of conflict detection. File autosave recognizes the previous comparison hash when checking links created before this change, so existing clean links can still adopt newer backups automatically. Coins cannot be added, moved or removed through portfolio actions, and cached/new item searches exclude it.
