import { test, expect, openHoldings } from './fixtures.js';

const items = [1044, 1050, 1057].map((id, i) => ({
  id,
  name: 'Item ' + i,
  category: 0,
  quantity: 1,
  unit: 100,
  automatic: false,
}));
const nav = (page) => page.getByRole('navigation', { name: 'Views' });
async function touch(target, type, x, y) {
  await target.evaluate(
    (element, { type, x, y }) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const point = { identifier: 1, clientX: x, clientY: y };
      Object.defineProperty(event, 'touches', {
        value: type === 'touchend' || type === 'touchcancel' ? [] : [point],
      });
      element.dispatchEvent(event);
    },
    { type, x, y },
  );
}
async function pull(target) {
  const box = await target.boundingBox(),
    x = box.x + 16,
    y = box.y + 12;
  await touch(target, 'touchstart', x, y);
  await touch(target, 'touchmove', x, y + 110);
}
async function dragRow(page, row, isMobile) {
  const box = await row.boundingBox(),
    x = box.x + 16,
    y = box.y + 12;
  if (isMobile) {
    await touch(row, 'touchstart', x, y);
    await expect(row).toHaveClass(/reorder-pressed/);
    await touch(row, 'touchmove', x + 12, y + 8);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 12, y + 8, { steps: 2 });
  }
  const ghost = page.locator('.reorder-ghost');
  await expect(ghost).toBeVisible();
  return { ghost, x, y };
}
async function endDrag(page, row, isMobile, x, y) {
  if (isMobile) await touch(row, 'touchcancel', x + 12, y + 8);
  else await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((items) => {
    if (window.testStorage.getItem('rs3-holdings')) return;
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
    window.testStorage.setItem(
      'rs3-flips',
      JSON.stringify(items.map(({ id, name }) => ({ id, name, quantity: 1 }))),
    );
  }, items);
  await page.route('https://**/*', (route) => {
    if (route.request().url().includes('/latest'))
      return route.fulfill({ json: { data: {} } });
    if (route.request().url().includes('obj_sprite.gif'))
      return route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6YQAAAAASUVORK5CYII=',
          'base64',
        ),
      });
    return route.abort();
  });
  await page.goto('/');
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
});

test('navigation restores a separate scroll position for each top-level page', async ({
  page,
}) => {
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    const spacer = document.createElement('div');
    spacer.style.height = '2400px';
    document.body.append(spacer);
    scrollTo(0, 500);
  });
  const scrollY = () => page.evaluate(() => window.scrollY);
  const clickPage = (name) =>
    nav(page)
      .getByRole('button', { name, exact: true })
      .evaluate((button) => button.click());

  await clickPage('Trading');
  await expect.poll(scrollY).toBe(0);

  await page.evaluate(() => window.scrollTo(0, 800));
  await page
    .getByRole('button', { name: 'Active Flips', exact: true })
    .evaluate((button) => button.click());
  await expect.poll(scrollY).toBe(800);

  await clickPage('History');
  await expect.poll(scrollY).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 300));

  await clickPage('Settings');
  await expect.poll(scrollY).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 200));

  await clickPage('Trading');
  await expect.poll(scrollY).toBe(800);
  await clickPage('Dashboard');
  await expect.poll(scrollY).toBe(500);
  await clickPage('History');
  await expect.poll(scrollY).toBe(300);
  await clickPage('Settings');
  await expect.poll(scrollY).toBe(200);
});

test('dragged long-term holding cards retain their collapsed quote appearance', async ({
  page,
  isMobile,
}) => {
  await openHoldings(page);
  const row = page.locator('#holdingsList .holding').first();
  await expect(row.locator('.quote-details')).toBeHidden();

  const { ghost, x, y } = await dragRow(page, row, isMobile);
  await expect(ghost.locator('.quote-details')).toBeHidden();
  await endDrag(page, row, isMobile, x, y);
});

test('dragged active flips retain their visible quote appearance', async ({
  page,
  isMobile,
}) => {
  await openHoldings(page);
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  const row = page.locator('#flipEditor .holding').first();
  await expect(row.locator('.quote-details')).toBeVisible();

  const { ghost, x, y } = await dragRow(page, row, isMobile);
  await expect(ghost.locator('.quote-details')).toBeVisible();
  await endDrag(page, row, isMobile, x, y);
});

test('refresh indicator stays below the status-bar surface', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Pull refresh is enabled on touch devices.');
  await pull(page.locator('main > header'));
  await expect(page.locator('#pullRefresh')).toHaveText('Release to refresh');
  const indicator = await page.locator('#pullRefresh').boundingBox(),
    surface = await page.locator('.status-bar-surface').boundingBox();
  expect(indicator.y).toBeGreaterThanOrEqual(surface.y + surface.height + 8);
  await touch(page.locator('main > header'), 'touchcancel', 40, 80);
});

test('quick pulls from both item lists refresh, while a held drag does not refresh', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Pull refresh is enabled on touch devices.');
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/latest')) requests++;
  });
  await openHoldings(page);
  for (const [view, list] of [
    ['Long-term Holdings', '#holdingsList'],
    ['Active Flips', '#flipEditor'],
  ]) {
    await page.getByRole('button', { name: view, exact: true }).click();
    const row = page.locator(list + ' .holding').first();
    await pull(row);
    await expect(page.locator('#pullRefresh')).toHaveText('Release to refresh');
    await touch(row, 'touchend', 40, 200);
    await expect
      .poll(() => requests)
      .toBe(view === 'Long-term Holdings' ? 1 : 2);
    await page.waitForFunction(
      () => document.documentElement.dataset.refreshing === 'false',
    );
  }
  const row = page.locator('#flipEditor .holding').first(),
    box = await row.boundingBox();
  await touch(row, 'touchstart', box.x + 16, box.y + 12);
  await expect(row).toHaveClass(/reorder-pressed/);
  await touch(row, 'touchmove', box.x + 16, box.y + 100);
  await expect(page.locator('.reorder-ghost')).toBeVisible();
  await expect(page.locator('#pullRefresh')).toBeHidden();
  await touch(row, 'touchcancel', 40, 200);
  expect(requests).toBe(2);
});

test('switching Trading tabs retains the loaded holding images', async ({
  page,
}) => {
  await openHoldings(page);
  await page.locator('#holdingsList .item-icon.loaded').first().waitFor();
  await page
    .locator('#holdingsList img')
    .first()
    .evaluate((image) => {
      window.savedHoldingImage = image;
    });
  for (const view of ['Active Flips', 'Market Activity']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await page
      .getByRole('button', { name: 'Long-term Holdings', exact: true })
      .click();
    expect(
      await page
        .locator('#holdingsList img')
        .first()
        .evaluate((image) => image === window.savedHoldingImage),
    ).toBe(true);
  }
});

for (const [view, list, key] of [
  ['Long-term Holdings', '#holdingsList', 'rs3-holdings'],
  ['Active Flips', '#flipEditor', 'rs3-flips'],
]) {
  test(`dragging ${view} upward moves the previous card as soon as the pointer enters it`, async ({
    page,
    isMobile,
  }) => {
    await openHoldings(page);
    await page.getByRole('button', { name: view, exact: true }).click();
    const above = page.locator(list + ' .holding').nth(0),
      row = page.locator(list + ' .holding').nth(1);
    const start = await row.boundingBox(),
      target = await above.boundingBox();
    const x = start.x + 16,
      y = start.y + 12,
      endY = target.y + target.height - 1;
    if (isMobile) {
      await touch(row, 'touchstart', x, y);
      await expect(row).toHaveClass(/reorder-pressed/);
      await touch(row, 'touchmove', x, endY);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, endY, { steps: 3 });
    }
    await expect
      .poll(() =>
        above.evaluate((element) => {
          const transform = getComputedStyle(element).transform;
          return transform === 'none' ? 0 : new DOMMatrix(transform).m42;
        }),
      )
      .toBeGreaterThan(0);
    if (isMobile) await touch(row, 'touchend', x, endY);
    else await page.mouse.up();
    expect(
      await page.evaluate(
        (key) =>
          JSON.parse(window.testStorage.getItem(key)).map((item) => item.id),
        key,
      ),
    ).toEqual(
      key === 'rs3-holdings' ? [1050, 1044, 1057, 995] : [1050, 1044, 1057],
    );
  });

  test(`dragging ${view} saves the dropped order across navigation and reload`, async ({
    page,
    isMobile,
    browserName,
  }) => {
    if (browserName === 'chromium') {
      await nav(page)
        .getByRole('button', { name: 'Settings', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Enable test autosave', exact: true })
        .click();
      const backupStatus = page.locator('#autoBackupStatus');
      await expect(backupStatus).toContainText('Backup saved');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(backupStatus).toContainText('Autosave on');
    }
    await openHoldings(page);
    await page.getByRole('button', { name: view, exact: true }).click();
    const row = page.locator(list + ' .holding').first(),
      last = page.locator(list + ' .holding').last();
    const from = await row.boundingBox(),
      to = await last.boundingBox(),
      x = from.x + 16,
      y = from.y + 12,
      endY = to.y + to.height - 6;
    if (isMobile) {
      await touch(row, 'touchstart', x, y);
      await expect(row).toHaveClass(/reorder-pressed/);
      await touch(row, 'touchmove', x, endY);
      await touch(row, 'touchend', x, endY);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, endY, { steps: 8 });
      await page.mouse.up();
    }
    const order =
      key === 'rs3-holdings' ? [1050, 1057, 995, 1044] : [1050, 1057, 1044];
    const labels =
      key === 'rs3-holdings'
        ? ['Item 1', 'Item 2', 'Coins', 'Item 0']
        : ['Item 1', 'Item 2', 'Item 0'];
    expect(
      await page.evaluate(
        (key) =>
          JSON.parse(window.testStorage.getItem(key)).map((item) => item.id),
        key,
      ),
    ).toEqual(order);
    if (browserName === 'chromium') {
      await expect(page.locator('#autoBackupStatus')).toContainText(
        'Backup saved',
      );
      const backupOrder = await page.evaluate(async (key) => {
        const handle = await (
          await navigator.storage.getDirectory()
        ).getFileHandle('rs3-preview-backup.json');
        const backup = JSON.parse(await (await handle.getFile()).text());
        return backup.portfolios.rs3[
          key === 'rs3-holdings' ? 'holdings' : 'flips'
        ].map((item) => item.id);
      }, key);
      expect(backupOrder).toEqual(order);
    }
    await nav(page)
      .getByRole('button', { name: 'Dashboard', exact: true })
      .click();
    await openHoldings(page);
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.locator(list + ' .item-label')).toHaveText(labels);
    await page.reload();
    await expect(page.locator(list + ' .item-label')).toHaveText(labels);
  });
}
