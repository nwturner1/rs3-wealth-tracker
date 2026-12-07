import {
  test,
  expect,
  openHoldings,
  editItem,
  itemAction,
} from './fixtures.js';

const key = 'rs3-wealth-portfolios';
const read = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
const nav = (page) => page.getByRole('navigation', { name: 'Views' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (
      localStorage.getItem('rs3-wealth-portfolios') ||
      localStorage.getItem('rs3-holdings')
    )
      return;
    localStorage.setItem(
      'rs3-holdings',
      JSON.stringify([
        {
          id: 1044,
          name: 'Test hat',
          category: 4,
          quantity: 3,
          unit: 100,
          cost: 80,
          automatic: false,
        },
      ]),
    );
    localStorage.setItem(
      'osrs-holdings',
      JSON.stringify([
        {
          id: 995,
          name: 'Coins',
          category: 3,
          quantity: 20,
          unit: 1,
          automatic: false,
        },
      ]),
    );
  });
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
});

async function failWrites(page, fail = true) {
  await page.evaluate((fail) => {
    window.originalStorageWrite ??= Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'rs3-wealth-portfolios' && fail)
        throw new DOMException('Storage full', 'QuotaExceededError');
      return window.originalStorageWrite.call(this, key, value);
    };
  }, fail);
}

test('failed editing and undo preserve the previous record and recover without a reload', async ({
  page,
}) => {
  await openHoldings(page);
  const initial = await read(page);
  await failWrites(page);
  await editItem(page, 'Test hat');
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('9');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.locator('.dialog-error')).toContainText('Storage full');
  expect(await read(page)).toEqual(initial);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await failWrites(page, false);
  await itemAction(page, 'Test hat', 'Remove Test hat');
  await expect(page.locator('#undoRemove')).toBeVisible();
  const removed = await read(page);
  await failWrites(page);
  await page.locator('#undoRemove').click();
  expect(await read(page)).toEqual(removed);
  await expect(page.locator('#undoRemove')).toBeVisible();
  await failWrites(page, false);
  await page.locator('#undoRemove').click();
  expect((await read(page)).portfolios.rs3.holdings[0].quantity).toBe(3);
});

test('a backup restores both games in one write and a failed restore changes neither game', async ({
  page,
}) => {
  const initial = await read(page);
  const backup = structuredClone(initial);
  backup.portfolios.rs3.holdings[0].quantity = 101;
  backup.portfolios.osrs.holdings[0].quantity = 202;
  const file = {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  };
  await nav(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await failWrites(page);
  await page.locator('#import').setInputFiles(file);
  await expect(page.locator('#status')).toContainText('Storage full');
  expect(await read(page)).toEqual(initial);
  await failWrites(page, false);
  await page.evaluate(() => {
    window.portfolioWrites = 0;
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'rs3-wealth-portfolios') window.portfolioWrites++;
      return write.call(this, key, value);
    };
  });
  await page.locator('#import').setInputFiles(file);
  await expect
    .poll(async () => (await read(page)).portfolios.rs3.holdings[0].quantity)
    .toBe(101);
  expect((await read(page)).portfolios.osrs.holdings[0].quantity).toBe(202);
  expect(await page.evaluate(() => window.portfolioWrites)).toBe(1);
});

test('a second instance cannot overwrite data and can edit after the writer closes and it reloads', async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await other.route('https://**/*', (route) => route.abort());
  await other.goto(page.url());
  await expect(other.locator('#portfolioAccessNotice')).toBeVisible();
  const initial = await read(page);
  await openHoldings(other);
  await editItem(other, 'Test hat');
  await other
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('9');
  await other
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(other.locator('.dialog-error')).toContainText(
    'Another tracker window',
  );
  expect(await read(page)).toEqual(initial);
  await page.close();
  await other.reload();
  await expect(other.locator('#portfolioAccessNotice')).toBeHidden();
  await editItem(other, 'Test hat');
  await other
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('9');
  await other
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect((await read(other)).portfolios.rs3.holdings[0].quantity).toBe(9);
  await other.close();
});
