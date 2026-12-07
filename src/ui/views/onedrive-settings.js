import { createOneDriveAuth } from '../../backup/onedrive/auth.js';
import { createOneDriveProvider } from '../../backup/onedrive/provider.js';
import { createCloudBackup } from '../../backup/cloud-backup.js';
import { setBackupClearLock } from '../components/backup-controls.js';
import { sameBackupEdits } from '../../backup/format.js';

export function setupOneDriveBackup({
  serialize,
  validate,
  restore,
  isEditing = () => false,
}) {
  const $ = (id) => document.getElementById(id);
  const published =
    location.origin === 'https://nwturner1.github.io' &&
    location.pathname.startsWith('/rs3-wealth-tracker/');
  let authState = { status: 'initializing' },
    cloudState = { enabled: false, pending: false },
    working = false,
    starting = false;
  let engine,
    auth,
    foreground,
    operationError = '';
  const overlay = (show) => {
    $('oneDriveRestoring').hidden = !show;
    document.querySelector('main').inert = show;
  };
  function render() {
    const enabled = cloudState.enabled || auth?.isEnabled();
    const wrongAccount = !!(
      cloudState.accountId &&
      auth?.getAccountId() &&
      cloudState.accountId !== auth.getAccountId()
    );
    const checking = ['initializing', 'checking'].includes(authState.status);
    const reconnect =
      enabled &&
      navigator.onLine &&
      !working &&
      !starting &&
      !checking &&
      authState.status !== 'restoring' &&
      (wrongAccount ||
        authState.status === 'reconnect' ||
        cloudState.status === 'reconnect' ||
        !auth?.getAccountId());
    $('oneDriveConnect').hidden = !!enabled;
    $('oneDriveConnect').disabled = working || !published;
    $('oneDriveReconnect').hidden = !reconnect;
    $('oneDriveNotice').hidden = !reconnect || starting;
    $('oneDriveDisconnect').hidden = !enabled;
    $('oneDriveRestore').hidden = !enabled || !auth?.getAccountId();
    $('oneDriveSync').hidden =
      !enabled || !cloudState.pending || cloudState.status !== 'error';
    for (const id of [
      'oneDriveReconnect',
      'oneDriveNoticeReconnect',
      'oneDriveDisconnect',
      'oneDriveRestore',
      'oneDriveSync',
    ])
      $(id).disabled = working || !published;
    for (const id of ['oneDriveRestore', 'oneDriveSync'])
      $(id).disabled ||= authState.status !== 'connected' || !navigator.onLine;
    const messages = {
      off: 'OneDrive autosave is off.',
      pending: 'Waiting to back up changes.',
      syncing: 'Backing up to OneDrive…',
      synced: 'Connected to OneDrive.',
      offline: 'Offline. Pending changes will back up when you reconnect.',
      reconnect: 'Reconnect OneDrive to continue backups.',
      conflict:
        'The OneDrive backup differs. Download a copy of your local data before restoring it.',
      error:
        'OneDrive could not update the backup. Your changes remain on this device.',
    };
    $('oneDriveStatus').textContent = !published
      ? 'OneDrive sign-in is available on the published tracker.'
      : operationError ||
        (enabled && checking
          ? 'Checking OneDrive connection...'
          : wrongAccount
            ? cloudState.message
            : reconnect
              ? messages.reconnect
              : cloudState.message ||
                messages[cloudState.status] ||
                messages.off);
    $('oneDrivePending').textContent = cloudState.pending
      ? 'Pending backup saved on this device.'
      : enabled
        ? 'No pending changes.'
        : '';
    const last = $('oneDriveLastBackup');
    last.textContent = cloudState.lastSuccess
      ? 'Last successful backup: ' +
        new Date(cloudState.lastSuccess).toLocaleString()
      : 'No successful OneDrive backup yet.';
    setBackupClearLock(
      'onedrive',
      enabled || working
        ? 'Disconnect OneDrive autosave before clearing all items.'
        : null,
    );
  }
  auth = createOneDriveAuth({
    isEditing,
    beforeRedirect: rememberView,
    onState(state) {
      authState = state;
      if (starting) overlay(state.status === 'restoring');
      render();
    },
  });
  const provider = createOneDriveProvider({ getToken: () => auth.getToken() });
  engine = createCloudBackup({
    provider,
    serialize,
    validate,
    sameEdits: sameBackupEdits,
    canAutoRestore: () => !isEditing(),
    restore(text) {
      if (isEditing()) throw Error('Finish editing before restoring a backup.');
      return restore(text);
    },
    onState(state) {
      cloudState = state;
      render();
    },
  });
  cloudState = engine.getState();
  function rememberView() {
    if (isEditing())
      throw Error('Finish editing before reconnecting OneDrive.');
    try {
      sessionStorage.setItem(
        'rs3-onedrive-view',
        JSON.stringify({ scroll: scrollY }),
      );
    } catch {
      /* Data is already durable in local storage. */
    }
  }
  function restoreView() {
    try {
      const view = JSON.parse(
        sessionStorage.getItem('rs3-onedrive-view') || 'null',
      );
      sessionStorage.removeItem('rs3-onedrive-view');
      if (view && Number.isFinite(view.scroll))
        requestAnimationFrame(() => {
          if (!isEditing()) scrollTo(0, view.scroll);
        });
    } catch {
      /* Keep the existing app view. */
    }
  }
  async function attach() {
    const id = auth.getAccountId();
    if (id && cloudState.enabled && authState.status === 'connected')
      await engine.attach(id);
  }
  async function run(task) {
    if (working) return;
    working = true;
    operationError = '';
    render();
    try {
      await task();
    } catch {
      operationError =
        'OneDrive could not complete this action. Your local data is unchanged.';
    } finally {
      working = false;
      render();
    }
  }
  $('oneDriveConnect').onclick = () =>
    run(async () => {
      if (isEditing()) return;
      rememberView();
      const state = engine.enable();
      if (state.status === 'error') return;
      await auth.connect();
      await attach();
    });
  $('oneDriveReconnect').onclick = $('oneDriveNoticeReconnect').onclick = () =>
    run(async () => {
      if (isEditing()) return;
      engine.queue();
      rememberView();
      if (
        cloudState.accountId &&
        auth.getAccountId() &&
        cloudState.accountId !== auth.getAccountId()
      )
        await auth.disconnect();
      await auth.reconnect();
      await attach();
    });
  $('oneDriveDisconnect').onclick = () =>
    run(async () => {
      engine.disconnect();
      await auth.disconnect();
    });
  $('oneDriveRestore').onclick = () =>
    run(async () => {
      if (
        isEditing() ||
        !confirm(
          'Replace this device’s portfolio with the OneDrive backup? Download a copy first to keep local changes.',
        )
      )
        return;
      await engine.restoreRemote();
    });
  $('oneDriveSync').onclick = () => run(() => engine.sync());
  async function resume() {
    if (!published || starting || !auth.isEnabled() || foreground) return;
    foreground = (async () => {
      await auth.resume();
      await attach();
      const state = engine.getState();
      if (!state.retryAt || state.retryAt <= Date.now()) await engine.sync();
    })();
    try {
      await foreground;
    } catch {
      /* State callbacks expose reconnect or conflict. */
    } finally {
      foreground = null;
      render();
    }
  }
  window.addEventListener('online', resume);
  window.addEventListener('offline', () => {
    if (cloudState.enabled) engine.queue();
  });
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) resume();
  });
  document.addEventListener(
    'close',
    () =>
      queueMicrotask(() => {
        if (engine.getState().restoreDeferred && !isEditing()) resume();
      }),
    true,
  );
  render();
  return {
    queue() {
      if (published) engine.queue();
    },
    async start() {
      if (!published) return;
      starting = true;
      try {
        await auth.start();
        await attach();
        const state = engine.getState();
        if (
          authState.status === 'connected' &&
          (!state.retryAt || state.retryAt <= Date.now())
        )
          await engine.sync();
      } catch {
        authState = { status: 'reconnect' };
      } finally {
        starting = false;
        overlay(false);
        restoreView();
        render();
      }
    },
  };
}
