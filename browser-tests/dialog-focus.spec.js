import { test, expect } from './fixtures.js';

test('a queued close event preserves a newly opened dialog and its focus', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog, closeDialog } = await import('./shared-dialog.js?v=94');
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
