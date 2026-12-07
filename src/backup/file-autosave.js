import { setBackupClearLock } from '../ui/components/backup-controls.js';
// Autosave must update the selected file. The separate restore picker only reads.
const fileAccess = { mode: 'readwrite' };
const filename = 'rs3-portfolio-backup.json';
export const backupPickerOptions = {
  id: 'rs3-backup',
  types: [
    { description: 'JSON backup', accept: { 'application/json': ['.json'] } },
  ],
};

import { backupEditSignature, sameBackupEdits } from './format.js';
export async function pickBackupFile(openPicker) {
  const [handle] = await openPicker(backupPickerOptions);
  return handle ? handle.getFile() : null;
}

export function usesSharedBackup(location) {
  return (
    location.origin === 'https://nwturner1.github.io' &&
    location.pathname.startsWith('/rs3-wealth-tracker/')
  );
}

function backupStore(name) {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return async (mode, operation) => {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', mode);
      const request = operation(tx.objectStore('settings'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  };
}

async function checksum(text) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function setupBackupAutosave({
  serialize,
  restore,
  previewFile,
  canAutoRestore = () => true,
}) {
  const panel = document.getElementById('backupAutosave');
  if (
    !panel ||
    (!previewFile && typeof window.showSaveFilePicker !== 'function') ||
    !window.indexedDB ||
    !window.crypto?.subtle
  )
    return () => {};

  const choose = document.getElementById('chooseAutoBackup');
  const resume = document.getElementById('resumeAutoBackup');
  const accessNotice = document.getElementById('autosaveAccessNotice');
  const resumeNotice = document.getElementById('resumeAutoBackupNotice');
  const restoreFile = document.getElementById('restoreAutoBackup');
  const stop = document.getElementById('stopAutoBackup');
  const message = document.getElementById('autoBackupStatus');
  panel.hidden = false;

  let link = null,
    busy = false,
    queued = false,
    conflict = false,
    permissionNeeded = false;
  const startupText = serialize();
  const editHash = async (text) =>
    text === null ? null : checksum(backupEditSignature(text));
  const transaction = backupStore(
    previewFile ? 'rs3-preview-backup-settings' : 'rs3-backup-settings',
  );
  const tell = (text) => {
    message.textContent = text;
  };
  const read = async (handle) => (await handle.getFile()).text();
  function showControls() {
    choose.textContent = previewFile
      ? 'Enable test autosave'
      : link
        ? 'Choose another file'
        : 'Enable autosave';
    choose.hidden = !!(previewFile && link);
    resume.hidden = !link || !permissionNeeded;
    accessNotice.hidden = !link || !permissionNeeded;
    resumeNotice.disabled = busy;
    restoreFile.hidden = !link || !conflict || permissionNeeded;
    stop.hidden = !link;
    setBackupClearLock(
      'file',
      link
        ? 'Turn off autosave before clearing all items.'
        : busy
          ? 'Checking autosave before clearing items…'
          : null,
    );
    for (const button of [choose, resume, restoreFile, stop])
      button.disabled = busy;
  }
  async function remember(record) {
    const saved =
      previewFile && record
        ? { hash: record.hash, editHash: record.editHash }
        : record;
    await transaction('readwrite', (store) =>
      saved ? store.put(saved, 'backup') : store.delete('backup'),
    );
    link = record;
  }
  function changedOnDisk() {
    conflict = true;
    tell(
      previewFile
        ? 'Test autosave paused. Restore the linked test backup to continue.'
        : 'Autosave paused. The shared backup differs. Download a copy to keep local changes before restoring the shared file.',
    );
  }
  async function checkPermission() {
    permissionNeeded =
      (await link.handle.queryPermission(fileAccess)) !== 'granted';
    if (permissionNeeded) tell('Allow file access to resume autosave.');
    return !permissionNeeded;
  }
  async function sync({ readOnly = false } = {}) {
    if (!link || !(await checkPermission())) return;
    const { handle, hash } = link;
    const beforeRead = serialize();
    const existing = await read(handle),
      data = serialize();
    const existingHash = await checksum(existing);
    if (existing === data) {
      if (hash !== existingHash || !link.editHash)
        await remember({
          handle,
          hash: existingHash,
          editHash: await editHash(data),
        });
      conflict = false;
      tell('Autosave on · ' + handle.name);
      return;
    }
    let clean = data === null;
    const currentEditHash = await editHash(data);
    if (link.editHash) {
      clean = currentEditHash === link.editHash;
      // Older links included the zero-balance Coins row in their edit hash.
      if (!clean && data !== null)
        clean =
          (await checksum(
            backupEditSignature(data, { includeDefaultCoins: true }),
          )) === link.editHash;
    } else if (
      hash &&
      startupText !== null &&
      (await checksum(startupText)) === hash
    )
      clean = sameBackupEdits(data, startupText);
    if (existingHash !== hash && existing !== '') {
      if (!clean || !sameBackupEdits(serialize(), beforeRead)) {
        changedOnDisk();
        return;
      }
      if (!canAutoRestore()) {
        tell(
          'A newer backup is available. Finish editing to restore it automatically.',
        );
        return;
      }
      // Recheck after hashing and before replacing any local data.
      if (!sameBackupEdits(serialize(), data)) {
        changedOnDisk();
        return;
      }
      let applied;
      try {
        applied = restore(existing);
      } catch {
        changedOnDisk();
        tell('Autosave paused. The shared file could not be restored.');
        return;
      }
      await remember({
        handle,
        hash: existingHash,
        editHash: await editHash(
          typeof applied === 'string' ? applied : existing,
        ),
      });
      conflict = false;
      tell('Newer shared backup restored automatically · autosave on');
      return;
    }
    if (data === null) {
      if (previewFile)
        tell('Test autosave on · saves after you start a portfolio');
      return;
    }
    if (existingHash !== hash) {
      changedOnDisk();
      return;
    }
    // A desktop sync client may still be downloading a newer cloud file. Do not
    // turn background price/history refreshes into uploads of an old portfolio.
    if (clean) {
      if (!link.editHash)
        await remember({ handle, hash, editHash: currentEditHash });
      conflict = false;
      tell('Autosave on · ' + handle.name);
      return;
    }
    if (readOnly) return;

    const dataHash = await checksum(data);
    const stream = await handle.createWritable({ mode: 'exclusive' });
    try {
      await stream.write(data);
      if ((await read(handle)) !== existing) {
        await stream.abort();
        changedOnDisk();
        return;
      }
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    await remember({ handle, hash: dataHash, editHash: await editHash(data) });
    conflict = false;
    tell('Backup saved · ' + handle.name);
  }
  async function run(task) {
    if (busy) return;
    busy = true;
    showControls();
    try {
      await task();
    } catch (error) {
      if (link && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        permissionNeeded = true;
        tell('Allow file access to resume autosave.');
      } else if (error.name !== 'AbortError')
        tell(
          'Autosave could not update the backup. Check file access or choose another file.',
        );
    } finally {
      busy = false;
      showControls();
      if (queued) queueMicrotask(flush);
    }
  }
  function flush() {
    if (busy || !queued) return;
    queued = false;
    return run(sync);
  }
  function queue() {
    if (!queued) {
      queued = true;
      queueMicrotask(flush);
    }
  }
  choose.onclick = () =>
    run(async () => {
      const handle = previewFile
        ? await previewFile()
        : await window.showSaveFilePicker({
            ...backupPickerOptions,
            suggestedName: filename,
          });
      const existing = await read(handle);
      await remember({
        handle,
        hash: existing === '' ? await checksum(existing) : null,
      });
      conflict = false;
      await sync();
    });
  resume.onclick = resumeNotice.onclick = () =>
    run(async () => {
      permissionNeeded =
        (await link.handle.requestPermission(fileAccess)) !== 'granted';
      if (permissionNeeded) {
        tell('File access is required to resume autosave.');
        return;
      }
      await sync();
    });
  restoreFile.onclick = () =>
    run(async () => {
      if (!(await checkPermission())) return;
      const { handle } = link;
      const text = await read(handle);
      const hash = await checksum(text);
      let applied;
      try {
        applied = restore(text);
      } catch {
        tell('The file is not a valid portfolio backup.');
        return;
      }
      await remember({
        handle,
        hash,
        editHash: await editHash(typeof applied === 'string' ? applied : text),
      });
      conflict = false;
      tell(
        previewFile
          ? 'Test backup restored · autosave on'
          : 'Shared backup restored · autosave on',
      );
    });
  stop.onclick = () =>
    run(async () => {
      await remember(null);
      conflict = false;
      permissionNeeded = false;
      tell('Autosave off.');
    });
  window.addEventListener('focus', () => {
    if (link) queue();
  });
  document.addEventListener('visibilitychange', () => {
    if (link && !document.hidden) queue();
  });
  document.addEventListener(
    'close',
    () => {
      if (link) queue();
    },
    true,
  );
  // OneDrive can deliver the file after the app's initial foreground check.
  setInterval(() => {
    if (link && !document.hidden && !busy) run(() => sync({ readOnly: true }));
  }, 5000);
  run(async () => {
    const saved = await transaction('readonly', (store) => store.get('backup'));
    if (saved)
      link = previewFile
        ? {
            handle: await previewFile(),
            hash: saved.hash,
            editHash: saved.editHash,
          }
        : saved;
    if (link) await sync();
  });
  return queue;
}
