import { test, expect } from './fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', (route) => route.abort());
});

for (const game of ['rs3', 'osrs']) {
  test(`${game} example previews cash, sales and a wealth graph without saving a real portfolio`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto('/?game=' + game);
    await expect(page.locator('#exampleNotice')).toBeVisible();
    await expect(page.locator('#metrics')).toContainText(
      game === 'rs3' ? '5.00M' : '2.00M',
    );
    expect(
      await page.evaluate(
        (game) => window.testStorage.getItem(game + '-holdings'),
        game,
      ),
    ).toBeNull();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('welcome.png') });
    await page
      .getByRole('navigation', { name: 'Views' })
      .getByRole('button', { name: 'History', exact: true })
      .click();
    await expect(page.locator('#historyChart')).toBeVisible();
    await expect(page.locator('#historyChart polyline')).toHaveCount(1);
    await expect(page.locator('#historyEmpty')).toBeHidden();
    await page.getByText('Recent snapshots', { exact: true }).click();
    await expect(page.locator('#historyRows .hist')).toHaveCount(7);
    expect(
      await page.evaluate(
        (game) => window.testStorage.getItem(game + '-history'),
        game,
      ),
    ).toBeNull();
    await expect(page.locator('#salesRows > li')).toHaveCount(3);
    await expect(page.locator('#salesSummary')).toBeVisible();
    await expect(page.locator('#exampleNotice')).toBeVisible();
  });

  test(`${game} welcome starts fresh only after confirmation and preserves the other game`, async ({
    page,
  }) => {
    const other = game === 'rs3' ? 'osrs' : 'rs3';
    await page.addInitScript((other) => {
      if (window.testStorage.getItem(other + '-holdings') === null)
        window.testStorage.setItem(
          other + '-holdings',
          JSON.stringify([
            {
              id: 995,
              name: 'Coins',
              category: 3,
              quantity: 456,
              unit: 1,
              automatic: false,
            },
          ]),
        );
    }, other);
    await page.goto('/?game=' + game);
    const welcome = page.getByRole('region', {
      name: 'Your portfolio starts here',
    });
    await expect(welcome).toBeVisible();
    await expect(page.locator('#dashboard')).toBeVisible();
    await expect(
      welcome.getByRole('button', { name: 'Restore a backup' }),
    ).toBeVisible();
    page.once('dialog', (dialog) => dialog.dismiss());
    await welcome
      .getByRole('button', { name: 'Start fresh', exact: true })
      .click();
    await expect(welcome).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await welcome
      .getByRole('button', { name: 'Start fresh', exact: true })
      .click();
    await expect(welcome).toBeHidden();
    const portfolios = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('rs3-wealth-portfolios')).portfolios,
    );
    expect(portfolios[game].holdings).toHaveLength(1);
    expect(portfolios[game].holdings[0]).toMatchObject({
      id: 995,
      quantity: 0,
    });
    expect(portfolios[game].flips).toEqual([]);
    expect(portfolios[game].sales).toEqual([]);
    expect(portfolios[other].holdings[0].quantity).toBe(456);
    await page.reload();
    await expect(page.locator('#dashboard')).toBeVisible();
    await expect(welcome).toBeHidden();
  });
}

test('welcome restore opens backup options and disappears after importing a portfolio', async ({
  page,
}) => {
  await page.goto('/');
  const welcome = page.getByRole('region', {
    name: 'Your portfolio starts here',
  });
  await welcome.getByRole('button', { name: 'Restore a backup' }).click();
  await expect(page.locator('#settings')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Backup', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'OneDrive autosave (recommended)' }),
  ).toBeVisible();
  await expect(page.locator('#pickBackup')).toBeVisible();
  await page.locator('#import').setInputFiles({
    name: 'portfolio.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        portfolios: {
          rs3: {
            holdings: [
              {
                id: 995,
                name: 'Coins',
                category: 3,
                quantity: 77,
                unit: 1,
                automatic: false,
              },
            ],
          },
        },
      }),
    ),
  });
  await expect(welcome).toBeHidden();
  await expect(page.locator('#status')).toContainText('Portfolio imported');
});

test('read-only example window cannot start fresh', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('#exampleNotice')).toBeVisible();
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.locator('#exampleNotice')).toBeVisible();
  await expect(
    second.getByRole('button', { name: 'Start fresh', exact: true }),
  ).toBeDisabled();
});

test('Start fresh respects the shared autosave lock', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Local file autosave requires Chromium',
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Restore a backup', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Start fresh', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('#startFreshHelp')).toContainText(
    'Turn off autosave',
  );
  await page
    .getByRole('button', { name: 'Turn off autosave', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Start fresh', exact: true }),
  ).toBeEnabled();
});
