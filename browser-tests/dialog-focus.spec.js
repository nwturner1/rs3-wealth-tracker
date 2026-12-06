import { test, expect } from './fixtures.js';

test('closing a dialog does not override focus moved by the next action', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog, closeDialog } = await import('./shared-dialog.js?v=96');
    const previous = document.createElement('button'), next = document.createElement('button');
    previous.textContent = 'Previous action'; next.textContent = 'Next action';
    document.body.append(previous, next);
    openDialog({ title: 'Form', content: document.createElement('input'), returnFocus: previous });
    closeDialog(); next.focus();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.getByRole('button', { name: 'Next action' })).toBeFocused();
});

test('a queued close event preserves a newly opened dialog and its focus', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog, closeDialog } = await import('./shared-dialog.js?v=96');
    const content = () => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Dialog draft');
      return input;
    };
    openDialog({ title: 'First form', content: content() });
    closeDialog();
    openDialog({ title: 'Second form', content: content() });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Second form');
  await expect(page.getByRole('textbox', { name: 'Dialog draft' })).toBeFocused();
  await expect(page.locator('html')).toHaveClass(/dialog-open/);
});
