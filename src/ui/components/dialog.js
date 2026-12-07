// Track actual input so restored focus after touch does not inherit a text field's ring.
document.addEventListener(
  'pointerdown',
  () => {
    document.documentElement.dataset.inputMethod = 'pointer';
  },
  true,
);
document.addEventListener(
  'keydown',
  (event) => {
    if (!event.altKey && !event.ctrlKey && !event.metaKey)
      document.documentElement.dataset.inputMethod = 'keyboard';
  },
  true,
);

// One native dialog, shared by search, editors, and sale entry at every viewport.
const dialog = document.createElement('dialog');
dialog.className = 'app-dialog';
dialog.setAttribute('aria-labelledby', 'dialogTitle');
dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialogTitle"></h2><button type="button" class="dialog-close" aria-label="Close dialog">×</button></div><div id="dialogBody"></div>`;
document.body.append(dialog);
let restoreFocus;
let dialogGeneration = 0;

function fitViewport() {
  const viewport = window.visualViewport;
  if (!viewport || !dialog.open) return;
  dialog.style.setProperty('--dialog-height', viewport.height + 'px');
  dialog.style.setProperty('--dialog-top', viewport.offsetTop + 'px');
  dialog.style.setProperty(
    '--dialog-bottom',
    Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + 'px',
  );
}
window.visualViewport?.addEventListener('resize', fitViewport);
window.visualViewport?.addEventListener('scroll', fitViewport);

function closeDialog() {
  dialog.close();
}
dialog.querySelector('.dialog-close').onclick = closeDialog;
dialog.addEventListener('close', () => {
  // close is queued: a replacement form may already have opened by now.
  if (dialog.open) return;
  document.documentElement.classList.remove('dialog-open');
  document.getElementById('dialogBody').replaceChildren();
  const generation = dialogGeneration,
    returnFocus = restoreFocus;
  // Let native modal/pointer focus cleanup finish before focusing a rebuilt row.
  requestAnimationFrame(() => {
    if (dialog.open || generation !== dialogGeneration) return;
    // A keyboard or pointer action may already have moved focus after closing.
    const focused = document.activeElement;
    if (
      focused &&
      focused !== document.body &&
      focused !== document.documentElement &&
      !dialog.contains(focused)
    )
      return;
    const target =
      typeof returnFocus === 'function' ? returnFocus() : returnFocus;
    if (target?.isConnected) target.focus({ preventScroll: true });
  });
});
// Keep Tab cycling through the form instead of handing focus to browser chrome.
dialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeDialog();
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = [
    ...dialog.querySelectorAll(
      'button,input,select,textarea,a[href],[tabindex="0"]',
    ),
  ].filter((element) => !element.disabled && element.getClientRects().length);
  const first = controls[0],
    last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
let pointerStartedOutsideDialog = false;
dialog.addEventListener('pointerdown', (event) => {
  const box = dialog.getBoundingClientRect();
  pointerStartedOutsideDialog =
    event.target === dialog &&
    (event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom);
});
dialog.addEventListener('pointercancel', () => {
  pointerStartedOutsideDialog = false;
});
dialog.addEventListener('click', (event) => {
  const startedOutside = pointerStartedOutsideDialog;
  pointerStartedOutsideDialog = false;
  if (event.target !== dialog || !startedOutside) return;
  const box = dialog.getBoundingClientRect();
  if (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  )
    closeDialog();
});

export function openDialog({
  title,
  content,
  submitLabel,
  onSubmit,
  returnFocus,
}) {
  dialogGeneration++;
  if (!dialog.open) restoreFocus = returnFocus ?? document.activeElement;
  document.getElementById('dialogTitle').textContent = title;
  const body = document.getElementById('dialogBody');
  body.replaceChildren();
  const container = document.createElement(onSubmit ? 'form' : 'div');
  container.append(content);
  const error = document.createElement('p');
  error.className = 'dialog-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  container.append(error);
  if (onSubmit) {
    const footer = document.createElement('div');
    footer.className = 'dialog-footer';
    const cancel = document.createElement('button'),
      save = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.onclick = closeDialog;
    save.type = 'submit';
    save.textContent = submitLabel;
    save.className = 'primary';
    footer.append(cancel, save);
    container.append(footer);
    container.onsubmit = (event) => {
      event.preventDefault();
      error.hidden = true;
      try {
        if (onSubmit() !== false) closeDialog();
      } catch (issue) {
        error.textContent = issue.message;
        error.hidden = false;
      }
    };
  }
  body.append(container);
  dialog.scrollTop = 0;
  document.documentElement.classList.add('dialog-open');
  if (!dialog.open) dialog.showModal();
  fitViewport();
  dialog.scrollTop = 0;
  const first = container.querySelector('input,select,button');
  if (first) first.focus({ preventScroll: true });
}

export { closeDialog };
