import {
  test,
  expect,
  openHoldings,
  editItem,
  itemAction,
} from './fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.testStorage.getItem('rs3-holdings')) return;
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify([
        {
          id: 1044,
          name: 'Automatic hat',
          category: 4,
          quantity: 2,
          unit: 50,
          cost: 80,
          automatic: true,
        },
        {
          id: 1050,
          name: 'Manual hat',
          category: 0,
          quantity: 1,
          unit: 75,
          cost: null,
          automatic: false,
        },
        {
          id: 1057,
          name: 'Unknown hat',
          category: 0,
          quantity: 1,
          unit: null,
          cost: null,
          automatic: true,
        },
      ]),
    );
    window.testStorage.setItem('rs3-flips', '[]');
  });
  await page.route('https://**/*', (route) => {
    if (route.request().url().includes('/latest')) {
      const time = Math.floor(Date.now() / 1000);
      return route.fulfill({
        json: {
          data: {
            1044: { high: 140, highTime: time, low: 100, lowTime: time - 7200 },
            1050: { high: 300, highTime: time, low: 100, lowTime: time },
          },
        },
      });
    }
    return route.abort();
  });
  await page.goto('/');
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
});

const holdings = (page) =>
  page.evaluate(() => JSON.parse(window.testStorage.getItem('rs3-holdings')));

test('cached repricing cannot persist an unsafe aggregate total', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify(
        [1044, 1050].map((id) => ({
          id,
          name: 'Hat ' + id,
          category: 0,
          quantity: 1,
          unit: 1,
          automatic: true,
        })),
      ),
    );
    const time = Math.floor(Date.now() / 1000);
    window.testStorage.setItem(
      'rs3-market',
      JSON.stringify({
        at: Date.now(),
        itemTrades: {
          1044: [{ unit: 5_000_000_000_000_001, time, side: 'Instant buy' }],
          1050: [{ unit: 5_000_000_000_000_000, time, side: 'Instant buy' }],
        },
      }),
    );
  });
  await page.route('https://**/*latest*', (route) => route.abort());
  await page.reload();
  await expect(page.locator('#app')).toBeVisible();
  expect((await holdings(page)).map((item) => item.unit)).toEqual([1, 1, 1]);
});

test('midpoint, manual override and unknown prices persist; missing refresh retains saved prices', async ({
  page,
}) => {
  expect((await holdings(page)).map((item) => item.unit)).toEqual([
    120,
    75,
    null,
    1,
  ]);
  await openHoldings(page);
  await expect(page.locator('#holdingsList')).toContainText(
    'Price unavailable',
  );
  await page.route('https://**/*latest*', (route) =>
    route.fulfill({ json: { data: {} } }),
  );
  await page.evaluate(() => {
    const market = JSON.parse(localStorage.getItem('rs3-market'));
    market.at = Date.now() - 300000;
    localStorage.setItem('rs3-market', JSON.stringify(market));
  });
  await page.reload();
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
  expect((await holdings(page)).map((item) => item.unit)).toEqual([
    120,
    75,
    null,
    1,
  ]);
  await openHoldings(page);
  await expect(page.locator('#holdingsList')).toContainText(
    /saved|unavailable/i,
  );
});

test('enabling automatic pricing previews midpoint and saves only on confirmation', async ({
  page,
}) => {
  await openHoldings(page);
  await editItem(page, 'Manual hat');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Automatic Wiki pricing').check();
  await expect(
    dialog.getByLabel('Unit price (GP)', { exact: true }),
  ).toHaveValue('200');
  expect((await holdings(page))[1].unit).toBe(75);
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect((await holdings(page))[1]).toMatchObject({
    unit: 200,
    automatic: true,
    method: 'Midpoint',
  });
});

test('sale preview applies per-item GE tax and direct trades credit gross proceeds', async ({
  page,
}) => {
  await openHoldings(page);
  await itemAction(page, 'Automatic hat', 'Record sale of Automatic hat');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Sale price per item (GP)').fill('99');
  await expect(dialog.locator('[data-sale-gross]')).toHaveText('198 GP');
  await expect(dialog.locator('[data-sale-tax]')).toHaveText('2 GP');
  await expect(dialog.locator('[data-sale-net]')).toHaveText('196 GP');
  await dialog.getByLabel('Direct player trade (tax-free)').check();
  await expect(dialog.locator('[data-sale-tax]')).toHaveText('0 GP');
  await expect(dialog.locator('[data-sale-net]')).toHaveText('198 GP');
  await dialog
    .getByRole('button', { name: 'Record sale', exact: true })
    .click();
  expect((await holdings(page)).find((item) => item.id === 995).quantity).toBe(
    198,
  );
  const sales = await page.evaluate(() =>
    JSON.parse(window.testStorage.getItem('rs3-sales')),
  );
  expect(sales[0]).toMatchObject({
    tax: 0,
    channel: 'direct',
    price: 99,
    quantity: 2,
  });
  await page.reload();
  expect((await holdings(page)).find((item) => item.id === 995).quantity).toBe(
    198,
  );
});
