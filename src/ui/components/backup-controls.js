// Both optional autosave providers share the destructive-action guard.
const clearLocks = new Map();
export function setBackupClearLock(source, message = null) {
  if (message) clearLocks.set(source, message);
  else clearLocks.delete(source);
  const button = document.getElementById('clearPortfolio'),
    help = document.getElementById('clearPortfolioHelp');
  button.disabled = clearLocks.size > 0;
  help.hidden = !button.disabled;
  help.textContent = [...clearLocks.values()].join(' ');
  const start = document.getElementById('startFresh'),
    startHelp = document.getElementById('startFreshHelp');
  if (start) {
    start.disabled = button.disabled;
    startHelp.hidden = help.hidden;
    startHelp.textContent = help.textContent;
  }
}
