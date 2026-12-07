import { test, expect, editItem, openHoldings } from './fixtures.js';

test.use({ serviceWorkers: 'allow' });

test('the cached app and shared editor work after an offline reload', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Service-worker offline checks run in Chromium.',
  );
  await page.addInitScript(() => {
    if (!window.testStorage.getItem('rs3-holdings'))
      window.testStorage.setItem(
        'rs3-holdings',
        JSON.stringify([
          { id: 995, name: 'Coins', category: 3, quantity: 50, unit: 1 },
        ]),
      );
  });
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await openHoldings(page);
  await page
    .getByRole('combobox', { name: 'Filter holdings', exact: true })
    .selectOption('owned');
  await editItem(page, 'Coins');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('75');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.locator('#holdingsList')).toContainText('75 ×');
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
    ),
  ).toBe(75);
});

test('the service worker excludes the authentication callback and redirect bridge', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Service-worker checks run in Chromium.',
  );
  await page.addInitScript(() =>
    window.testStorage.setItem('rs3-holdings', '[]'),
  );
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const paths = await page.evaluate(async () => {
    const paths = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        paths.push(new URL(request.url).pathname);
    return paths;
  });
  expect(
    paths.some(
      (path) =>
        path.endsWith('/redirect.html') || path.endsWith('/msal-redirect.js'),
    ),
  ).toBe(false);
  await context.setOffline(true);
  await expect(page.goto('/redirect.html')).rejects.toThrow();
});
