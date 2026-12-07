// A durable, provider-neutral queue. Providers own authentication and conditional I/O.
export function createCloudBackup({
  provider,
  storage = globalThis.localStorage,
  key = 'rs3-cloud-backup-onedrive',
  serialize,
  validate,
  restore,
  onState = () => {},
  online = () => globalThis.navigator?.onLine !== false,
  now = Date.now,
  sameEdits = (left, right) => left === right,
  canAutoRestore = () => true,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  debounceMs = 1500,
} = {}) {
  let saved = {};
  try {
    saved = JSON.parse(storage.getItem(key) || '{}') || {};
  } catch {
    /* No usable previous queue. */
  }
  let data = {
    enabled: saved.enabled === true,
    accountId: typeof saved.accountId === 'string' ? saved.accountId : null,
    pending: typeof saved.pending === 'string' ? saved.pending : null,
    baseline: saved.baseline || null,
    attempted:
      typeof saved.attempted?.text === 'string' ? saved.attempted : null,
    lastSuccess: saved.lastSuccess ?? null,
    retryAt: Number(saved.retryAt) || null,
    failures: Number(saved.failures) || 0,
  };
  let status = !data.enabled
    ? 'off'
    : data.pending !== null
      ? online()
        ? 'pending'
        : 'offline'
      : 'synced';
  let message = '',
    generation = 0,
    timer = null,
    active = null,
    blocked = false,
    attached = false,
    restoring = false,
    restoreDeferred = false;
  const sameVersion = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Keep the original text as well: hash collisions must never authorize overwriting.
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++)
      h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16);
  }
  const baselineFor = (remote, localText = remote.text) => ({
    hash: hash(remote.text),
    text: remote.text,
    version: remote.version,
    localText,
  });
  const persist = () => storage.setItem(key, JSON.stringify(data));
  const getState = () => ({
    status,
    enabled: data.enabled,
    accountId: data.accountId,
    pending: data.pending !== null,
    lastSuccess: data.lastSuccess,
    retryAt: data.retryAt,
    restoreDeferred,
    message,
  });
  function emit(next = status, detail = '') {
    status = next;
    message = detail;
    try {
      onState(getState());
    } catch {
      /* UI observers cannot invalidate durable writes. */
    }
    return getState();
  }
  function cancelTimer() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function schedule(delay) {
    cancelTimer();
    if (!data.enabled || !attached || !data.accountId || blocked || !online())
      return;
    const session = generation;
    timer = setTimer(
      () => {
        timer = null;
        if (session === generation) return sync();
      },
      Math.max(0, delay),
    );
  }
  function capture() {
    const text = serialize();
    if (text === null) {
      persist();
      return;
    }
    if (typeof text !== 'string')
      throw Error('Backup serializer must return JSON text.');
    data.pending = text;
    persist();
  }
  function enable() {
    data.enabled = true;
    try {
      if (!blocked) capture();
      else persist();
    } catch {
      return emit('error', 'Unable to save the pending backup on this device.');
    }
    emit(!online() ? 'offline' : data.pending === null ? 'synced' : 'pending');
    schedule(debounceMs);
    return getState();
  }
  function attach(accountId) {
    if (!accountId || typeof accountId !== 'string')
      throw Error('An account identity is required.');
    if (
      data.accountId &&
      data.accountId !== accountId &&
      (data.pending !== null || data.baseline)
    ) {
      blocked = true;
      attached = false;
      restoring = false;
      generation++;
      cancelTimer();
      active = null;
      emit(
        'conflict',
        'This backup belongs to another Microsoft account. Reconnect that account to continue.',
      );
      throw Object.assign(Error(message), { code: 'account_mismatch' });
    }
    if (blocked && data.enabled) {
      // Edits remain local while the identity is wrong. Capture them only after
      // the bound identity has returned, before permitting any queued upload.
      try {
        capture();
      } catch {
        attached = false;
        emit(
          'error',
          'Unable to save the latest pending backup on this device.',
        );
        throw Object.assign(Error(message), { code: 'local_persistence' });
      }
    }
    if (data.accountId !== accountId) {
      generation++;
      active = null;
      restoring = false;
      data.baseline = null;
      data.attempted = null;
    }
    data.accountId = accountId;
    blocked = false;
    attached = true;
    persist();
    emit(
      !data.enabled
        ? 'off'
        : !online()
          ? 'offline'
          : data.pending !== null
            ? 'pending'
            : 'synced',
    );
    schedule(data.retryAt ? Math.max(0, data.retryAt - now()) : debounceMs);
    return getState();
  }
  function queue() {
    if (!data.enabled || blocked) return getState();
    try {
      capture();
    } catch {
      return emit('error', 'Unable to save the pending backup on this device.');
    }
    emit(!online() ? 'offline' : data.pending === null ? 'synced' : 'pending');
    schedule(data.retryAt ? Math.max(0, data.retryAt - now()) : debounceMs);
    return getState();
  }
  function valid(text) {
    JSON.parse(text);
    if (validate(text) === false) throw Error('Invalid backup.');
  }
  function failure(error, session) {
    if (session !== generation) return;
    const conflict =
      error.code === 'conflict' || error.status === 409 || error.status === 412;
    if (conflict) {
      emit(
        'conflict',
        'The remote backup changed. Restore it before saving more changes.',
      );
      return;
    }
    if (error.code === 'auth_required') {
      emit('reconnect', 'Reconnect OneDrive to continue backing up.');
      return;
    }
    if (error.code === 'invalid_backup') {
      emit('error', 'The backup is invalid and was not applied.');
      return;
    }
    data.failures++;
    const delay = Math.max(
      Number(error.retryAfter) || 0,
      Math.min(300000, 1000 * 2 ** Math.min(data.failures - 1, 8)),
    );
    data.retryAt = now() + delay;
    try {
      persist();
    } catch {
      /* Keep in-memory pending, never clear it. */
    }
    const operation = [
      'app folder',
      'backup metadata',
      'backup download',
      'backup version check',
      'backup upload',
    ].includes(error.operation)
      ? error.operation
      : 'backup';
    const detail =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status <= 599
        ? `HTTP ${error.status}`
        : error.reason === 'timeout'
          ? 'request timed out'
          : error.reason === 'network'
            ? 'network or browser connection error'
            : error.reason === 'download_address'
              ? 'unrecognized download address'
              : error.reason === 'download_missing'
                ? 'OneDrive did not return a download URL'
                : error.reason === 'file_version'
                  ? 'missing or invalid file version'
                  : error.reason === 'folder_id'
                    ? 'missing app folder ID'
                    : error.reason === 'file_size'
                      ? 'missing or invalid file size'
                      : error.reason === 'file_id'
                        ? 'unexpected file ID'
                        : error.code === 'invalid_response'
                          ? 'invalid response'
                          : error.code === 'too_large'
                            ? 'backup exceeds the size limit'
                            : 'request could not complete';
    emit(
      online() ? 'error' : 'offline',
      online()
        ? `OneDrive ${operation} failed (${detail}). Backup is pending; automatic retry scheduled.`
        : 'Backup is pending. It will retry when a connection is available.',
    );
    schedule(delay);
  }
  function check(text) {
    try {
      valid(text);
    } catch {
      throw Object.assign(Error('Invalid backup'), { code: 'invalid_backup' });
    }
  }
  function sync() {
    cancelTimer();
    if (active) return active;
    if (!data.enabled || !attached || !data.accountId || blocked || restoring)
      return Promise.resolve(getState());
    if (!online())
      return Promise.resolve(
        emit('offline', 'Backup is pending until this device is online.'),
      );
    const session = generation,
      pending = data.pending;
    const current = () => session === generation && data.enabled && !blocked;
    restoreDeferred = false;
    emit('syncing');
    const work = (async () => {
      try {
        if (pending !== null) check(pending);
        const localBefore = serialize();
        const remote = await provider.read();
        if (!current()) return;
        if (remote.text !== null) check(remote.text);
        const base = data.baseline;
        const recoveredAttempt =
          remote.text !== null &&
          remote.text === data.attempted?.text &&
          data.attempted?.accountId === data.accountId;
        const remoteChanged =
          remote.text !== null &&
          (!base ||
            remote.text !== base.text ||
            !sameVersion(remote.version, base.version));
        if (remoteChanged && remote.text !== pending && !recoveredAttempt) {
          const clean = base
            ? sameEdits(localBefore, base.localText ?? base.text)
            : localBefore === null && pending === null;
          if (clean && sameEdits(serialize(), localBefore)) {
            if (!canAutoRestore()) {
              restoreDeferred = true;
              emit(
                data.pending === null ? 'synced' : 'pending',
                'A newer backup is available. Finish editing to restore it automatically.',
              );
              return;
            }
            restoring = true;
            const applied = await restore(remote.text);
            if (!current()) return;
            const expected =
              typeof applied === 'string' ? applied : remote.text;
            const latest = serialize();
            // Restore has already applied. Retain its baseline if persisting the
            // completed state fails, while keeping pending data until it succeeds.
            data.baseline = baselineFor(remote, expected);
            const completed = {
              ...data,
              attempted: null,
              pending: sameEdits(latest, expected) ? null : latest,
              lastSuccess: now(),
              retryAt: null,
              failures: 0,
            };
            storage.setItem(key, JSON.stringify(completed));
            data = completed;
            emit(
              data.pending === null ? 'synced' : 'pending',
              'Newer OneDrive backup restored automatically.',
            );
            if (data.pending !== null) schedule(debounceMs);
            return;
          }
          throw Object.assign(Error('Local and remote changed'), {
            code: 'conflict',
          });
        }
        if (pending === null) {
          if (base && remote.text === null)
            throw Object.assign(Error('Remote disappeared'), {
              code: 'conflict',
            });
          emit('synced');
          return;
        }
        if (base && remote.text !== pending && !recoveredAttempt) {
          if (
            remote.text === null ||
            remote.text !== base.text ||
            hash(remote.text) !== base.hash ||
            !sameVersion(remote.version, base.version)
          ) {
            throw Object.assign(Error('Remote changed'), { code: 'conflict' });
          }
        } else if (
          !base &&
          remote.text !== null &&
          remote.text !== pending &&
          !recoveredAttempt
        ) {
          throw Object.assign(Error('Remote exists'), { code: 'conflict' });
        }
        let result = remote;
        if (remote.text !== pending) {
          if (recoveredAttempt) data.baseline = baselineFor(remote);
          // Persist the authorized payload before dispatch. If the server commits but
          // its response is lost, a retry can recognize this exact content even when
          // a newer local edit has already replaced pending (including after reload).
          data.attempted = { text: pending, accountId: data.accountId };
          persist();
          result = await provider.write(pending, { version: remote.version });
          if (!current()) return;
          // Providers may return either {version} or the version itself.
          result = { text: pending, version: result?.version ?? result };
          if (!result.version)
            throw Error('The provider did not return a backup version.');
        }
        data.baseline = baselineFor({ text: pending, version: result.version });
        const completed = {
          ...data,
          attempted: null,
          pending: data.pending === pending ? null : data.pending,
          lastSuccess: now(),
          retryAt: null,
          failures: 0,
        };
        storage.setItem(key, JSON.stringify(completed));
        data = completed;
        emit(data.pending === null ? 'synced' : 'pending');
        if (data.pending !== null) schedule(debounceMs);
      } catch (error) {
        failure(error, session);
      } finally {
        if (session === generation) restoring = false;
      }
    })();
    active = work.finally(() => {
      if (session === generation) active = null;
    });
    return active;
  }
  async function restoreRemote() {
    cancelTimer();
    if (!data.enabled || !attached || !data.accountId || blocked || restoring)
      return getState();
    if (!online())
      return emit('offline', 'Connect to the internet to restore your backup.');
    // An explicit restore starts a new operation, invalidating an older upload's continuation.
    const previous = active;
    const session = ++generation;
    active = null;
    restoring = true;
    const captured = data.pending;
    emit('syncing');
    try {
      if (previous) await previous;
      if (session !== generation) return getState();
      const remote = await provider.read();
      if (session !== generation) return getState();
      if (remote.text === null)
        return emit('error', 'No remote backup was found.');
      check(remote.text);
      // Do not replace local edits made while the download was in flight.
      if (data.pending !== captured)
        return emit(
          'conflict',
          'Local data changed during restore. Try restoring again.',
        );
      const applied = await restore(remote.text);
      if (session !== generation) return getState();
      data.baseline = baselineFor(
        remote,
        typeof applied === 'string' ? applied : remote.text,
      );
      const completed = {
        ...data,
        attempted: null,
        pending:
          data.pending === captured || data.pending === remote.text
            ? null
            : data.pending,
        lastSuccess: now(),
        retryAt: null,
        failures: 0,
      };
      storage.setItem(key, JSON.stringify(completed));
      data = completed;
      emit(data.pending === null ? 'synced' : 'pending');
      if (data.pending !== null) schedule(debounceMs);
    } catch (error) {
      failure(error, session);
    } finally {
      if (session === generation) restoring = false;
    }
    return getState();
  }
  function disconnect() {
    generation++;
    cancelTimer();
    active = null;
    blocked = false;
    attached = false;
    restoring = false;
    restoreDeferred = false;
    data.enabled = false;
    data.retryAt = null;
    try {
      persist();
    } catch {
      return emit('error', 'Unable to save backup settings on this device.');
    }
    return emit('off');
  }
  // A persisted identity is a binding, not proof of the current authenticated identity.
  // attach() confirms the identity and schedules any durable retry after reload.
  return { enable, attach, queue, sync, restoreRemote, disconnect, getState };
}
