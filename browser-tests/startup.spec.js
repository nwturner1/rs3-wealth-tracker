import { test, expect } from './fixtures.js';

test('startup keeps the status area hidden while the app script loads', async ({
  page,
}) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/app.js*', async (route) => {
    await gate;
    await route.continue();
  });
  await page.route('https://**/*', (route) => route.abort());
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(
      page.getByRole('heading', { name: 'Wealth Tracker', exact: true }),
    ).toBeVisible();
    await expect(page.locator('#status')).toBeHidden();
    await expect(page.locator('#status')).toBeEmpty();
    await expect(page.locator('#app')).toBeHidden();
  } finally {
    release();
    await page.waitForLoadState('domcontentloaded');
  }
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
});

test('a saved portfolio loading error remains visible', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('rs3-wealth-portfolios', '{'),
  );
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#status')).toBeVisible();
  await expect(page.locator('#status')).toContainText(
    'Saved portfolio could not be loaded',
  );
});
