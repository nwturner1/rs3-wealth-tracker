import { test, expect, openHoldings } from './fixtures.js';

const nav = (page) => page.getByRole('navigation', { name: 'Views' });
test.beforeEach(async ({ page }, testInfo) => {
  const includeSecondHolding =
    testInfo.title ===
    'dismissing an item menu on another card does not expand that card';
  await page.addInitScript((includeSecondHolding) => {
    if (window.testStorage.getItem('rs3-holdings')) return;
    const today = new Date(),
      day = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, '0'),
        String(today.getDate()).padStart(2, '0'),
      ].join('-');
    const holdings = [
      {
        id: 1044,
        name: 'Test hat',
        category: 4,
        quantity: 3,
        unit: 100,
        cost: 80,
        automatic: false,
      },
    ];
    if (includeSecondHolding)
      holdings.push({
        id: 1050,
        name: 'Santa hat',
        category: 0,
        quantity: 1,
        unit: 1800,
        automatic: false,
      });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(holdings));
    window.testStorage.setItem(
      'rs3-flips',
      JSON.stringify([
        { id: 1050, name: 'Santa hat', quantity: 2, buy: null, target: null },
      ]),
    );
    window.testStorage.setItem(
      'rs3-history',
      JSON.stringify([{ date: day, value: 300 }]),
    );
    window.testStorage.setItem(
      'rs3-sales',
      JSON.stringify([
        {
          saleId: 'sale-now',
          date: today.toISOString(),
          id: 1044,
          name: 'Test hat',
          category: 4,
          quantity: 1,
          price: 120,
          cost: 80,
        },
      ]),
    );
  }, includeSecondHolding);
  await page.route('https://**/*', (route) => {
    if (route.request().url().includes('/latest')) {
      const time = Math.floor(Date.now() / 1000);
      return route.fulfill({
        json: {
          data: {
            1044: { high: 1400, highTime: time, low: 1200, lowTime: time - 60 },
            1050: {
              high: 2000,
              highTime: time - 30,
              low: 1800,
              lowTime: time - 90,
            },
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

test('quote freshness excludes Owned and Invested Coins', async ({ page }) => {
  await page.evaluate(() => {
    const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    for (const category of [3, 4])
      items.push({
        id: 995,
        name: 'Coins',
        category,
        quantity: 10,
        unit: 1,
        automatic: false,
      });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
  });
  await page.reload();
  await expect(page.locator('#lastMarketCheck')).toContainText(
    '2 of 2 quotes fresh',
  );
});

test('one holdings list shows ownership indicators and filters without changing portfolio data', async ({
  page,
}) => {
  await page.evaluate(() => {
    const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    items.push({
      ...items[0],
      id: 1057,
      name: 'Owned hat',
      category: 0,
      quantity: 2,
    });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
  });
  await page.reload();
  await openHoldings(page);
  const filter = page.getByRole('combobox', {
    name: 'Filter holdings',
    exact: true,
  });
  await expect(filter).toHaveValue('all');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(3);
  await expect(page.locator('#holdingsList .holding-kind')).toHaveText([
    'Invested',
    'Owned',
    'Owned',
  ]);
  const before = await page.evaluate(() =>
    window.testStorage.getItem('rs3-holdings'),
  );
  await filter.selectOption('owned');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(2);
  await expect(page.locator('#holdingsList')).toContainText('Owned hat');
  await filter.selectOption('invested');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(1);
  await expect(page.locator('#holdingsList')).toContainText('Test hat');
  await filter.selectOption('all');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(3);
  expect(
    await page.evaluate(() => window.testStorage.getItem('rs3-holdings')),
  ).toBe(before);
});

test('desktop trading capital keeps the amount beside its label', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  const label = await page.locator('.trading-capital > span').boundingBox();
  const value = await page.locator('#tradingCapital').boundingBox();
  expect(value.x - label.x - label.width).toBeLessThanOrEqual(16);
});

test('reordering a filtered list preserves each holding and its ownership type', async ({
  page,
}) => {
  await page.evaluate(() => {
    const item = JSON.parse(window.testStorage.getItem('rs3-holdings'))[0];
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify([
        item,
        { ...item, id: 1058, name: 'Owned hat', category: 0, quantity: 7 },
        { ...item, id: 1057, name: 'Other investment', quantity: 9 },
      ]),
    );
  });
  await page.reload();
  await openHoldings(page);
  await page
    .getByRole('combobox', { name: 'Filter holdings', exact: true })
    .selectOption('invested');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(2);
  await page.locator('#holdingsList .holding').first().focus();
  await page.keyboard.press('ArrowDown');
  const items = await page.evaluate(() =>
    JSON.parse(window.testStorage.getItem('rs3-holdings')),
  );
  expect(items.map((item) => item.id)).toEqual([1058, 1057, 1044, 995]);
  expect(items.map((item) => [item.quantity, item.category])).toEqual([
    [7, 0],
    [9, 4],
    [3, 4],
    [0, 3],
  ]);
  await page.reload();
  await expect(
    page.getByRole('combobox', { name: 'Filter holdings', exact: true }),
  ).toHaveValue('invested');
  await expect(page.locator('#holdingsList .item-label')).toHaveText([
    'Other investment',
    'Test hat',
  ]);
});

test('desktop buy and sell quotes stay together in compact aligned columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  const quotes = page.locator('#flipEditor .quote-details').first();
  const buy = await quotes.locator('dt').nth(0).boundingBox(),
    sell = await quotes.locator('dt').nth(1).boundingBox();
  expect(sell.x - buy.x).toBeLessThanOrEqual(180);
  expect(sell.y).toBe(buy.y);
  const value = await quotes.locator('dd').nth(1).boundingBox();
  expect(value.x).toBe(sell.x);
});

test('instant buy and sell prices retain exact comma-separated GP values', async ({
  page,
}) => {
  const time = Math.floor(Date.now() / 1000);
  await page.route('https://prices.runescape.wiki/**/latest', (route) =>
    route.fulfill({
      json: {
        data: {
          1050: {
            high: 12345678,
            highTime: time,
            low: 12000123,
            lowTime: time - 60,
          },
        },
      },
    }),
  );
  await page.evaluate(() => localStorage.removeItem('rs3-market'));
  await page.reload();
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await expect(page.locator('#recentTradeRows')).toContainText('12.35M GP');
  await expect(
    page.locator('#recentTradeRows [title="12,345,678 GP per item"]'),
  ).toHaveText('12.35M GP');
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  await expect(
    page.locator('#flipEditor [data-trade-side="Instant buy"]'),
  ).toHaveText('12,345,678 GP');
  await expect(
    page.locator('#flipEditor [data-trade-side="Instant sell"]'),
  ).toHaveText('12,000,123 GP');
});

test('Market Activity includes valid quotes below 1,000 GP', async ({
  page,
}) => {
  await page.evaluate(() => {
    const holdings = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    holdings.push({
      id: 561,
      name: 'Low value item',
      category: 7,
      quantity: 1,
      unit: 500,
      automatic: true,
    });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(holdings));
  });
  const time = Math.floor(Date.now() / 1000);
  await page.route('https://prices.runescape.wiki/**/latest', (route) =>
    route.fulfill({
      json: {
        data: {
          1044: { high: 1400, highTime: time, low: 1200, lowTime: time - 60 },
          1050: {
            high: 2000,
            highTime: time - 30,
            low: 1800,
            lowTime: time - 90,
          },
          561: { high: 800, highTime: time, low: 700, lowTime: time - 60 },
        },
      },
    }),
  );
  await page.evaluate(() => localStorage.removeItem('rs3-market'));
  await page.reload();
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await expect(page.locator('#recentTradeRows')).toContainText(
    'Low value item',
  );
  await expect(page.locator('#recentTradeRows')).toContainText('800 GP');
  await expect(page.locator('#trades > p').first()).toHaveText(
    'Latest reported buy/sell quotes',
  );
});

test('expanded cards integrate quote times and show net flip returns without duplicates', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  const flip = page
    .locator('#flipEditor .flip-row')
    .filter({ hasText: 'Santa hat' });
  await expect(flip.locator('.quote-details time').first()).toBeHidden();
  await expect(flip.locator('.net-returns')).toBeHidden();
  await flip.locator('.position-summary').click();
  await expect(flip.locator('.quote-details time')).toHaveCount(2);
  await expect(flip.locator('.quote-details time').first()).toBeVisible();
  await expect(flip.locator('.net-returns')).toContainText('Net margin / item');
  await expect(flip.locator('.net-returns')).toContainText('Net ROI');
  await expect(flip.locator('.net-returns')).toContainText('160 GP');
  await expect(flip.locator('.net-returns')).toContainText('8.89%');
  await expect(flip.locator('.net-returns [data-result="gain"]')).toHaveCount(
    2,
  );
  await expect(flip.locator('.item-market-trade')).toHaveCount(0);
  await expect(flip.locator('.item-market-activity')).toBeEmpty();
  await expect(flip.locator('.item-market-activity')).toBeHidden();
  await flip.locator('.position-summary').click();
  await expect(flip.locator('.quote-details time').first()).toBeHidden();
  await page
    .getByRole('button', { name: 'Long-term Holdings', exact: true })
    .click();
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  await expect(holding.locator('.quote-details')).toBeHidden();
  await holding.locator('.position-summary').click();
  await expect(holding.locator('.quote-details time').first()).toBeVisible();
  await expect(holding.locator('.quote-details')).toContainText('1,400 GP');
  await expect(holding.locator('.item-market-trade')).toHaveCount(0);
  await expect(holding.locator('.item-market-activity')).toBeEmpty();
  await expect(holding.locator('.item-market-activity')).toBeHidden();
});

for (const scenario of [
  { high: 1600, low: 2000, margin: '-432 GP', roi: '-21.60%', result: 'loss' },
  { high: 2000, low: 1960, margin: '0 GP', roi: '0.00%', result: 'neutral' },
  { high: 2000, low: 2000, margin: '-40 GP', roi: '-2.00%', result: 'loss' },
  {
    high: 2000,
    low: null,
    margin: 'Unavailable',
    roi: 'Unavailable',
    result: 'neutral',
  },
]) {
  test(`net flip returns handle ${scenario.result} with buy ${scenario.high} and sell ${scenario.low}`, async ({
    page,
  }) => {
    await page.route('https://prices.runescape.wiki/**/latest', (route) => {
      const time = Math.floor(Date.now() / 1000);
      return route.fulfill({
        json: {
          data: {
            1050: {
              high: scenario.high,
              highTime: time,
              low: scenario.low,
              lowTime: time,
            },
          },
        },
      });
    });
    await page.evaluate(() => localStorage.removeItem('rs3-market'));
    await page.reload();
    await page.waitForFunction(
      () => document.documentElement.dataset.refreshing === 'false',
    );
    await nav(page)
      .getByRole('button', { name: 'Trading', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Active Flips', exact: true })
      .click();
    const flip = page
      .locator('#flipEditor .flip-row')
      .filter({ hasText: 'Santa hat' });
    await flip.locator('.position-summary').click();
    const values = flip.locator('.net-returns dd');
    await expect(values).toHaveText([scenario.margin, scenario.roi]);
    await expect(
      flip.locator(`.net-returns [data-result="${scenario.result}"]`),
    ).toHaveCount(2);
  });
}

test('trading cards expand independently and retain expansion through edits', async ({
  page,
}) => {
  await page.evaluate(() => {
    const holdings = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    holdings.push({
      id: 1050,
      name: 'Santa hat',
      category: 4,
      quantity: 1,
      unit: 1800,
      automatic: false,
    });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(holdings));
    const flips = JSON.parse(window.testStorage.getItem('rs3-flips'));
    flips.push({
      id: 1044,
      name: 'Test hat',
      quantity: 1,
      buy: null,
      target: null,
    });
    window.testStorage.setItem('rs3-flips', JSON.stringify(flips));
  });
  await page.evaluate(() => localStorage.removeItem('rs3-market'));
  await page.reload();
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  const flip = page
    .locator('#flipEditor .flip-row')
    .filter({ hasText: 'Santa hat' });
  const flipToggle = flip.locator('.item-activity-toggle');
  await expect(flipToggle).toBeVisible();
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(flipToggle.locator('path')).toHaveAttribute(
    'd',
    'M2 4 6 8 10 4',
  );
  await flip.locator('.position-summary').click();
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(flipToggle.locator('path')).toHaveAttribute(
    'd',
    'M2 8 6 4 10 8',
  );
  const otherFlip = page
    .locator('#flipEditor .flip-row')
    .filter({ hasText: 'Test hat' });
  const otherFlipToggle = otherFlip.locator('.item-activity-toggle');
  await expect(otherFlipToggle).toHaveAttribute('aria-expanded', 'false');
  await otherFlip.locator('.position-summary').click();
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(otherFlipToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(otherFlipToggle.locator('path')).toHaveAttribute(
    'd',
    'M2 8 6 4 10 8',
  );
  await otherFlip.locator('.position-summary').click();
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(otherFlipToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(otherFlipToggle.locator('path')).toHaveAttribute(
    'd',
    'M2 4 6 8 10 4',
  );
  await otherFlip.locator('.position-summary').click();

  await flip
    .getByRole('button', { name: 'Actions for Santa hat', exact: true })
    .click();
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
  await page
    .getByRole('button', { name: 'Long-term Holdings', exact: true })
    .click();
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Santa hat' });
  const holdingToggle = holding.locator('.item-activity-toggle');
  await expect(holdingToggle).toBeVisible();
  await expect(holdingToggle).toHaveAttribute('aria-expanded', 'false');
  await holdingToggle.focus();
  await page.keyboard.press('Enter');
  await expect(holdingToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(holdingToggle.locator('path')).toHaveAttribute(
    'd',
    'M2 8 6 4 10 8',
  );
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
  const otherHolding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  await otherHolding.locator('.position-summary').click();
  await expect(holdingToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(otherHolding.locator('.item-activity-toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  await holding
    .getByRole('button', { name: 'Actions for Santa hat', exact: true })
    .click();
  await expect(holdingToggle).toHaveAttribute('aria-expanded', 'true');
  await holding
    .getByRole('button', { name: 'Edit Santa hat', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('2');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  const updatedHolding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Santa hat' });
  await expect(updatedHolding.locator('.item-activity-toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(updatedHolding.locator('.quote-details time')).toHaveCount(2);
  await expect(otherHolding.locator('.item-activity-toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(flipToggle).toHaveAttribute('aria-expanded', 'true');
});

test('Coins and RS3 Spirit Shards have no expandable market activity', async ({
  page,
}) => {
  await page.evaluate(() => {
    const holdings = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    holdings.push({
      id: 12183,
      name: 'Spirit shards',
      category: 3,
      quantity: 20,
      unit: 25,
      automatic: true,
    });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(holdings));
  });
  await page.route('https://prices.runescape.wiki/**/latest', (route) => {
    const time = Math.floor(Date.now() / 1000);
    return route.fulfill({
      json: {
        data: {
          12183: { high: 30, highTime: time, low: 20, lowTime: time - 1 },
        },
      },
    });
  });
  await page.reload();
  await openHoldings(page);
  const coins = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Coins' });
  await coins.locator('.position-summary').click();
  await expect(coins.locator('.item-activity-toggle')).toHaveCount(0);
  const shards = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Spirit shards' });
  await expect(shards.locator('.item-activity-toggle')).toHaveCount(0);
  await expect(shards.locator('.item-market-activity')).toHaveCount(0);
  await expect(shards.locator('.quote-details')).toHaveCount(0);
  await expect(page.locator('#recentTradeRows')).not.toContainText(
    'Spirit shards',
  );
  await expect(shards.locator('.position-value')).toHaveText('500 GP');
});

test('expanded item activity fits mobile, tablet and desktop widths', async ({
  page,
}) => {
  await openHoldings(page);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const holding = page
      .locator('#holdingsList .holding')
      .filter({ hasText: 'Test hat' });
    if (
      (await holding
        .locator('.item-activity-toggle')
        .getAttribute('aria-expanded')) !== 'true'
    )
      await holding.locator('.position-summary').click();
    const panel = holding.locator('.quote-details'),
      bounds = await panel.boundingBox();
    await expect(panel).toBeVisible();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await holding.locator('.position-summary').click();
    await expect(panel).toBeHidden();
  }
});

test('Trading has three flat views, one capital total and one price footer', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  const views = page.getByRole('group', { name: 'Trading view', exact: true });
  await expect(
    nav(page).getByRole('button', { name: 'Holdings', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('#holdings, #longtermRows')).toHaveCount(0);
  await expect(views.getByRole('button')).toHaveText([
    'Market Activity',
    'Active Flips',
    'Long-term Holdings',
  ]);
  await expect(
    views.getByRole('button', { name: 'Market Activity', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tradingCapital')).toHaveText('3,800 GP');
  await views
    .getByRole('button', { name: 'Active Flips', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Add flip', exact: true }),
  ).toBeVisible();
  await expect(page.locator('#flipEditor .quote-details')).toContainText(
    'Instant buy',
  );
  await expect(page.locator('#flipEditor .quote-details')).toContainText(
    'Instant sell',
  );
  await views
    .getByRole('button', { name: 'Long-term Holdings', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Add flip', exact: true }),
  ).toBeHidden();
  await expect(page.locator('#holdingsList')).toContainText('Test hat');
  await openHoldings(page);
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await expect(
    views.getByRole('button', { name: 'Long-term Holdings', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await views
    .getByRole('button', { name: 'Market Activity', exact: true })
    .click();
  await expect(page.locator('#recentTradeRows .trade-report')).toHaveCount(4);
  await expect(
    page.locator('#recentTradeRows .trade-report').first(),
  ).toContainText('Test hat');
  await expect(
    page.locator('#recentTradeRows .trade-report').nth(1),
  ).toContainText('Santa hat');
  await expect(page.locator('[data-trade-group]')).toHaveCount(0);
  await expect(page.locator('#priceFooter #lastMarketCheck')).toBeVisible();
  await expect(page.locator('#priceFooter #wikiSource')).toHaveCount(1);
  await page.reload();
  await expect(
    views.getByRole('button', { name: 'Market Activity', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('holding rows use neutral linked names and an accessible overflow menu', async ({
  page,
}) => {
  await openHoldings(page);
  const row = page.locator('#holdingsList .holding').first();
  const name = row.getByRole('link', { name: 'Test hat', exact: true });
  expect(
    await name.evaluate(
      (element) =>
        getComputedStyle(element).color ===
        getComputedStyle(document.body).color,
    ),
  ).toBe(true);
  await expect(name).toHaveCSS('text-decoration-line', 'none');
  await expect(row.locator('.position-value')).toHaveText('300 GP');
  await expect(
    row.getByRole('button', { name: 'Edit Test hat', exact: true }),
  ).toBeHidden();
  const actions = row.getByRole('button', {
    name: 'Actions for Test hat',
    exact: true,
  });
  await actions.click();
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await row.getByRole('button', { name: 'Edit Test hat', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Edit Test hat');
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();
});

test('tapping an overflow trigger twice clears its mobile highlight', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Touch interaction regression');
  await openHoldings(page);
  const actions = page.getByRole('button', {
    name: 'Actions for Test hat',
    exact: true,
  });
  const background = await actions.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  const color = await actions.evaluate(
    (element) => getComputedStyle(element).color,
  );
  await actions.tap();
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  expect(
    await actions.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    ),
  ).not.toBe(background);
  await actions.tap();
  await expect(actions).toHaveAttribute('aria-expanded', 'false');
  await expect(actions).toHaveCSS('background-color', background);
  await expect(actions).toHaveCSS('color', color);
});

test('tapping outside an overflow menu closes it with short and long item lists', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Touch interaction regression');
  await openHoldings(page);

  for (const count of [3, 12]) {
    await page.evaluate((count) => {
      const item = JSON.parse(window.testStorage.getItem('rs3-holdings'))[0];
      window.testStorage.setItem(
        'rs3-holdings',
        JSON.stringify(
          Array.from({ length: count }, (_, index) => ({
            ...item,
            id: 3000 + index,
            name: 'Outside test ' + index,
          })),
        ),
      );
    }, count);
    await page.reload();
    await openHoldings(page);

    const trigger = page.getByRole('button', {
      name: 'Actions for Outside test 0',
      exact: true,
    });
    await trigger.tap();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await page.locator('.trading-heading h2').tap();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  }
});

test('dismissing an item menu on another card does not expand that card', async ({
  page,
  isMobile,
}) => {
  await openHoldings(page);

  const first = page
      .locator('#holdingsList .holding')
      .filter({ hasText: 'Test hat' }),
    second = page
      .locator('#holdingsList .holding')
      .filter({ hasText: 'Santa hat' }),
    trigger = first.getByRole('button', {
      name: 'Actions for Test hat',
      exact: true,
    });
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  const summary = second.locator('.position-summary');
  if (isMobile) await summary.tap();
  else await summary.click();

  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(second.locator('.item-activity-toggle')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(second).not.toHaveClass(/activity-expanded/);
});

test('choosing a dropdown option clears focus from the closed control', async ({
  page,
}) => {
  await openHoldings(page);
  const filter = page.getByRole('combobox', {
    name: 'Filter holdings',
    exact: true,
  });
  await filter.focus();
  await filter.selectOption('owned');
  await expect(filter).not.toBeFocused();
});

test('a migrated legacy Trading selection cannot override later Market Activity selections', async ({
  page,
}) => {
  await page.evaluate(() => {
    sessionStorage.setItem('rs3-current-page', 'trades');
    sessionStorage.setItem('rs3-trade-group', 'holding');
  });
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Long-term Holdings', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByRole('button', { name: 'Market Activity', exact: true })
    .click();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Market Activity', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('a saved Holdings page opens the consolidated Long-term Holdings view', async ({
  page,
}) => {
  await page.evaluate(() =>
    sessionStorage.setItem('rs3-current-page', 'holdings'),
  );
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Long-term Holdings', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Add item', exact: true }),
  ).toBeVisible();
  await expect(
    nav(page).getByRole('button', { name: 'Trading', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});

test('Long-term Holdings edits the correct Owned or Invested position when IDs match', async ({
  page,
}) => {
  await page.evaluate(() => {
    const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    items.push({ ...items[0], category: 0, quantity: 1 });
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
  });
  await page.reload();
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await page
    .getByRole('button', { name: 'Long-term Holdings', exact: true })
    .click();
  await page
    .getByRole('combobox', { name: 'Filter holdings', exact: true })
    .selectOption('owned');
  const row = page.locator('#holdingsList .holding').filter({
    has: page.getByRole('button', {
      name: 'Actions for Test hat',
      exact: true,
    }),
  });
  await row
    .getByRole('button', { name: 'Actions for Test hat', exact: true })
    .click();
  await row.getByRole('button', { name: 'Edit Test hat', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('5');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('rs3-holdings')).map(
        (item) => item.quantity,
      ),
    ),
  ).toEqual([3, 0, 5]);
  await expect(
    row.getByRole('button', { name: 'Actions for Test hat', exact: true }),
  ).toBeFocused();
});

test('removing the final non-cash holding returns focus to the permanent Coins row', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  const tab = page.getByRole('button', {
    name: 'Long-term Holdings',
    exact: true,
  });
  await tab.click();
  const row = page.locator('#holdingsList .holding');
  await row
    .getByRole('button', { name: 'Actions for Test hat', exact: true })
    .click();
  await row
    .getByRole('button', { name: 'Remove Test hat', exact: true })
    .click();
  await expect(page.locator('#holdingsList .holding')).toHaveCount(1);
  await expect(page.locator('#holdingsList')).toContainText('Coins');
  await expect(
    page.getByRole('button', { name: 'Actions for Coins', exact: true }),
  ).toBeFocused();
});

test('overflow options near the bottom stay above fixed navigation and dismiss with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    const item = JSON.parse(window.testStorage.getItem('rs3-holdings'))[0];
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify(
        Array.from({ length: 12 }, (_, index) => ({
          ...item,
          id: 3000 + index,
          name: 'Holding ' + index,
        })),
      ),
    );
  });
  await page.reload();
  await openHoldings(page);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const row = page.locator('#holdingsList .holding').filter({
      has: page.getByRole('button', {
        name: 'Actions for Holding 11',
        exact: true,
      }),
    }),
    trigger = row.getByRole('button', {
      name: 'Actions for Holding 11',
      exact: true,
    });
  await trigger.click();
  const menu = row.locator('.overflow-options');
  await expect(menu).toBeVisible();
  const bounds = await menu.boundingBox(),
    navigation = await nav(page).boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(navigation.y);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('overflow menus scroll internally when neither side has enough room for every action', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.evaluate(() => {
    const item = JSON.parse(window.testStorage.getItem('rs3-holdings'))[0];
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify(
        Array.from({ length: 10 }, (_, index) => ({
          ...item,
          id: 3000 + index,
          name: 'Holding ' + index,
        })),
      ),
    );
  });
  await page.reload();
  await openHoldings(page);
  await page.evaluate(() => window.scrollTo(0, 70));
  const row = page.locator('#holdingsList .holding').first();
  await row
    .getByRole('button', { name: 'Actions for Holding 0', exact: true })
    .click();
  const menu = row.locator('.overflow-options');
  const bounds = await menu.boundingBox(),
    navigation = await nav(page).boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(navigation.y);
  const remove = menu.getByRole('button', {
    name: 'Remove Holding 0',
    exact: true,
  });
  await remove.scrollIntoViewIfNeeded();
  const button = await remove.boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(0);
  expect(button.y + button.height).toBeLessThanOrEqual(navigation.y);
});

test('History presents current wealth, a useful first-snapshot state and a 2 by 2 sales summary', async ({
  page,
}) => {
  const wealth = await page.locator('#totalWealth').textContent();
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  await expect(
    page.getByText(
      'Totals use net proceeds when tax is recorded. Older sales are unchanged.',
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(page.locator('#historyTotal')).toHaveText(wealth);
  await expect(page.locator('#historyChart')).toBeHidden();
  await expect(page.locator('#historyEmpty')).toContainText(
    /more history|more snapshots/i,
  );
  await expect(page.locator('#historyEmpty')).toHaveCSS(
    'border-bottom-width',
    '0px',
  );
  const sideBySide = page.viewportSize().width >= 900;
  await expect(page.locator('#history .sales-section')).toHaveCSS(
    sideBySide ? 'border-left-width' : 'border-top-width',
    '1px',
  );
  const cells = page.locator('#salesSummary .sales-totals > div');
  await expect(cells).toHaveCount(4);
  const bounds = await Promise.all(
    (await cells.all()).map((cell) => cell.boundingBox()),
  );
  expect(bounds[0].y).toBe(bounds[1].y);
  expect(bounds[2].y).toBe(bounds[3].y);
  expect(bounds[2].y).toBeGreaterThan(bounds[0].y);
  const heading = await page.locator('#salesHeading').boundingBox();
  const range = page.getByRole('combobox', { name: 'Sales date range' });
  const filter = await range.boundingBox();
  expect(Math.abs(filter.y - heading.y)).toBeLessThan(20);
  await range.selectOption('custom');
  await expect(page.getByLabel('Start date', { exact: true })).toBeVisible();
  await page.getByLabel('Start date', { exact: true }).fill('2099-01-01');
  await expect(page.locator('#salesEmpty')).toHaveText(
    'No sales in this date range.',
  );
  await range.selectOption('all');
  await expect(page.locator('#salesRows .sales-row')).toHaveCount(1);
  await expect(page.getByLabel('Start date', { exact: true })).toBeHidden();
});

for (const width of [320, 390, 768, 1280]) {
  test(`all Trading views, menus and page footer fit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await nav(page)
      .getByRole('button', { name: 'Trading', exact: true })
      .click();
    for (const view of [
      'Active Flips',
      'Long-term Holdings',
      'Market Activity',
    ]) {
      await page.getByRole('button', { name: view, exact: true }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page.locator('#wikiSource').scrollIntoViewIfNeeded();
    if (width <= 640) {
      const footer = await page.locator('#wikiSource').boundingBox(),
        navigation = await nav(page).boundingBox();
      expect(footer.y + footer.height).toBeLessThanOrEqual(navigation.y);
    }
  });
}

test('holding quote carets stay centered in both directions', async ({
  page,
}) => {
  await openHoldings(page);
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  const toggle = holding.locator('.item-activity-toggle');
  const caret = toggle.locator('svg'),
    path = caret.locator('path');
  const caretCenterOffset = () =>
    caret.evaluate((icon) => {
      const iconBounds = icon.getBoundingClientRect(),
        buttonBounds = icon.parentElement.getBoundingClientRect();
      return Math.abs(
        iconBounds.top +
          iconBounds.height / 2 -
          (buttonBounds.top + buttonBounds.height / 2),
      );
    });
  await expect(holding.locator('.quote-details')).toBeHidden();
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(path).toHaveAttribute('d', 'M2 4 6 8 10 4');
  await expect.poll(caretCenterOffset).toBeLessThanOrEqual(0.5);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(path).toHaveAttribute('d', 'M2 8 6 4 10 8');
  await expect(holding.locator('.quote-details')).toBeVisible();
  await expect.poll(caretCenterOffset).toBeLessThanOrEqual(0.5);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(path).toHaveAttribute('d', 'M2 4 6 8 10 4');
  await expect(holding.locator('.quote-details')).toBeHidden();
});

test('expanded holding caret does not retain a highlight', async ({ page }) => {
  await openHoldings(page);
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  const toggle = holding.locator('.item-activity-toggle');
  const collapsedBackground = await toggle.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.blur();
  await page.locator('h1').hover();
  await expect
    .poll(() =>
      toggle.evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe(collapsedBackground);
});

test('tapping an activity toggle does not leave a sticky touch highlight', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Touch interaction regression');
  await openHoldings(page);
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  const toggle = holding.locator('.item-activity-toggle');
  const baseline = await toggle.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
    };
  });
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveCSS('background-color', baseline.background);
  await expect(toggle).toHaveCSS('color', baseline.color);
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveCSS('background-color', baseline.background);
  await expect(toggle).toHaveCSS('color', baseline.color);
});

test('CSS hover styles are restricted to hover-capable devices', async ({
  page,
}) => {
  const violations = await page.evaluate(() => {
    const invalidSelectors = [];
    const inspectRules = (rules, hoverCapable = false) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule) {
          const allowsHover =
            hoverCapable ||
            /\(\s*hover\s*:\s*hover\s*\)/i.test(rule.conditionText);
          inspectRules(rule.cssRules, allowsHover);
        } else if (
          rule instanceof CSSStyleRule &&
          rule.selectorText.includes(':hover') &&
          !hoverCapable
        ) {
          invalidSelectors.push(rule.selectorText);
        } else if (rule.cssRules) {
          inspectRules(rule.cssRules, hoverCapable);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      if (!sheet.href || new URL(sheet.href).origin === location.origin)
        inspectRules(sheet.cssRules);
    }
    return invalidSelectors;
  });
  expect(violations).toEqual([]);
});

test('pointer dismissal leaves no button outline while keyboard focus stays visible', async ({
  page,
}) => {
  await openHoldings(page);
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  const trigger = holding.getByRole('button', {
    name: 'Actions for Test hat',
    exact: true,
  });
  await trigger.click();
  await holding
    .getByRole('button', { name: 'Edit Test hat', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toHaveCSS('outline-style', 'none');
  await trigger.click();
  await trigger.click();
  await expect(trigger).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS('outline-style', 'solid');
});

test('pointer-restored focus on the game switch clears when the window returns', async ({
  page,
}) => {
  const focus = await page.evaluate(() => {
    const gameMode = document.getElementById('gameMode');
    document.documentElement.dataset.inputMethod = 'pointer';
    gameMode.focus();
    window.dispatchEvent(new Event('focus'));
    const pointerFocusCleared = document.activeElement !== gameMode;

    document.documentElement.dataset.inputMethod = 'keyboard';
    gameMode.focus();
    window.dispatchEvent(new Event('focus'));
    return {
      pointerFocusCleared,
      keyboardFocusPreserved: document.activeElement === gameMode,
    };
  });
  expect(focus).toEqual({
    pointerFocusCleared: true,
    keyboardFocusPreserved: true,
  });
});

test('sales menu reserves space beside the proceeds at narrow and wide widths', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const sale = page.locator('.sales-row').first();
    const price = await sale.locator('.sales-result').boundingBox();
    const menu = await sale.locator('.overflow-trigger').boundingBox();
    expect(price.x + price.width).toBeLessThanOrEqual(menu.x);
  }
});

test('Trading remembers each selected sub-tab after navigating away and reloading', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  for (const name of [
    'Active Flips',
    'Long-term Holdings',
    'Market Activity',
  ]) {
    await page.getByRole('button', { name, exact: true }).click();
    for (const destination of ['History', 'Settings']) {
      await nav(page)
        .getByRole('button', { name: destination, exact: true })
        .click();
      await nav(page)
        .getByRole('button', { name: 'Trading', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    await nav(page)
      .getByRole('button', { name: 'History', exact: true })
      .click();
    await page.reload();
    await nav(page)
      .getByRole('button', { name: 'Trading', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  }
});

test('expanded holdings show after-tax performance and cost basis independently of quote issues', async ({
  page,
}) => {
  await openHoldings(page);
  const holding = page
    .locator('#holdingsList .holding')
    .filter({ hasText: 'Test hat' });
  await expect(holding.locator('.holding-performance')).toBeHidden();
  await holding.locator('.position-summary').click();
  await expect(holding.locator('.holding-performance')).toContainText('54 GP');
  await expect(holding.locator('.holding-performance')).toContainText('22.50%');
  await expect(holding.locator('.holding-cost')).toHaveText(
    'Cost basis: 80 GP/item',
  );
  await expect(
    holding.locator('.holding-performance [data-result="gain"]'),
  ).toHaveCount(2);
});
test('equivalent last item cards have consistent vertical padding', async ({
  page,
}) => {
  await page.route('https://prices.runescape.wiki/**/latest', (route) => {
    const time = Math.floor(Date.now() / 1000);
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          [1044, 1050, 561].map((id) => [
            id,
            { high: 1400, highTime: time, low: 1200, lowTime: time },
          ]),
        ),
      },
    });
  });
  await page.evaluate(() => localStorage.removeItem('rs3-market'));

  await page.evaluate(() => {
    window.testStorage.setItem(
      'rs3-flips',
      JSON.stringify(
        [1044, 1050, 561].map((id) => ({
          id,
          name: 'Test item',
          quantity: 1,
          buy: null,
          target: null,
        })),
      ),
    );
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify(
        [1044, 1050, 561].map((id) => ({
          id,
          name: 'Test item',
          category: 4,
          quantity: 1,
          unit: 100,
          automatic: false,
        })),
      ),
    );
  });
  await page.reload();
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  for (const [tab, selector] of [
    ['Active Flips', '#flipEditor'],
    ['Long-term Holdings', '#holdingsList'],
  ]) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    const metrics = await page
      .locator(`${selector} .position-row`)
      .filter({ hasText: 'Test item' })
      .evaluateAll((rows) =>
        rows.map((row) => {
          const style = getComputedStyle(row),
            bounds = row.getBoundingClientRect();
          return {
            height: bounds.height,
            top: style.paddingTop,
            bottom: style.paddingBottom,
            border: style.borderBottomWidth,
            margin: style.marginBottom,
          };
        }),
      );

    expect(metrics.at(-1).top).toBe(metrics[0].top);
    expect(metrics.at(-1).bottom).toBe(metrics[0].bottom);
    const footerGap = await page.evaluate((selector) => {
      const list = document.querySelector(selector).getBoundingClientRect();
      return (
        document.getElementById('priceFooter').getBoundingClientRect().top -
        list.bottom
      );
    }, selector);
    expect(footerGap).toBeLessThanOrEqual(1);

    expect(
      Math.abs(metrics.at(-1).height - metrics[0].height),
    ).toBeLessThanOrEqual(1);
  }
});

for (const scenario of [
  { cost: 120, unit: 100, profit: '-66 GP', roi: '-18.33%', result: 'loss' },
  { cost: 98, unit: 100, profit: '0 GP', roi: '0.00%', result: 'neutral' },
  { cost: 0, unit: 100, profit: '294 GP', roi: 'Unavailable', result: 'gain' },
  {
    cost: null,
    unit: 100,
    profit: 'Unavailable',
    roi: 'Unavailable',
    result: 'neutral',
  },
  {
    cost: 80,
    unit: null,
    profit: 'Unavailable',
    roi: 'Unavailable',
    result: 'neutral',
  },
]) {
  test(`holding performance handles cost ${scenario.cost} and valuation ${scenario.unit}`, async ({
    page,
  }) => {
    await page.evaluate(({ cost, unit }) => {
      const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
      Object.assign(items[0], { cost, unit, automatic: unit === null });
      if (unit === null) localStorage.removeItem('rs3-market');
      window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
    }, scenario);
    if (scenario.unit === null) {
      await page.route('https://prices.runescape.wiki/**/latest', (route) =>
        route.fulfill({ json: { data: {} } }),
      );
    }
    await page.reload();
    await openHoldings(page);
    const holding = page
      .locator('#holdingsList .holding')
      .filter({ hasText: 'Test hat' });
    await holding.locator('.position-summary').click();
    if (scenario.cost === null) {
      await expect(
        holding.locator('.holding-performance .net-returns'),
      ).toBeHidden();
      await expect(holding.locator('.holding-performance')).toBeHidden();
      await expect(holding.locator('.holding-cost')).toBeEmpty();
    } else {
      await expect(
        holding.locator('.holding-performance .net-returns'),
      ).toBeVisible();
    }
    await expect(holding.locator('.holding-performance dd')).toHaveText([
      scenario.profit,
      scenario.roi,
    ]);
    await expect(
      holding.locator('.holding-performance dd').first(),
    ).toHaveAttribute('data-result', scenario.result);
    await expect(holding.locator('.holding-cost')).toHaveText(
      scenario.cost === null ? '' : `Cost basis: ${scenario.cost} GP/item`,
    );
    await holding.locator('.position-summary').click();
    await expect(holding.locator('.holding-performance')).toBeHidden();
  });
}

test('sales item action menus omit the details option', async ({ page }) => {
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  const row = page.locator('#salesRows .sales-row').first();
  const menu = row.getByRole('button', { name: /Actions for/ });
  await menu.click();
  await expect(
    row.getByRole('button', { name: 'View details', exact: true }),
  ).toHaveCount(0);
  await expect(
    row.getByRole('button', { name: 'Hide details', exact: true }),
  ).toHaveCount(0);
  await expect(row.getByRole('button', { name: /Delete sale/ })).toBeVisible();
});

test('sales item names link independently of the details disclosure', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  const row = page.locator('#salesRows .sales-row').first(),
    disclosure = row.locator('.sale-details'),
    toggle = row.locator('.sale-details-toggle'),
    itemLink = row.locator('.item-label a'),
    caret = toggle.locator('svg path');
  await expect(itemLink).toBeVisible();
  await expect(itemLink).toHaveAttribute(
    'href',
    'https://prices.runescape.wiki/rs/item/1044',
  );
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(caret).toHaveAttribute('d', 'M2 4 6 8 10 4');
  await expect(disclosure).toBeHidden();
  await expect(disclosure.locator('a')).toHaveCount(0);
  await row.locator('.sales-result').click();
  await expect(disclosure).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(caret).toHaveAttribute('d', 'M2 8 6 4 10 8');
  await row.locator('.sales-result').click();
  await expect(disclosure).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(caret).toHaveAttribute('d', 'M2 8 6 4 10 8');
  await expect(disclosure).toBeVisible();
  await expect(itemLink).toBeVisible();
});

test('expanded sales cards do not repeat quantity or show a divider', async ({
  page,
}) => {
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  const row = page.locator('#salesRows .sales-row').first();
  await row.locator('.sale-details-toggle').click();
  await expect(row.locator('.position-summary')).toContainText('1 sold');
  const disclosure = row.locator('.sale-details');
  const note = disclosure.locator(':scope > .muted');
  await expect(note).toContainText('120 GP/item');
  await expect(note).not.toContainText('1 ×');
  await expect(
    disclosure.getByText('Net proceeds', { exact: true }),
  ).toBeVisible();
  await expect(disclosure.getByText('Sale total', { exact: true })).toHaveCount(
    0,
  );
  await expect(disclosure).toHaveCSS('border-top-style', 'none');
});
