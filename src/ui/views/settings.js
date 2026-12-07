import {
  backupPickerOptions,
  pickBackupFile,
  setupBackupAutosave,
  usesSharedBackup,
} from '../../backup/file-autosave.js';
import { backupPortfolios } from '../../backup/format.js';
import { setupOneDriveBackup } from './onedrive-settings.js';
import { validatePortfolioData } from '../../storage/portfolio-store.js';
import { trackerGame } from '../../domain/portfolio.js';

export function createSettingsView({
  $,
  game,
  portfolioWriter,
  portfolioStore,
  savedPortfolio,
  currentPortfolio,
  getState,
  setExample,
  savePortfolioData,
  replacePortfolio,
  openPortfolio,
  searchItems,
  status,
  load,
  gameKey,
}) {
  const savedPortfolios = () => ({
    rs3: savedPortfolio('rs3'),
    osrs: savedPortfolio('osrs'),
  });
  function backupFile(
    portfolios = { ...savedPortfolios(), [game.id]: currentPortfolio() },
  ) {
    return new File(
      [JSON.stringify({ portfolios }, null, 2)],
      'rs3-portfolio-backup.json',
      { type: 'application/json' },
    );
  }
  const isPublishedTracker = usesSharedBackup(location);
  const previewFile =
    !isPublishedTracker && typeof navigator.storage?.getDirectory === 'function'
      ? async (create = true) =>
          (await navigator.storage.getDirectory()).getFileHandle(
            'rs3-preview-backup.json',
            { create },
          )
      : null;
  const serializeBackup = () => {
    const portfolios = savedPortfolios();
    return portfolios.rs3 || portfolios.osrs
      ? JSON.stringify({ portfolios }, null, 2)
      : null;
  };
  const isBackupEditing = () =>
    !!document.querySelector(
      '.app-dialog[open],.holding.reorder-pressed,.holding.dragging',
    ) ||
    !!document.activeElement?.matches(
      'input,textarea,[contenteditable="true"]',
    );
  const queueFileBackup =
    portfolioWriter.writable && (isPublishedTracker || previewFile)
      ? setupBackupAutosave({
          serialize: serializeBackup,
          restore: restoreBackup,
          previewFile,
          canAutoRestore: () => !isBackupEditing(),
        })
      : () => {};
  const oneDriveBackup = portfolioWriter.writable
    ? setupOneDriveBackup({
        serialize: serializeBackup,
        validate(text) {
          for (const [id, portfolio] of Object.entries(
            backupPortfolios(JSON.parse(text)),
          ))
            validatePortfolio(portfolio, id);
        },
        restore: restoreBackup,
        isEditing: isBackupEditing,
      })
    : { queue() {}, async start() {} };
  if (!portfolioWriter.writable) {
    $('oneDriveConnect').disabled = true;
    $('startFresh').disabled = true;
  }
  const queueBackup = () => {
    if (portfolioWriter.writable) {
      queueFileBackup();
      oneDriveBackup.queue();
    }
  };
  function downloadBackup(file) {
    const url = URL.createObjectURL(file),
      link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (getState().usingExample) savePortfolioData();
    $('backupStatus').textContent =
      'Download started. Move the file to OneDrive to update your shared backup.';
  }
  async function saveBackup() {
    let file = backupFile();
    const message = $('backupStatus');
    $('export').disabled = true;
    message.textContent = '';
    try {
      if (previewFile || typeof window.showSaveFilePicker === 'function') {
        const handle = previewFile
          ? await previewFile()
          : await window.showSaveFilePicker({
              ...backupPickerOptions,
              suggestedName: file.name,
            });
        const local = backupPortfolios(JSON.parse(await file.text()));
        const other = game.id === 'rs3' ? 'osrs' : 'rs3';
        if (!local[other]) {
          const existing = await handle.getFile();
          let saved;
          if (existing.size) {
            try {
              saved = backupPortfolios(JSON.parse(await existing.text()));
            } catch {}
          }
          if (saved?.[other])
            file = backupFile({ ...savedPortfolios(), ...saved, ...local });
        }
        const writable = await handle.createWritable();
        try {
          await writable.write(file);
          await writable.close();
        } catch (e) {
          await writable.abort().catch(() => {});
          throw e;
        }
        message.textContent = previewFile
          ? 'Test backup saved in this browser.'
          : 'Backup saved to your selected file.';
      } else if (
        typeof navigator.share === 'function' &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({ files: [file] });
        message.textContent =
          'Check OneDrive for the updated backup before switching devices.';
      } else {
        downloadBackup(file);
      }
      if (getState().usingExample) savePortfolioData();
    } catch (e) {
      if (e.name === 'AbortError')
        message.textContent = 'Backup save canceled.';
      else
        message.textContent = previewFile
          ? 'Could not save the test backup in this browser.'
          : 'Could not save the backup here. Try Download a copy, then move it to OneDrive.';
    } finally {
      $('export').disabled = false;
    }
  }
  if (isPublishedTracker || previewFile) {
    $('backupWrites').hidden = false;
    $('export').onclick = saveBackup;
  }
  if (isPublishedTracker) {
    $('backupHelp').hidden = false;
    $('downloadBackup').onclick = () => downloadBackup(backupFile());
  } else {
    $('localBackupNotice').hidden = false;
    $('sharedBackupIntro').hidden = true;
    $('sharedAutosaveInfo').hidden = true;
    $('downloadBackup').hidden = true;
    if (previewFile) {
      $('export').textContent = 'Save test backup';
      $('autoBackupHeading').textContent = 'Test autosave';
      $('restoreAutoBackup').textContent = 'Restore linked test backup';
      $('restorePreviewBackup').hidden = false;
      $('restorePreviewBackup').onclick = async () => {
        try {
          const handle = await previewFile(false);
          restoreBackup(await (await handle.getFile()).text());
          $('backupStatus').textContent = 'Test backup restored.';
        } catch (error) {
          $('backupStatus').textContent =
            error.name === 'NotFoundError'
              ? 'Save a test backup first.'
              : error.message;
        }
      };
    } else
      $('localBackupNotice').textContent =
        'This browser can restore a JSON backup. Test saving requires browser storage.';
  }
  function validatePortfolio(x, id) {
    return validatePortfolioData(
      x,
      id,
      id === game.id ? getState().market : load(gameKey('market', id), null),
    );
  }
  function saveReplacement(message, proposal = currentPortfolio()) {
    const next = portfolioStore.commit({ [game.id]: proposal }).portfolios[
      game.id
    ];
    replacePortfolio(next);
    setExample(false);
    $('exampleNotice').hidden = true;
    openPortfolio({ persist: false });
    queueBackup();
    searchItems('holdings');
    searchItems('flipping');
    status(message);
  }
  function restoreBackup(text) {
    const portfolios = Object.fromEntries(
      Object.entries(backupPortfolios(JSON.parse(text))).map(([id, data]) => [
        id,
        validatePortfolio(data, id),
      ]),
    );
    const committed = portfolioStore.commit(portfolios);
    if (portfolios[game.id]) {
      replacePortfolio(committed.portfolios[game.id]);
      setExample(false);
      $('exampleNotice').hidden = true;
      openPortfolio({ persist: false });
      searchItems('holdings');
      searchItems('flipping');
      status('Portfolio imported · saved locally');
    } else {
      status(
        trackerGame(Object.keys(portfolios)[0]).name +
          ' portfolio restored · switch games to view it',
      );
    }
    queueBackup();
    return serializeBackup();
  }
  async function restore(e) {
    try {
      const file = e.target.files[0];
      if (file) restoreBackup(await file.text());
    } catch (e) {
      status(e.message);
    } finally {
      e.target.value = '';
    }
  }
  const backupInput = $('import'),
    backupPicker = $('pickBackup');
  backupInput.onchange = restore;
  const chooseBackup = () => backupInput.click();
  backupPicker.onclick = chooseBackup;
  if (typeof window.showOpenFilePicker === 'function') {
    backupPicker.onclick = async () => {
      backupPicker.disabled = true;
      try {
        const file = await pickBackupFile((options) =>
          window.showOpenFilePicker(options),
        );
        if (file) restoreBackup(await file.text());
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (
          error.name === 'SecurityError' ||
          error.name === 'NotAllowedError'
        ) {
          backupPicker.onclick = chooseBackup;
          backupPicker.focus();
          status('Choose file again to open the backup picker.');
        } else status(error.message);
      } finally {
        backupPicker.disabled = false;
      }
    };
  }
  function clearPortfolio(confirmExample = false) {
    if ($('clearPortfolio').disabled) return;
    if (
      (confirmExample || !getState().usingExample) &&
      !confirm(
        confirmExample
          ? `Start a new ${game.name} portfolio? This replaces this game's example with an empty portfolio and zero Coins.`
          : 'Clear all holdings, active flips, balances, sales, and wealth history?',
      )
    )
      return;
    try {
      saveReplacement(
        'Portfolio cleared · add items under Long-term Holdings or Active Flips',
        validatePortfolio({ holdings: [] }, game.id),
      );
      return true;
    } catch (error) {
      status(error.message);
    }
  }
  $('clearPortfolio').onclick = () => clearPortfolio();
  $('startFresh').onclick = () => {
    if (!getState().usingExample || !portfolioWriter.writable) return;
    if (clearPortfolio(true))
      document.querySelector('.app-nav [aria-current="page"]')?.focus();
  };
  return {
    queueBackup,
    restoreBackup,
    saveReplacement,
    start: () => oneDriveBackup.start(),
  };
}
