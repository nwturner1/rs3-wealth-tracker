import { test, expect, openHoldings, editItem } from './fixtures.js';

const coins = (quantity) => ({
  id: 995,
  name: 'Coins',
  category: 3,
  quantity,
  unit: 1,
  automatic: false,
});
const nav = (page) => page.getByRole('navigation', { name: 'Views' });

for (const game of ['rs3', 'osrs'])
  test(`${game} Coins renders the bundled 10k stack with external images unavailable`, async ({
    page,
  }) => {
    await page.goto('/?game=' + game);
    await openHoldings(page);
    const icon = page.locator('#holdingsList .holding .item-icon');
    await expect(icon).toHaveClass(/loaded/);
    await expect(icon.locator('img')).toHaveAttribute(
      'src',
      './coins-10000.png',
    );
    expect(
      await icon.locator('img').evaluate((image) => image.naturalWidth),
    ).toBeGreaterThan(0);
  });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const game of ['rs3', 'osrs']) {
      if (window.testStorage.getItem(game + '-holdings') === null)
        window.testStorage.setItem(game + '-holdings', '[]');
      window.testStorage.setItem(
        game + '-item-catalog',
        JSON.stringify({ at: Date.now(), items: [{ id: 995, name: 'Coins' }] }),
      );
    }
  });
  await page.route('https://**/*', (route) => route.abort());
});

for (const game of ['rs3', 'osrs'])
  test(`${game} includes editable Coins by default, without removal or search results`, async ({
    page,
  }) => {
    await page.goto('/?game=' + game);
    await openHoldings(page);
    await expect(page.locator('#holdingsList .holding')).toHaveCount(1);
    await page
      .getByRole('button', { name: 'Actions for Coins', exact: true })
      .click();
    await expect(
      page.locator('.overflow-options').getByRole('button'),
    ).toHaveText(['Edit']);
    await page.getByRole('button', { name: 'Edit Coins', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading')).toHaveText('Edit Coins');
    await expect(dialog.getByLabel('Quantity', { exact: true })).toHaveValue(
      '0',
    );
    await expect(
      dialog.getByLabel('Unit price (GP)', { exact: true }),
    ).toHaveValue('1');
    await expect(
      dialog.getByLabel('Unit price (GP)', { exact: true }),
    ).toHaveAttribute('readonly', '');
    await dialog.getByLabel('Quantity', { exact: true }).fill('123');
    await dialog
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await page.reload();
    await openHoldings(page);
    expect(
      await page.evaluate(
        (game) => JSON.parse(window.testStorage.getItem(game + '-holdings')),
        game,
      ),
    ).toEqual([{ ...coins(123), cost: null }]);
    for (const view of ['holdings', 'flipping']) {
      if (view === 'flipping')
        await page
          .getByRole('button', { name: 'Active Flips', exact: true })
          .click();
      await page
        .getByRole('button', {
          name: view === 'holdings' ? 'Add item' : 'Add flip',
          exact: true,
        })
        .click();
      for (const query of ['Coins', '995']) {
        await dialog.getByLabel('Search RuneScape items').fill(query);
        await expect(page.locator('#searchStatus')).toHaveText(
          'No matching items.',
        );
        await expect(page.locator('#searchResults .search-result')).toHaveCount(
          0,
        );
      }
      await dialog
        .getByRole('button', { name: 'Close dialog', exact: true })
        .click();
    }
  });

test('clearing and importing preserve default Coins in both games', async ({
  page,
}) => {
  await page.goto('/');
  await openHoldings(page);
  await editItem(page, 'Coins');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('500');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await nav(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  page.on('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Clear all items', exact: true })
    .click();
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('rs3-holdings')),
    ),
  ).toEqual([coins(0)]);
  await page.locator('#import').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        portfolios: {
          rs3: { holdings: [coins(75)] },
          osrs: { holdings: [] },
        },
      }),
    ),
  });
  await expect(page.locator('#status')).toContainText('Portfolio imported');
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('rs3-holdings')),
    ),
  ).toEqual([coins(75)]);
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('osrs-holdings')),
    ),
  ).toEqual([coins(0)]);
});
