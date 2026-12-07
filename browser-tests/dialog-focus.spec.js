import { test, expect } from './fixtures.js';

test('dragging from a dialog field to outside does not dismiss it', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog } = await import('./shared-dialog.js');
    const input = document.createElement('input');
    input.setAttribute('aria-label', 'Dialog draft');
    openDialog({ title: 'Form', content: input });
  });

  const dialog = page.getByRole('dialog');
  const field = await dialog.getByRole('textbox').boundingBox();
  const bounds = await dialog.boundingBox();
  const outsideX = bounds.x + bounds.width / 2;
  const outsideY = Math.max(1, bounds.y - 10);
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(outsideX, outsideY);
  await page.mouse.up();
  await expect(dialog).toBeVisible();

  await page.mouse.click(outsideX, outsideY);
  await expect(dialog).not.toBeVisible();
});

test('pressing Escape dismisses the dialog', async ({ page }) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog } = await import('./shared-dialog.js');
    openDialog({ title: 'Form', content: document.createElement('input') });
  });

  const dialog = page.getByRole('dialog');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('pressing Escape in a populated search field dismisses the dialog', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog } = await import('./shared-dialog.js');
    const search = document.createElement('input');
    search.type = 'search';
    search.value = 'RuneScape';
    search.setAttribute('aria-label', 'Search items');
    openDialog({ title: 'Add item', content: search });
  });

  const dialog = page.getByRole('dialog');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('closing a dialog does not override focus moved by the next action', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog, closeDialog } = await import('./shared-dialog.js');
    const previous = document.createElement('button'),
      next = document.createElement('button');
    previous.textContent = 'Previous action';
    next.textContent = 'Next action';
    document.body.append(previous, next);
    openDialog({
      title: 'Form',
      content: document.createElement('input'),
      returnFocus: previous,
    });
    closeDialog();
    next.focus();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  await expect(page.getByRole('button', { name: 'Next action' })).toBeFocused();
});

test('a queued close event preserves a newly opened dialog and its focus', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const { openDialog, closeDialog } = await import('./shared-dialog.js');
    const content = () => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Dialog draft');
      return input;
    };
    openDialog({ title: 'First form', content: content() });
    closeDialog();
    openDialog({ title: 'Second form', content: content() });
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Second form');
  await expect(
    page.getByRole('textbox', { name: 'Dialog draft' }),
  ).toBeFocused();
  await expect(page.locator('html')).toHaveClass(/dialog-open/);
});
