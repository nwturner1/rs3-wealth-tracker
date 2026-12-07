import { test, expect, openHoldings, editItem } from './fixtures.js';
import { createHash } from 'node:crypto';
import { backupEditSignature } from '../src/backup/format.js';

const sale = {
  saleId: 'browser-sale',
  date: '2026-12-05T15:00:00.000Z',
  id: 1044,
  name: 'Test hat',
  category: 4,
  quantity: 1,
  price: 120,
  cost: 80,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    ({ sale }) => {
      if (window.testStorage.getItem('rs3-holdings') === null) {
        window.testStorage.setItem('rs3-holdings', '[]');
        window.testStorage.setItem('rs3-sales', JSON.stringify([sale]));
        window.testStorage.setItem(
          'rs3-item-catalog',
          JSON.stringify({
            at: Date.now(),
            items: [{ id: 995, name: 'Coins' }],
          }),
        );
      }
    },
    { sale },
  );
  await page.route('https://**/*', (route) => route.abort());
});

function navigation(page) {
  return page
    .getByRole('navigation', { name: 'Views' })
    .filter({ visible: true });
}

async function simulateAutosavePermissions(page) {
  await page.addInitScript(() => {
    const query = FileSystemFileHandle.prototype.queryPermission;
    const request = FileSystemFileHandle.prototype.requestPermission;
    const write = FileSystemFileHandle.prototype.createWritable;
    window.fileAccessRequests = 0;
    FileSystemFileHandle.prototype.queryPermission = function (options) {
      return this.name === 'rs3-preview-backup.json'
        ? Promise.resolve(
            window.testStorage.getItem('test-file-access') ?? 'granted',
          )
        : query.call(this, options);
    };
    FileSystemFileHandle.prototype.requestPermission = function (options) {
      if (this.name !== 'rs3-preview-backup.json')
        return request.call(this, options);
      window.fileAccessRequests++;
      const result = window.fileAccessResult ?? 'granted';
      window.testStorage.setItem('test-file-access', result);
      return Promise.resolve(result);
    };
    FileSystemFileHandle.prototype.createWritable = function (options) {
      if (this.name === 'rs3-preview-backup.json' && window.failBackupWrite)
        throw new DOMException('File access expired', 'NotAllowedError');
      return write.call(this, options);
    };
  });
}

for (const loss of ['permission check', 'write failure']) {
  test(`lost autosave access at ${loss} prompts on the current page and resumes from the notice`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'File-handle permissions are available in Chromium.',
    );
    await simulateAutosavePermissions(page);
    await page.goto('/');
    await navigation(page)
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Enable test autosave', exact: true })
      .click();
    await expect(page.locator('#autoBackupStatus')).toContainText(
      'Backup saved',
    );
    await navigation(page)
      .getByRole('button', { name: 'History', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Actions for Test hat', exact: true })
      .click();
    await page.evaluate((loss) => {
      if (loss === 'permission check')
        window.testStorage.setItem('test-file-access', 'prompt');
      else window.failBackupWrite = true;
    }, loss);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: /Delete sale of Test hat/ }).click();
    const notice = page.locator('#autosaveAccessNotice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Autosave paused');
    await expect(page.locator('#history')).toBeVisible();
    expect(await page.evaluate(() => window.fileAccessRequests)).toBe(0);
    const readSales = () =>
      page.evaluate(async () => {
        const handle = await (
          await navigator.storage.getDirectory()
        ).getFileHandle('rs3-preview-backup.json');
        return JSON.parse(await (await handle.getFile()).text()).portfolios.rs3
          .sales;
      });
    expect(await readSales()).toHaveLength(1);
    await page.evaluate(() => {
      window.failBackupWrite = false;
    });
    await notice
      .getByRole('button', { name: 'Allow file access', exact: true })
      .click();
    await expect(notice).toBeHidden();
    await expect.poll(async () => (await readSales()).length).toBe(0);
    expect(await page.evaluate(() => window.fileAccessRequests)).toBe(1);
  });
}

test('returning to the app detects expired access without opening a permission prompt', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'File-handle permissions are available in Chromium.',
  );
  await simulateAutosavePermissions(page);
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  await navigation(page)
    .getByRole('button', { name: 'Dashboard', exact: true })
    .click();
  await page.evaluate(() => {
    window.testStorage.setItem('test-file-access', 'prompt');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#autosaveAccessNotice')).toBeVisible();
  await page.evaluate(() => {
    window.testStorage.setItem('test-file-access', 'granted');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#autosaveAccessNotice')).toBeHidden();
  expect(await page.evaluate(() => window.fileAccessRequests)).toBe(0);
});

test('startup permission notice stays available after denial and disappears when autosave stops', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'File-handle permissions are available in Chromium.',
  );
  await simulateAutosavePermissions(page);
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  await page.evaluate(() =>
    window.testStorage.setItem('test-file-access', 'prompt'),
  );
  await navigation(page)
    .getByRole('button', { name: 'Dashboard', exact: true })
    .click();
  await page.reload();
  const notice = page.locator('#autosaveAccessNotice');
  await expect(notice).toBeVisible();
  await page.evaluate(() => {
    window.fileAccessResult = 'denied';
  });
  await notice
    .getByRole('button', { name: 'Allow file access', exact: true })
    .click();
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('button')).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 500 });
  await navigation(page)
    .getByRole('button', { name: 'History', exact: true })
    .click();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const bounds = await notice.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThan(500 - 60);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Turn off autosave', exact: true })
    .click();
  await expect(notice).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Clear all items', exact: true }),
  ).toBeEnabled();
});

for (const unavailable of [false, true]) {
  test(`Custom dates opens the start-date picker without selecting date text${unavailable ? ' when unavailable' : ''}`, async ({
    page,
  }) => {
    await page.goto('/');
    await navigation(page)
      .getByRole('button', { name: 'History', exact: true })
      .click();
    await page.locator('#salesFrom').evaluate((input, unavailable) => {
      const nativePicker = input.showPicker,
        measure = input.getBoundingClientRect.bind(input);
      window.datePickerRequests = [];
      input.getBoundingClientRect = function () {
        const bounds = measure();
        window.datePickerAnchor = {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        };
        return bounds;
      };
      input.showPicker = function () {
        // Do not read layout here: that would hide the stale-anchor regression.
        window.datePickerRequests.push({
          id: this.id,
          anchor: window.datePickerAnchor,
          focused: document.activeElement === this,
        });
        if (unavailable)
          throw new DOMException('Picker unavailable', 'NotAllowedError');
        nativePicker?.call(this);
      };
    }, unavailable);
    await page
      .getByRole('combobox', { name: 'Sales date range' })
      .selectOption('custom');
    const requests = await page.evaluate(() => window.datePickerRequests);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      id: 'salesFrom',
      focused: false,
      anchor: { width: expect.any(Number), height: expect.any(Number) },
    });
    expect(requests[0].anchor.x).toBeGreaterThan(0);
    expect(requests[0].anchor.y).toBeGreaterThan(0);
    expect(requests[0].anchor.width).toBeGreaterThan(0);
    expect(requests[0].anchor.height).toBeGreaterThan(0);
    expect(requests[0].anchor).toEqual(
      await page.locator('#salesFrom').boundingBox(),
    );
    expect(
      requests[0].anchor.y + requests[0].anchor.height,
    ).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
    await page.keyboard.press('Escape');
    await expect(
      page.getByLabel('Start date', { exact: true }),
    ).not.toBeFocused();
    await page.getByLabel('Start date', { exact: true }).fill('2026-12-01');
    await expect(page.getByLabel('Start date', { exact: true })).toHaveValue(
      '2026-12-01',
    );
    await expect(page.locator('#salesDateLabel')).toContainText('2026');
  });
}

test('Settings navigation exposes backups while History contains only wealth and sales', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const nav = navigation(page);
  await nav.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.locator('#settings');
  await expect(settings).toBeVisible();
  await expect(
    settings.getByRole('heading', { name: 'Backup', exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole('button', { name: 'Choose file', exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole('button', { name: 'Clear all items', exact: true }),
  ).toBeVisible();
  await expect(page.locator('#history')).toBeHidden();
  await expect(
    nav.getByRole('button', { name: 'Settings', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(settings).toBeVisible();
  await nav.getByRole('button', { name: 'History', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Daily wealth', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Sales history', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Backup', exact: true }),
  ).toBeHidden();
  expect(errors).toEqual([]);
});

test('a backup imported from Settings updates the portfolio and sales history', async ({
  page,
}) => {
  await page.goto('/');
  const nav = navigation(page);
  await nav.getByRole('button', { name: 'Settings', exact: true }).click();
  const backup = {
    holdings: [{ id: 995, name: 'Coins', category: 3, quantity: 321, unit: 1 }],
    sales: [{ ...sale, name: 'Restored hat' }],
  };
  await page.locator('#import').setInputFiles({
    name: 'portfolio.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator('#status')).toContainText('Portfolio imported');
  await expect(page.locator('#settings')).toBeVisible();
  await nav.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.locator('#salesRows')).toContainText('Restored hat');
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
    ),
  ).toBe(321);
});

test('the retired Alerts selection opens Settings', async ({ page }) => {
  await page.addInitScript(() =>
    sessionStorage.setItem('rs3-current-page', 'alerts'),
  );
  await page.goto('/');
  await expect(page.locator('#settings')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Alerts', exact: true }),
  ).toHaveCount(0);
});

test('autosave writes the linked backup and saves later changes', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'File-handle permission checks are available in Chromium.',
  );
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  const invalidPermission = await page.evaluate(async () => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('permission-check.json', { create: true });
    try {
      await handle.queryPermission({ mode: 'readonly' });
      return null;
    } catch (error) {
      return error.message;
    }
  });
  expect(invalidPermission).toContain('readonly');
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  const readBackup = () =>
    page.evaluate(async () => {
      const handle = await (
        await navigator.storage.getDirectory()
      ).getFileHandle('rs3-preview-backup.json');
      return JSON.parse(await (await handle.getFile()).text());
    });
  expect((await readBackup()).portfolios.rs3.sales).toHaveLength(1);
  await navigation(page)
    .getByRole('button', { name: 'History', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Actions for Test hat', exact: true })
    .click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /Delete sale of Test hat/ }).click();
  await expect
    .poll(async () => (await readBackup()).portfolios.rs3.sales.length)
    .toBe(0);
  await page.reload();
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Autosave on');
});

test('file autosave automatically adopts a valid external change on return and reload', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'File handles require Chromium.');
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  const change = (quantity) =>
    page.evaluate(async (quantity) => {
      const handle = await (
        await navigator.storage.getDirectory()
      ).getFileHandle('rs3-preview-backup.json');
      const backup = JSON.parse(await (await handle.getFile()).text());
      backup.portfolios.rs3.holdings = [
        {
          id: 995,
          name: 'Coins',
          category: 3,
          quantity,
          unit: 1,
          automatic: false,
        },
      ];
      const writer = await handle.createWritable();
      await writer.write(JSON.stringify(backup));
      await writer.close();
    }, quantity);
  const quantity = () =>
    page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-holdings'))[0]?.quantity,
    );
  await change(70);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(quantity).toBe(70);
  await expect(page.locator('#autoBackupStatus')).not.toContainText(
    /paused|could not/i,
  );
  await change(80);
  await page.reload();
  await expect.poll(quantity).toBe(80);
});

test('file autosave recognizes a clean legacy zero-Coins comparison after upgrade', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'File handles require Chromium.');
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  const text = await page.evaluate(async () => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    return (await handle.getFile()).text();
  });
  const legacyHash = createHash('sha256')
    .update(backupEditSignature(text, { includeDefaultCoins: true }))
    .digest('hex');
  await page.evaluate(async (editHash) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('rs3-preview-backup-settings', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('settings', 'readwrite'),
        store = transaction.objectStore('settings');
      const request = store.get('backup');
      request.onsuccess = () =>
        store.put({ ...request.result, editHash }, 'backup');
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, legacyHash);
  await page.reload();
  await expect(page.locator('#autoBackupStatus')).toContainText('Autosave on');
  await page.evaluate(async () => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    const backup = JSON.parse(await (await handle.getFile()).text());
    backup.portfolios.rs3.holdings[0].quantity = 70;
    const writer = await handle.createWritable();
    await writer.write(JSON.stringify(backup));
    await writer.close();
    window.dispatchEvent(new Event('focus'));
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
      ),
    )
    .toBe(70);
  await expect(page.locator('#autoBackupStatus')).not.toContainText(
    /paused|could not/i,
  );
});

test('desktop startup does not upload a snapshot-only change before a delayed OneDrive download arrives', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'File handles require Chromium.');
  await page.addInitScript(() => {
    if (!window.testStorage.getItem('test-file-sync-seeded')) {
      window.testStorage.setItem(
        'rs3-holdings',
        JSON.stringify([
          {
            id: 995,
            name: 'Coins',
            category: 3,
            quantity: 10,
            unit: 1,
            automatic: false,
          },
        ]),
      );
      window.testStorage.setItem('test-file-sync-seeded', 'yes');
    }
    window.backupWriteCount = 0;
    const write = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (
        this.name === 'rs3-preview-backup.json' &&
        !window.deliveringOneDriveFile
      )
        window.backupWriteCount++;
      return write.apply(this, args);
    };
  });
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  const previous = await page.evaluate(async () => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    return (await handle.getFile()).text();
  });
  const tomorrow = Date.now() + 86400000;
  await page.addInitScript((timestamp) => {
    const OriginalDate = Date;
    window.Date = class extends OriginalDate {
      constructor(...args) {
        super(...(args.length ? args : [timestamp]));
      }
      static now() {
        return timestamp;
      }
    };
  }, tomorrow);
  await page.reload();
  await expect(page.locator('#autoBackupStatus')).toContainText('Autosave on');
  expect(await page.evaluate(() => window.backupWriteCount)).toBe(0);
  const mobile = JSON.parse(previous);
  mobile.portfolios.rs3.holdings[0].quantity = 70;
  await page.evaluate(async (text) => {
    window.deliveringOneDriveFile = true;
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    const writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
    window.deliveringOneDriveFile = false;
  }, JSON.stringify(mobile));
  // No second focus event: the desktop sync client finishes after app startup.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
        ),
      { timeout: 12000 },
    )
    .toBe(70);
  expect(await page.evaluate(() => window.backupWriteCount)).toBe(0);
});

test('Clear all items stays disabled until linked autosave is turned off', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'File-handle permission checks are available in Chromium.',
  );
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  const clear = page.getByRole('button', {
    name: 'Clear all items',
    exact: true,
  });
  await expect(clear).toBeEnabled();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  await expect(clear).toBeDisabled();
  await expect(page.locator('#clearPortfolioHelp')).toContainText(
    'Turn off autosave',
  );
  const readBackup = () =>
    page.evaluate(async () => {
      const handle = await (
        await navigator.storage.getDirectory()
      ).getFileHandle('rs3-preview-backup.json');
      return (await handle.getFile()).text();
    });
  const backup = await readBackup();
  page.on('dialog', (dialog) => dialog.accept());
  await clear.evaluate((button) => button.onclick());
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('rs3-sales')),
    ),
  ).toHaveLength(1);
  expect(await readBackup()).toBe(backup);
  await page.reload();
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Autosave on');
  await expect(clear).toBeDisabled();
  await page
    .getByRole('button', { name: 'Turn off autosave', exact: true })
    .click();
  await expect(clear).toBeEnabled();
  await expect(page.locator('#clearPortfolioHelp')).toBeHidden();
  await clear.click();
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('rs3-sales')),
    ),
  ).toEqual([]);
  expect(await readBackup()).toBe(backup);
});

test('autosave leaves a backup changed outside the app untouched', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'File-handle permission checks are available in Chromium.',
  );
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Enable test autosave', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText('Backup saved');
  const externalChange = '{"editedElsewhere":true}';
  await page.evaluate(async (text) => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    const writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
  }, externalChange);
  await openHoldings(page);
  await editItem(page, 'Coins');
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('1');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.locator('#autoBackupStatus')).toContainText(
    'autosave paused',
  );
  await navigation(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Clear all items', exact: true }),
  ).toBeDisabled();
  const actual = await page.evaluate(async () => {
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('rs3-preview-backup.json');
    return (await handle.getFile()).text();
  });
  expect(actual).toBe(externalChange);
});

for (const width of [320, 390, 480]) {
  test(`mobile date filters have separate rows and remain usable at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await navigation(page)
      .getByRole('button', { name: 'History', exact: true })
      .click();
    const from = page.getByLabel('Start date', { exact: true }),
      to = page.getByLabel('End date', { exact: true });
    const range = page.getByRole('combobox', { name: 'Sales date range' });
    const summary = page.locator('#salesDateLabel');
    await expect(range).toHaveValue('all');
    await expect(from).toBeHidden();
    await range.selectOption('custom');
    const fields = page.locator('.sales-date-control');
    await expect(fields).toHaveCount(2);
    for (const field of await fields.all()) {
      if (testInfo.project.name === 'desktop') {
        await expect(field.locator('input')).toHaveCSS('opacity', '1');
      } else {
        await expect(field.locator('.sales-date-text')).toBeVisible();
        await expect(field.locator('.sales-date-text')).toHaveText(
          'mm/dd/yyyy',
        );
        await expect(field.locator('svg')).toBeVisible();
      }
      const fieldBox = await field.boundingBox(),
        panelBox = await page
          .locator('article[aria-labelledby="salesHeading"]')
          .boundingBox();
      expect(fieldBox.x).toBeGreaterThanOrEqual(panelBox.x);
      expect(fieldBox.x + fieldBox.width).toBeLessThanOrEqual(
        panelBox.x + panelBox.width,
      );
      const content = await field.evaluate((control) => ({
        width: control.clientWidth,
        content: control.scrollWidth,
      }));
      expect(content.content).toBeLessThanOrEqual(content.width);
    }
    await from.click();
    await expect(from).toBeFocused();
    await from.press('Escape');
    await from.fill('2026-12-05');
    await to.fill('2026-12-05');
    await expect(fields.first().locator('.sales-date-text')).toHaveText(
      '12/05/2026',
    );
    for (const field of [from, to]) {
      const sizes = await field.evaluate((input) => ({
        content: input.scrollWidth,
        available: input.clientWidth,
      }));
      expect(sizes.content).toBeLessThanOrEqual(sizes.available);
    }
    const first = await from.boundingBox(),
      second = await to.boundingBox();
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height + 8);
    await expect(page.locator('#salesRows .sales-row')).toHaveCount(1);
    await expect(summary).toContainText('2026');
    await expect(range).toHaveValue('custom');
    await page
      .getByRole('button', { name: 'Clear dates', exact: true })
      .click();
    await expect(from).toHaveValue('');
    await expect(to).toHaveValue('');
    await expect(summary).toContainText('All time');
    await expect(fields.first().locator('.sales-date-text')).toHaveText(
      'mm/dd/yyyy',
    );
  });
}

test('date fields wrap within a narrow sales panel even when the viewport is wider', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 641, height: 844 });
  await page.goto('/');
  await navigation(page)
    .getByRole('button', { name: 'History', exact: true })
    .click();
  const panel = page.locator('article[aria-labelledby="salesHeading"]');
  await panel.evaluate((element) => (element.style.maxWidth = '320px'));
  await page
    .getByRole('combobox', { name: 'Sales date range' })
    .selectOption('custom');
  const fields = page.locator('.sales-date-control');
  const first = await fields.nth(0).boundingBox(),
    second = await fields.nth(1).boundingBox();
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height + 8);
  for (const field of await fields.all()) {
    const control =
      testInfo.project.name === 'desktop'
        ? field.locator('input')
        : field.locator('svg');
    const bounds = await field.boundingBox(),
      content = await control.boundingBox();
    expect(content.x).toBeGreaterThanOrEqual(bounds.x);
    expect(content.x + content.width).toBeLessThanOrEqual(
      bounds.x + bounds.width,
    );
  }
});
