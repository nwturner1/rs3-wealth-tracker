const DRIVE = 'https://graph.microsoft.com/v1.0/me/drive';
const FILE = 'rs3-portfolio-backup.json';
const SELECT = '?$select=id,eTag,size,@microsoft.graph.downloadUrl';
const MAX_BYTES = 10 * 1024 * 1024;

function failure(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

function versionOf(
  item,
  code = 'invalid_response',
  operation = 'backup metadata',
) {
  if (
    typeof item?.id !== 'string' ||
    !item.id.trim() ||
    typeof item.eTag !== 'string' ||
    !item.eTag.trim() ||
    item.eTag.trim() === '*' ||
    /[\r\n]/.test(item.eTag)
  ) {
    throw failure(code, 'OneDrive did not provide a safe file version.', {
      operation,
      reason: 'file_version',
    });
  }
  return { id: item.id, eTag: item.eTag };
}

function downloadUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw failure(
      'invalid_response',
      'OneDrive did not provide a download address.',
      { operation: 'backup download', reason: 'download_missing' },
    );
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    /* handled below */
  }
  // Graph supplies the preauthenticated URL; its hostname varies by storage backend.
  // Never send Microsoft tokens, browser credentials, or referrers to this URL.
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw failure(
      'invalid_response',
      'OneDrive did not provide a safe download address.',
      { operation: 'backup download', reason: 'download_address' },
    );
  }
  return url.href;
}

function retryDelay(response) {
  const value = response.headers.get('Retry-After');
  if (value !== null && value.trim() !== '') {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  return 1000;
}

/** Personal OneDrive app-folder transport. Tokens and preauthenticated URLs never persist. */
export function createOneDriveProvider({
  getToken,
  fetch = globalThis.fetch,
  timeoutMs = 30000,
} = {}) {
  if (typeof getToken !== 'function' || typeof fetch !== 'function')
    throw new TypeError('OneDrive requires getToken and fetch.');

  async function request(
    url,
    {
      operation,
      anonymous = false,
      missing = false,
      missingConflict = false,
      json = false,
      ...init
    } = {},
  ) {
    const token = anonymous ? null : await getToken();
    if (!anonymous && (typeof token !== 'string' || !token))
      throw failure('auth_required', 'Reconnect OneDrive to continue.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          ...init.headers,
          ...(anonymous ? {} : { Authorization: `Bearer ${token}` }),
        },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: controller.signal,
      });
      if (missing && response.status === 404) return null;
      if (
        response.status === 409 ||
        response.status === 412 ||
        (missingConflict && response.status === 404)
      ) {
        throw failure(
          'conflict',
          'The OneDrive backup changed. Restore or resolve it before saving.',
          { status: response.status },
        );
      }
      if (!anonymous && (response.status === 401 || response.status === 403)) {
        throw failure('auth_required', 'Reconnect OneDrive to continue.', {
          status: response.status,
        });
      }
      if (
        response.status === 429 ||
        response.status >= 500 ||
        (anonymous && [401, 403, 404].includes(response.status))
      ) {
        throw failure(
          'transient',
          'OneDrive is temporarily unavailable. Your backup is still pending.',
          { status: response.status, retryAfter: retryDelay(response) },
        );
      }
      if (!response.ok)
        throw failure(
          'remote_error',
          'OneDrive could not complete the backup request.',
          { status: response.status },
        );
      // Bound streamed data before constructing text, including when Content-Length is absent.
      const limit = json ? 64 * 1024 : MAX_BYTES;
      if (Number(response.headers.get('Content-Length')) > limit)
        throw failure('too_large', 'The OneDrive backup is too large.');
      let text;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        const chunks = [];
        let bytes = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > limit) {
              await reader.cancel();
              throw failure('too_large', 'The OneDrive backup is too large.');
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        const data = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) {
          data.set(chunk, offset);
          offset += chunk.byteLength;
        }
        text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      } else {
        text = await response.text();
        if (new TextEncoder().encode(text).byteLength > limit)
          throw failure('too_large', 'The OneDrive backup is too large.');
      }
      if (!json) return text;
      try {
        return JSON.parse(text);
      } catch {
        throw failure(
          'invalid_response',
          'OneDrive returned invalid file information.',
        );
      }
    } catch (error) {
      if (error?.code && typeof error.code === 'string')
        throw Object.assign(error, { operation });
      throw failure(
        'transient',
        'OneDrive is temporarily unavailable. Your backup is still pending.',
        {
          retryAfter: 1000,
          operation,
          reason: controller.signal.aborted ? 'timeout' : 'network',
        },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function appFolder() {
    const item = await request(`${DRIVE}/special/approot`, {
      json: true,
      operation: 'app folder',
    });
    if (typeof item?.id !== 'string' || !item.id.trim())
      throw failure(
        'invalid_response',
        'OneDrive did not provide an app folder.',
        { operation: 'app folder', reason: 'folder_id' },
      );
    return `${DRIVE}/items/${encodeURIComponent(item.id)}:/${FILE}`;
  }

  return {
    id: 'onedrive',
    async read() {
      const path = await appFolder();
      const item = await request(path + SELECT, {
        json: true,
        missing: true,
        operation: 'backup metadata',
      });
      if (item === null) return { text: null, version: null };
      const version = versionOf(item);
      if (
        typeof item.size !== 'number' ||
        !Number.isSafeInteger(item.size) ||
        item.size < 0
      ) {
        throw failure(
          'invalid_response',
          'OneDrive did not provide a valid backup size.',
          { operation: 'backup metadata', reason: 'file_size' },
        );
      }
      if (item.size > MAX_BYTES)
        throw failure('too_large', 'The OneDrive backup is too large.');
      let address = item['@microsoft.graph.downloadUrl'];
      if (typeof address !== 'string' || !address.trim()) {
        // Some responses omit annotations from selected path metadata. Resolve the
        // same file by ID without a projection before treating its URL as missing.
        const full = await request(
          `${DRIVE}/items/${encodeURIComponent(version.id)}`,
          {
            json: true,
            missingConflict: true,
            operation: 'backup metadata',
          },
        );
        const resolved = versionOf(full);
        if (resolved.id !== version.id || resolved.eTag !== version.eTag) {
          throw failure(
            'conflict',
            'The OneDrive backup changed while resolving its download address.',
          );
        }
        address = full['@microsoft.graph.downloadUrl'];
      }
      const text = await request(downloadUrl(address), {
        anonymous: true,
        operation: 'backup download',
      });
      // Do not pair content with a newer version if another client wrote during download.
      const current = versionOf(
        await request(path + SELECT, {
          json: true,
          missingConflict: true,
          operation: 'backup version check',
        }),
        'invalid_response',
        'backup version check',
      );
      if (current.id !== version.id || current.eTag !== version.eTag) {
        throw failure(
          'conflict',
          'The OneDrive backup changed while downloading. Try again.',
        );
      }
      return { text, version };
    },
    async write(text, { version } = {}) {
      if (typeof text !== 'string')
        throw new TypeError('OneDrive backup must be text.');
      if (new TextEncoder().encode(text).byteLength > MAX_BYTES)
        throw failure('too_large', 'The OneDrive backup is too large.');
      let url;
      const headers = { 'Content-Type': 'text/plain; charset=utf-8' };
      if (version === null) {
        url = `${await appFolder()}:/content?@microsoft.graph.conflictBehavior=fail`;
        headers['If-None-Match'] = '*';
      } else {
        const expected = versionOf(version, 'invalid_version');
        url = `${DRIVE}/items/${encodeURIComponent(expected.id)}/content`;
        headers['If-Match'] = expected.eTag;
      }
      const result = versionOf(
        await request(url, {
          method: 'PUT',
          headers,
          body: text,
          json: true,
          missingConflict: true,
          operation: 'backup upload',
        }),
        'invalid_response',
        'backup upload',
      );
      if (version && result.id !== version.id)
        throw failure(
          'invalid_response',
          'OneDrive returned an unexpected file version.',
          { operation: 'backup upload', reason: 'file_id' },
        );
      return { version: result };
    },
  };
}
