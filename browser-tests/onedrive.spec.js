import { test, expect, openHoldings, editItem } from './fixtures.js';
import { openOneDrive } from './onedrive-fixture.js';

const nav = (page) => page.getByRole('navigation', { name: 'Views' });
const state = (page) =>
  page.evaluate(() =>
    JSON.parse(window.testStorage.getItem('rs3-cloud-backup-onedrive')),
  );
const coins = (page) =>
  page.evaluate(
    () => JSON.parse(window.testStorage.getItem('rs3-holdings'))?.[0]?.quantity,
  );

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the Graph fixture exposes its configured retry delay to browser clients', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  cloud.failWrites = 1;
  cloud.retrySeconds = 5;
  const response = await page.evaluate(async () => {
    const reply = await fetch(
      'https://graph.microsoft.com/v1.0/me/drive/items/backup/content',
      {
        method: 'PUT',
        headers: { Authorization: 'Bearer test-token' },
        body: '{}',
      },
    );
    return {
      status: reply.status,
      retryAfter: reply.headers.get('Retry-After'),
    };
  });
  expect(response).toEqual({ status: 503, retryAfter: '5' });
});

async function connect(page) {
  await nav(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Connect OneDrive', exact: true })
    .click();
  await expect(page.locator('#oneDriveDisconnect')).toBeVisible();
}
async function editCoins(page, quantity) {
  await openHoldings(page);
  await editItem(page, 'Coins');
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill(String(quantity));
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
}

test('connecting goes to Microsoft without flashing a reconnect notification', async ({
  page,
  previewURL,
}) => {
  await watchConnectionUi(page);
  const cloud = await openOneDrive(page, previewURL);
  await page.evaluate(() =>
    window.testStorage.setItem('test-redirect-hold', 'yes'),
  );
  await connect(page);
  await expect(page.locator('#oneDriveNotice')).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Reconnect OneDrive', exact: true }),
  ).toBeHidden();
  await page.evaluate(() =>
    window.testStorage.removeItem('test-redirect-hold'),
  );
  await expect.poll(() => cloud.writes).toBe(1);
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('test-auth-ui-events') || '[]'),
    ),
  ).toEqual([]);
});

test('reconnecting hides the existing notification while the Microsoft redirect is prepared', async ({
  page,
  previewURL,
}) => {
  await openOneDrive(page, previewURL, { connected: true, failAuth: true });
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  await page.evaluate(() =>
    window.testStorage.setItem('test-redirect-hold', 'yes'),
  );
  await page.locator('#oneDriveNoticeReconnect').click();
  await expect(page.locator('#oneDriveNotice')).toBeHidden();
  await page.evaluate(() => {
    window.testStorage.removeItem('test-auth-fail');
    window.testStorage.removeItem('test-redirect-hold');
  });
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'Connected to OneDrive',
  );
});

test('switching back restores newer cloud data on reload and foreground without uploading the old portfolio', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  const update = (quantity) => {
    const backup = JSON.parse(cloud.remote);
    backup.portfolios.rs3.holdings[0].quantity = quantity;
    cloud.remote = JSON.stringify(backup);
    cloud.revision++;
  };
  update(70);
  await page.reload();
  await expect.poll(() => coins(page)).toBe(70);
  expect(cloud.writes).toBe(1);
  update(80);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => coins(page)).toBe(80);
  expect(cloud.writes).toBe(1);
});

test('a first empty device restores cloud data even if its example finishes loading later', async ({
  page,
  previewURL,
}) => {
  let release;
  const exampleGate = new Promise((resolve) => {
    release = resolve;
  });
  const remote = JSON.stringify({
    portfolios: {
      rs3: {
        holdings: [
          { id: 995, name: 'Coins', quantity: 70, unit: 1, category: 3 },
        ],
      },
    },
  });
  const cloud = await openOneDrive(page, previewURL, {
    remote,
    connected: true,
    exampleOnly: true,
    exampleGate,
  });
  await expect.poll(() => coins(page)).toBe(70);
  release();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#exampleNotice')).toBeHidden();
  expect(await coins(page)).toBe(70);
  expect(cloud.writes).toBe(0);
});

test('a cloud change waits for a draft to close before restoring automatically', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  await openHoldings(page);
  await editItem(page, 'Coins');
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('99');
  const remote = JSON.parse(cloud.remote);
  remote.portfolios.rs3.holdings[0].quantity = 70;
  cloud.remote = JSON.stringify(remote);
  cloud.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#oneDriveStatus')).toContainText('Finish editing');
  expect(await coins(page)).toBe(10);
  await expect(
    page.getByRole('dialog').getByLabel('Quantity', { exact: true }),
  ).toHaveValue('99');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect.poll(() => coins(page)).toBe(70);
});

test('opt-in cloud backup keeps the JSON format, debounces edits and protects Clear with both providers', async ({
  page,
  previewURL,
  browserName,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  expect(cloud.sdkLoads).toBe(0);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  expect(JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity).toBe(10);
  await expect(page.locator('#oneDriveLastBackup')).toContainText(
    'Last successful backup',
  );
  await editCoins(page, 20);
  expect((await state(page)).pending).toContain('20');
  await expect
    .poll(() => JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity)
    .toBe(20);
  await nav(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  const clear = page.getByRole('button', {
    name: 'Clear all items',
    exact: true,
  });
  await expect(clear).toBeDisabled();
  if (browserName === 'chromium') {
    await page
      .getByRole('button', { name: 'Enable autosave', exact: true })
      .click();
    await expect(page.locator('#autoBackupStatus')).toContainText(
      'Backup saved',
    );
  }
  await page
    .getByRole('button', { name: 'Disconnect OneDrive', exact: true })
    .click();
  if (browserName === 'chromium') {
    await expect(clear).toBeDisabled();
    await page
      .getByRole('button', { name: 'Turn off autosave', exact: true })
      .click();
  }
  await expect(clear).toBeEnabled();
  expect(JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity).toBe(20);
});

test('pending cloud changes survive offline reload and upload automatically on return online', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  await page.evaluate(() => {
    window.testStorage.setItem('test-offline', 'yes');
    window.dispatchEvent(new Event('offline'));
  });
  await editCoins(page, 35);
  expect((await state(page)).pending).toContain('35');
  await expect(page.locator('#oneDriveSync')).toHaveJSProperty('hidden', true);
  await page.reload();
  expect((await state(page)).pending).toContain('35');
  expect(cloud.writes).toBe(1);
  await page.evaluate(() => {
    window.testStorage.removeItem('test-offline');
    window.dispatchEvent(new Event('online'));
  });
  await expect
    .poll(() => JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity)
    .toBe(35);
  await expect.poll(async () => (await state(page)).pending).toBe(null);
});

test('existing remote backup is never overwritten and explicit restore uses current validation', async ({
  page,
  previewURL,
}) => {
  const remote = JSON.stringify({
    portfolios: {
      rs3: {
        holdings: [
          { id: 995, name: 'Coins', category: 3, quantity: 70, unit: 1 },
        ],
      },
      osrs: {
        holdings: [
          { id: 995, name: 'Coins', category: 3, quantity: 5, unit: 1 },
        ],
      },
    },
  });
  const cloud = await openOneDrive(page, previewURL, { remote });
  await connect(page);
  await expect(page.locator('#oneDriveStatus')).toContainText(
    /remote backup changed|remote backup|OneDrive backup differs/i,
  );
  expect(cloud.writes).toBe(0);
  expect(cloud.remote).toBe(remote);
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Restore OneDrive backup', exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
      ),
    )
    .toBe(70);
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('osrs-holdings'))[0].quantity,
    ),
  ).toBe(5);
});

async function watchConnectionUi(page) {
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'hidden',
    );
    Object.defineProperty(HTMLElement.prototype, 'hidden', {
      ...property,
      set(value) {
        if (
          !value &&
          ['oneDriveRestoring', 'oneDriveNotice', 'oneDriveReconnect'].includes(
            this.id,
          )
        ) {
          const events = JSON.parse(
            sessionStorage.getItem('test-auth-ui-events') || '[]',
          );
          events.push(this.id);
          sessionStorage.setItem('test-auth-ui-events', JSON.stringify(events));
        }
        property.set.call(this, value);
      },
    });
  });
}

test('saved OneDrive connection checks stay silent on startup, reload, portfolio switches and foreground', async ({
  page,
  previewURL,
}) => {
  await watchConnectionUi(page);
  await openOneDrive(page, previewURL, { connected: true, holdAuth: true });
  await expect(page.locator('#oneDriveRestoring')).toBeHidden();
  await expect(page.locator('main')).toHaveJSProperty('inert', false);
  await expect(page.locator('#oneDriveNotice')).toBeHidden();
  await page.evaluate(() => window.testStorage.removeItem('test-auth-hold'));
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'Connected to OneDrive',
  );
  await page.reload();
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'Connected to OneDrive',
  );
  await page.locator('#gameMode').click();
  await expect(page).toHaveURL(/game=osrs/);
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'Connected to OneDrive',
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'Connected to OneDrive',
  );
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('test-auth-ui-events') || '[]'),
    ),
  ).toEqual([]);
});

test('a draft opened during startup credential checking prevents automatic sign-in navigation', async ({
  page,
  previewURL,
}) => {
  await openOneDrive(page, previewURL, {
    connected: true,
    failAuth: true,
    holdAuth: true,
  });
  await openHoldings(page);
  await editItem(page, 'Coins');
  const draft = page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true });
  await draft.fill('99');
  await page.evaluate(() => window.testStorage.removeItem('test-auth-hold'));
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  await expect(page.locator('#oneDriveRestoring')).toBeHidden();
  await expect(draft).toHaveValue('99');
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('test-auth-redirects') || '[]'),
    ),
  ).toEqual([]);
});

test('startup SSO attempts one prompt:none redirect, preserves the view and then shows reconnect', async ({
  page,
  previewURL,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem('rs3-current-page', 'longterm'),
  );
  await openOneDrive(page, previewURL, {
    connected: true,
    failAuth: true,
    holdAuth: true,
  });
  await expect(page.locator('#oneDriveRestoring')).toBeHidden();
  await page.evaluate(() => {
    window.testStorage.setItem('test-redirect-hold', 'yes');
    window.testStorage.removeItem('test-auth-hold');
  });
  await expect(page.locator('#oneDriveRestoring')).toHaveText(
    'Restoring OneDrive connection...',
  );
  await expect(page.locator('#oneDriveRestoring')).toBeVisible();
  await expect(page.locator('main')).toHaveJSProperty('inert', true);
  await page.evaluate(() =>
    window.testStorage.removeItem('test-redirect-hold'),
  );
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.parse(window.testStorage.getItem('test-auth-redirects')).map(
        (request) => request.prompt,
      ),
    ),
  ).toEqual(['none']);
  await expect(page.locator('#longterm')).toBeVisible();
  await page.reload();
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(window.testStorage.getItem('test-auth-redirects')).length,
    ),
  ).toBe(1);
});

test('foreground auth failure never redirects or interrupts an edit; failed uploads remain queued', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  cloud.failWrites = 1;
  await editCoins(page, 42);
  await expect
    .poll(() => JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity, {
      timeout: 10000,
    })
    .toBe(42);
  await editItem(page, 'Coins');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('99');
  await page.evaluate(() => {
    window.testStorage.setItem('test-auth-fail', 'yes');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  await expect(dialog.getByLabel('Quantity', { exact: true })).toHaveValue(
    '99',
  );
  expect(
    await page.evaluate(
      () =>
        JSON.parse(window.testStorage.getItem('test-auth-redirects')).length,
    ),
  ).toBe(1);
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
    ),
  ).toBe(42);
});

test('an edit opened during cloud restore is not replaced by the downloaded backup', async ({
  page,
  previewURL,
}) => {
  const remote = JSON.stringify({
    holdings: [{ id: 995, name: 'Coins', category: 3, quantity: 70, unit: 1 }],
  });
  const cloud = await openOneDrive(page, previewURL, { remote });
  await connect(page);
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'remote backup changed',
  );
  let release;
  cloud.readGate = new Promise((resolve) => {
    release = resolve;
  });
  const downloads = cloud.downloads;
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Restore OneDrive backup', exact: true })
    .click();
  await expect.poll(() => cloud.downloads).toBe(downloads + 1);
  await openHoldings(page);
  await editItem(page, 'Coins');
  await page
    .getByRole('dialog')
    .getByLabel('Quantity', { exact: true })
    .fill('99');
  release();
  await expect(page.locator('#oneDriveStatus')).toContainText(
    /pending|remote backup changed/,
  );
  await expect(
    page.getByRole('dialog').getByLabel('Quantity', { exact: true }),
  ).toHaveValue('99');
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-holdings'))[0].quantity,
    ),
  ).toBe(10);
  expect(cloud.remote).toBe(remote);
});

test('a different Microsoft account cannot receive the pending backup and can reconnect the bound account', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL, {
    connected: true,
    coreAccount: 'personal.original',
  });
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  expect(cloud.writes).toBe(0);
  await editCoins(page, 55);
  await page.evaluate(() =>
    window.testStorage.setItem('test-msal-id', 'personal.original'),
  );
  await page
    .locator('#oneDriveNotice')
    .getByRole('button', { name: 'Reconnect OneDrive', exact: true })
    .click();
  await expect.poll(() => cloud.writes).toBe(1);
  expect((await state(page)).accountId).toBe('personal.original');
  expect(JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity).toBe(55);
});

test('foreground checks respect the upload retry deadline', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await connect(page);
  await expect.poll(() => cloud.writes).toBe(1);
  cloud.failWrites = 1;
  cloud.retrySeconds = 5;
  await expect(
    page.getByRole('button', { name: 'Retry OneDrive backup' }),
  ).toBeHidden();
  await page.evaluate(() => {
    window.retryHiddenWhileWaiting = [];
    const status = document.getElementById('oneDriveStatus');
    new MutationObserver(() => {
      if (status.textContent === 'Waiting to back up changes.') {
        window.retryHiddenWhileWaiting.push(
          document.getElementById('oneDriveSync').hidden,
        );
      }
    }).observe(status, { childList: true });
  });
  await editCoins(page, 25);
  const waitingStates = await page.evaluate(
    () => window.retryHiddenWhileWaiting,
  );
  expect(waitingStates.length).toBeGreaterThan(0);
  expect(waitingStates.every(Boolean)).toBe(true);
  await expect.poll(async () => !!(await state(page)).retryAt).toBe(true);
  await expect(page.locator('#oneDriveStatus')).toContainText(
    'backup upload failed (HTTP 503)',
  );
  await expect(page.locator('#oneDriveSync')).toHaveJSProperty('hidden', false);
  const attempts = cloud.graphRequests.filter(
    (request) => request.method === 'PUT',
  ).length;
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('focus'));
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(
    cloud.graphRequests.filter((request) => request.method === 'PUT').length,
  ).toBe(attempts);
  await expect
    .poll(() => JSON.parse(cloud.remote).portfolios.rs3.holdings[0].quantity, {
      timeout: 10000,
    })
    .toBe(25);
  await expect(
    page.getByRole('button', { name: 'Retry OneDrive backup' }),
  ).toBeHidden();
});

test('connecting offline retains pending data without suggesting a browser redirect', async ({
  page,
  previewURL,
}) => {
  const cloud = await openOneDrive(page, previewURL);
  await page.evaluate(() => {
    window.testStorage.setItem('test-offline', 'yes');
    window.dispatchEvent(new Event('offline'));
  });
  await connect(page);
  await expect(page.locator('#oneDriveStatus')).toContainText('Offline');
  await expect(page.locator('#oneDriveNotice')).toBeHidden();
  expect(cloud.sdkLoads).toBe(0);
  expect((await state(page)).pending).toContain('10');
});

test('an edit begun while preparing sign-in cancels the late redirect', async ({
  page,
  previewURL,
}) => {
  await openOneDrive(page, previewURL);
  await nav(page)
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page.evaluate(() =>
    window.testStorage.setItem('test-redirect-hold', 'yes'),
  );
  await page
    .getByRole('button', { name: 'Connect OneDrive', exact: true })
    .click();
  await openHoldings(page);
  await editItem(page, 'Coins');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('77');
  await page.evaluate(() =>
    window.testStorage.removeItem('test-redirect-hold'),
  );
  await expect(page.locator('#oneDriveNotice')).toBeVisible();
  await expect(dialog.getByLabel('Quantity', { exact: true })).toHaveValue(
    '77',
  );
  expect(
    await page.evaluate(() =>
      window.testStorage.getItem('test-auth-redirects'),
    ),
  ).toBe(null);
});
