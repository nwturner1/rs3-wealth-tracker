# OneDrive provider transport

`createOneDriveProvider({ getToken, fetch })` uses native fetch and delegated personal-account access. Authentication must request only `Files.ReadWrite.AppFolder`. The provider never requests scopes, stores credentials, or falls back to broader access. `read()` returns `{text, version: {id, eTag}}`, or `{text:null, version:null}` for a missing backup. `write(text, {version})` returns `{version:{id,eTag}}`. Creation requires an explicit `version:null`. Omitted or malformed versions cannot silently become unconditional writes.

The fixed backup is `rs3-portfolio-backup.json`. Each path-based operation resolves `/me/drive/special/approot`, which also initializes the app folder. Only a missing child is considered an absent backup. A missing drive/app-folder request remains an error. Existing files are written by item ID with the original `If-Match` verbatim. New files use the app-folder child path, `?@microsoft.graph.conflictBehavior=fail`, and `If-None-Match:*`. There is no retry with replacement or creation after a failed conditional update. Successful HTTP responses without an ID and nonempty ETag fail closed. A response for a different ID also fails.

Browser downloads use selected `@microsoft.graph.downloadUrl` metadata instead of authenticated `/content` redirects. Download URLs come only from authenticated Graph metadata, must use HTTPS and must not contain embedded credentials or a custom port. No hostname allowlist is imposed because Microsoft storage backends vary. These requests omit Authorization and credentials, suppress referrers, disallow redirects, and disable cache. If selected path metadata omits the download URL, full metadata is requested by file ID and its ID/ETag must match before downloading. Metadata is read again after downloading so text is never associated with a changed ETag. Tokens are sent only to fixed Graph URLs. No network/service error bodies or preauthenticated URLs appear in generated errors.

Each request, including response consumption, has a 30-second abort deadline. Incoming and outgoing backups are limited to 10 MiB of UTF-8 bytes. Metadata responses are limited to 64 KiB. Incoming streams are bounded even without Content-Length. JSON backup validation belongs to the queue/caller, not this transport.

409/412 and disappearance of an expected version map to `conflict`. Graph 401/403 map to `auth_required`. 429/5xx, network failures, timeouts, and expired anonymous download links map to `transient`. The provider converts Retry-After seconds or an HTTP date into a `retryAfter` delay in milliseconds, with a 1000 ms fallback. The transport does not automatically repeat an uncertain write. The queue re-reads on its next attempt. It also reads on startup and foreground checks without requiring pending uploads, allowing a clean device to adopt changed remote content. User-edit comparison and the editing guard belong to the queue and app adapter, not this transport.

## Primary documentation checked December 6, 2026

- [Using app folder](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder): delegated AppFolder scope limits access to the app folder, whose driveItem supports file uploads. This dedicated documentation establishes the permission boundary. Generic upload permission tables list broader scopes and omit this special case. Broader scopes must not be added as a workaround.
- [driveItem instance attributes](https://learn.microsoft.com/en-us/graph/api/resources/driveitem?view=graph-rest-1.0): PUT defaults to replacement, and `@microsoft.graph.conflictBehavior` belongs in the URL. This provider explicitly requests `fail`.
- [Upload small files](https://learn.microsoft.com/en-us/graph/api/driveitem-put-content?view=graph-rest-1.0): documented existing-ID and new-child content endpoints. The current page omits an explicit If-Match request-header entry. The provider sends the required conditional header. Mocked tests demonstrate the client contract, not a service-side atomicity guarantee.
- [Download content in JavaScript](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0): authenticated /content redirects conflict with browser preflight. Preauthenticated download URLs need no Authorization.
- [Upload sessions](https://learn.microsoft.com/en-us/graph/api/driveitem-createuploadsession?view=graph-rest-1.0): session creation documents If-Match and final name conflicts, but adds another service operation and permission compatibility surface. The provider uses simple content uploads for bounded backups.

## Live-account verification

User-reported manual results recorded December 7, 2026:

- Microsoft Graph returned HTTP 412 for an upload using a stale `If-Match` ETag.
- Two devices edited portfolios offline. Reconnecting Device A, then Device B, correctly detected a conflict.
- Repeating the offline-edit test with Device B reconnecting first also correctly detected a conflict.

All three passed. Stale writes and conflicting offline changes did not silently overwrite newer backups in these scenarios. Desktop/mobile switching and live phone backup were also verified. Conflict protection is verified for these reported scenarios. Preserve the conditional-write implementation and use these cases as regression checks after synchronization changes, including localStorage migrations.

### Isolated live concurrent-creation check

On December 7, 2026, a live browser test used the connected personal account and a unique `rs3-concurrent-create-test-<UUID>.json` filename in the app folder. It did not read, replace or delete the production backup.

- Two reads confirmed the test filename was absent (HTTP 404).
- Two concurrent PUT requests used `@microsoft.graph.conflictBehavior=fail` and `If-None-Match: *`. One returned HTTP 201 and the other HTTP 409.
- Downloaded content matched the winning request's synthetic payload.
- A further create-only PUT returned HTTP 409. Read-back confirmed the existing content and ETag were unchanged.

This verifies the live creation-conflict contract for two concurrent requests from one signed-in browser session. It is not a claim that two physical devices or every browser permutation were tested. The synthetic test file was retained in the app folder.

### Remaining live coverage

Coverage of every browser permutation is not established by these results. Preserve the verified cases as regressions and use the [manual live checklist](onedrive.md#manual-live-testing) for additional coverage.

Automated transport tests cover direct download URLs, the full-metadata fallback and client-side conditional requests; they do not independently establish service-side behavior. Do not remove conditions or broaden scopes.
