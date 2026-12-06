import { test, expect, editItem, openHoldings } from './fixtures.js';

test.use({ serviceWorkers: 'allow' });

test('the cached app and shared editor work after an offline reload', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Service-worker offline checks run in Chromium.');
  await page.addInitScript(() => {
    if (!localStorage.getItem('rs3-holdings')) localStorage.setItem('rs3-holdings', JSON.stringify([{ id: 995, name: 'Coins', category: 3, quantity: 50, unit: 1 }]));
  });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await openHoldings(page);
  await page.getByRole('combobox', { name: 'Filter holdings', exact: true }).selectOption('owned');
  await editItem(page, 'Coins');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('75');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.locator('#holdingsList')).toContainText('75 ×');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rs3-holdings'))[0].quantity)).toBe(75);
});
