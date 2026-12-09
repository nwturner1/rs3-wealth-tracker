import {
  test,
  expect,
  editItem,
  itemAction,
  openHoldings,
} from './fixtures.js';

const coins = {
  id: 995,
  name: 'Coins',
  category: 3,
  quantity: 0,
  unit: 1,
  automatic: false,
};
const hat = {
  id: 1044,
  name: 'Test hat',
  category: 4,
  quantity: 3,
  unit: 100,
  cost: 80,
  automatic: false,
};
const nav = (page) => page.getByRole('navigation', { name: 'Views' });
const stored = (page) =>
  page.evaluate(() => JSON.parse(window.testStorage.getItem('rs3-holdings')));
const runtimeErrors = new WeakMap();
async function edit(page) {
  await editItem(page, 'Test hat');
  return page.getByRole('dialog');
}
async function finishAdd(page) {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Add item', exact: true })
    .click();
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  runtimeErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    ({ hat }) => {
      if (!window.testStorage.getItem('rs3-holdings')) {
        window.testStorage.setItem('rs3-holdings', JSON.stringify([hat]));
        window.testStorage.setItem(
          'rs3-flips',
          JSON.stringify([
            {
              id: 1050,
              name: 'Santa hat',
              quantity: 2,
              buy: null,
              target: null,
            },
          ]),
        );
        window.testStorage.setItem(
          'rs3-history',
          JSON.stringify([
            { date: '2026-12-01', value: 250 },
            { date: '2026-12-02', value: 300 },
          ]),
        );
      }
    },
    { hat },
  );
  await page.route('https://**/*', (route) => {
    if (route.request().url().includes('/mapping'))
      return route.fulfill({ json: [{ id: 1057, name: 'Green hat' }] });
    if (route.request().url().includes('/latest'))
      return route.fulfill({ json: { data: {} } });
    return route.abort();
  });
  await page.goto('/');
  await openHoldings(page);
});

test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page)).toEqual([]);
});

test('read-only rows edit through a shared dialog, cancel safely, and persist on save', async ({
  page,
}) => {
  await expect(page.locator('#longterm input')).toHaveCount(0);
  const dialog = await edit(page);
  await expect(dialog).toHaveAccessibleName('Edit Test hat');
  await dialog.getByLabel('Quantity', { exact: true }).fill('7');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await stored(page))[0].quantity).toBe(3);
  await expect(
    page.getByRole('button', { name: 'Actions for Test hat', exact: true }),
  ).toBeFocused();
  await edit(page);
  await dialog.getByLabel('Quantity', { exact: true }).fill('7');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect((await stored(page))[0].quantity).toBe(7);
  await page.reload();
  await expect(page.locator('#holdingsList')).toContainText('7 ×');
});

test('invalid and overflowing edits remain open and do not mutate storage', async ({
  page,
}) => {
  const dialog = await edit(page);
  await dialog.getByLabel('Quantity', { exact: true }).fill('9007199254740991');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText(/large|whole/i);
  expect((await stored(page))[0].quantity).toBe(3);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('search and flip editing use the same responsive dialog', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search RuneScape items').fill('Green');
  await dialog
    .getByRole('button', { name: 'Add Green hat to Invested', exact: true })
    .click();
  await expect(dialog).toHaveAccessibleName('Add Green hat');
  expect((await stored(page)).some((item) => item.id === 1057)).toBe(false);
  await dialog.getByLabel('Quantity', { exact: true }).fill('5');
  await dialog.getByLabel('Automatic Wiki pricing').uncheck();
  await dialog.getByLabel('Unit price (GP)', { exact: true }).fill('150');
  await dialog.getByLabel('Cost per item (GP, optional)').fill('100');
  await finishAdd(page);
  await expect(dialog).not.toBeVisible();
  expect((await stored(page)).find((item) => item.id === 1057)).toMatchObject({
    quantity: 5,
    unit: 150,
    cost: 100,
    automatic: false,
  });
  await nav(page).getByRole('button', { name: 'Trading', exact: true }).click();
  await page.getByRole('button', { name: 'Active Flips', exact: true }).click();
  await editItem(page, 'Santa hat');
  await dialog.getByLabel('Quantity', { exact: true }).fill('4');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('rs3-flips'))[0].quantity,
    ),
  ).toBe(4);
});

test('cancelling the add-details dialog does not add an item', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search RuneScape items').fill('Green');
  await dialog
    .getByRole('button', { name: 'Add Green hat to Invested', exact: true })
    .click();
  await expect(dialog).toHaveAccessibleName('Add Green hat');
  await dialog.getByLabel('Quantity', { exact: true }).fill('10');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await stored(page)).toEqual([hat, coins]);
  await expect(
    page.getByRole('button', { name: 'Add item', exact: true }),
  ).toBeFocused();
});

test('choosing a scrolled search result shows the first detail field below the sticky heading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.route('https://prices.runescape.wiki/**/mapping', (route) =>
    route.fulfill({
      json: Array.from({ length: 20 }, (_, i) => ({
        id: 3000 + i,
        name: 'Test item ' + i,
      })),
    }),
  );
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search RuneScape items').fill('Test item');
  await dialog
    .getByRole('button', { name: 'Add Test item 9 to Invested', exact: true })
    .click();
  await expect(dialog).toHaveAccessibleName('Add Test item 9');
  const field = await dialog
    .getByLabel('Quantity', { exact: true })
    .boundingBox();
  const heading = await dialog.locator('.dialog-heading').boundingBox();
  expect(field.y).toBeGreaterThanOrEqual(heading.y + heading.height);
  await expect(dialog.getByLabel('Quantity', { exact: true })).toBeFocused();
});

test('partial sales credit Coins, expand in History, and undo correctly', async ({
  page,
}) => {
  await itemAction(page, 'Test hat', 'Record sale of Test hat');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity sold').fill('2');
  await dialog.getByLabel('Sale price per item (GP)').fill('120');
  await dialog
    .getByRole('button', { name: 'Record sale', exact: true })
    .click();
  expect((await stored(page)).find((item) => item.id === 995).quantity).toBe(
    236,
  );
  expect((await stored(page)).find((item) => item.id === 1044).quantity).toBe(
    1,
  );
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  const sale = page.locator('#salesRows .sale-details');
  await expect(sale).toHaveCount(1);
  await expect(sale.getByRole('button', { name: /Delete sale/ })).toBeHidden();
  await page.locator('#salesRows .sale-details-toggle').click();
  await expect(sale).toBeVisible();
  await expect(sale).toContainText('47.5%');
  await openHoldings(page);
  await page
    .getByRole('button', { name: 'Undo last sale or removal', exact: true })
    .click();
  expect((await stored(page))[0].quantity).toBe(3);
  expect((await stored(page)).find((item) => item.id === 995).quantity).toBe(0);
});

test('history footer adds no extra gap after the last sale row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await itemAction(page, 'Test hat', 'Record sale of Test hat');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity sold').fill('1');
  await dialog.getByLabel('Sale price per item (GP)').fill('120');
  await dialog
    .getByRole('button', { name: 'Record sale', exact: true })
    .click();
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  const rows = page.locator('#salesRows'),
    footer = page.locator('#priceFooter');
  await expect(rows.locator('.sales-row')).toHaveCount(1);
  const gap = await footer.evaluate(
    (element) =>
      element.getBoundingClientRect().top -
      document.querySelector('#salesRows').getBoundingClientRect().bottom,
  );
  expect(gap).toBeLessThanOrEqual(1);
});

test('dialogs contain keyboard focus, preserve drafts during a quote refresh, and restore focus', async ({
  page,
}) => {
  await page.clock.install();
  await page.evaluate(() => {
    const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    items[0].automatic = true;
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
    // This scenario needs a new startup quote, rather than a recent cached one.
    localStorage.removeItem('rs3-market');
  });
  let quote = 110;
  await page.route('https://prices.runescape.wiki/**/latest', (route) =>
    route.fulfill({
      json: {
        data: {
          1044: { high: quote, highTime: Math.floor(Date.now() / 1000) },
        },
      },
    }),
  );
  await page.reload();
  await expect.poll(async () => (await stored(page))[0].unit).toBe(110);
  const dialog = await edit(page);
  const quantity = dialog.getByLabel('Quantity', { exact: true });
  await quantity.fill('9');
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => !!document.activeElement.closest('dialog')),
    ).toBe(true);
  }
  quote = 130;
  await page.clock.fastForward(300001);
  await expect.poll(async () => (await stored(page))[0].unit).toBe(130);
  await expect(page.locator('#holdingsList .holding-kind')).toHaveText([
    'Invested',
    'Owned',
  ]);
  await expect(
    page.locator('#holdingsList .position-summary').first(),
  ).toContainText('3 × 130 GP');
  await expect(quantity).toHaveValue('9');
  await expect(
    dialog.getByLabel('Unit price (GP)', { exact: true }),
  ).toHaveValue('110');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  expect((await stored(page))[0].quantity).toBe(3);
  await expect(
    page.getByRole('button', { name: 'Actions for Test hat', exact: true }),
  ).toBeFocused();
});

test('manual pricing, cleared costs, Coins, move, remove and undo retain their semantics', async ({
  page,
}) => {
  const dialog = await edit(page);
  await dialog.getByLabel('Automatic Wiki pricing').check();
  await expect(
    dialog.getByLabel('Unit price (GP)', { exact: true }),
  ).toHaveAttribute('readonly', '');
  await dialog.getByLabel('Automatic Wiki pricing').uncheck();
  await dialog.getByLabel('Unit price (GP)', { exact: true }).fill('200');
  await dialog.getByLabel('Cost per item (GP, optional)').fill('');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect((await stored(page))[0]).toMatchObject({
    cost: null,
    unit: 200,
    automatic: false,
  });
  await itemAction(page, 'Test hat', 'Move to Owned');
  await page
    .getByRole('combobox', { name: 'Filter holdings', exact: true })
    .selectOption('owned');
  await itemAction(page, 'Test hat', 'Remove Test hat');
  await expect(page.locator('#holdingsList .holding')).toHaveCount(1);
  expect(await stored(page)).toEqual([coins]);
  await page.getByRole('button', { name: 'Undo last sale or removal' }).click();
  expect((await stored(page))[0].quantity).toBe(3);
  await editItem(page, 'Coins');
  await expect(dialog.getByRole('button', { name: 'Record sale' })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByLabel('Unit price (GP)', { exact: true }),
  ).toHaveValue('1');
  await expect(
    dialog.getByLabel('Unit price (GP)', { exact: true }),
  ).toHaveAttribute('readonly', '');
});

test('rows reorder with the keyboard and retain the new order after reload', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await page.getByLabel('Search RuneScape items').fill('Green');
  await page.getByRole('button', { name: 'Add Green hat to Invested' }).click();
  await finishAdd(page);
  const first = page.locator('#holdingsList .holding').first();
  await first.focus();
  await page.keyboard.press('ArrowDown');
  expect((await stored(page)).map((item) => item.id)).toEqual([
    1044, 1057, 995,
  ]);
  await expect(page.locator('#holdingsList .holding').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  expect((await stored(page)).map((item) => item.id)).toEqual([
    1057, 1044, 995,
  ]);
  await page.reload();
  await expect(page.locator('#holdingsList .holding').first()).toContainText(
    'Green hat',
  );
});

test('game switching preserves separate portfolios and contextual editing', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.testStorage.setItem(
      'osrs-holdings',
      JSON.stringify([
        {
          id: 1515,
          name: 'Yew logs',
          category: 4,
          quantity: 20,
          unit: 250,
          automatic: false,
        },
      ]),
    );
  });
  await page.locator('#gameMode').click();
  await expect(page.locator('#gameModeLabel')).toHaveText('Old School');
  await editItem(page, 'Yew logs');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity', { exact: true }).fill('30');
  await dialog
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  expect(
    await page.evaluate(
      () => JSON.parse(window.testStorage.getItem('osrs-holdings'))[0].quantity,
    ),
  ).toBe(30);
  await page.locator('#gameMode').click();
  await expect(
    page.getByRole('button', { name: 'Actions for Test hat', exact: true }),
  ).toBeVisible();
  expect((await stored(page))[0].quantity).toBe(3);
});

test('long names, large values and a short viewport fit within the sheet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.evaluate(() => {
    const items = JSON.parse(window.testStorage.getItem('rs3-holdings'));
    items[0].name = 'A very long RuneScape holding name '.repeat(4);
    items[0].quantity = 1000000000;
    items[0].unit = 1000000;
    window.testStorage.setItem('rs3-holdings', JSON.stringify(items));
  });
  await page.reload();
  await page.getByRole('button', { name: /^Actions for A very long/ }).click();
  await page.getByRole('button', { name: /^Edit A very long/ }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', {
    name: 'Save changes',
    exact: true,
  });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('the sheet follows the visible viewport when an onscreen keyboard reduces it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const viewport = new EventTarget();
    viewport.height = 844;
    viewport.offsetTop = 0;
    Object.defineProperty(window, 'visualViewport', { value: viewport });
  });
  await page.reload();
  const dialog = await edit(page);
  await page.evaluate(() => {
    visualViewport.height = 420;
    visualViewport.dispatchEvent(new Event('resize'));
  });
  const bounds = await dialog.boundingBox();
  expect(Math.round(bounds.y + bounds.height)).toBe(420);
  expect(bounds.height).toBeLessThanOrEqual(404);
  await expect(
    dialog.getByRole('button', { name: 'Save changes', exact: true }),
  ).toBeInViewport();
});

for (const width of [320, 390, 768, 1280]) {
  test(`shared navigation and dialog fit ${width}px without horizontal overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: width <= 390 ? 'dark' : 'light' });
    await expect(nav(page)).toHaveCount(1);
    const dialog = await edit(page);
    const bounds = await dialog.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    if (width <= 640) expect(Math.round(bounds.y + bounds.height)).toBe(844);
    else expect(bounds.width).toBeLessThan(600);
    await page.keyboard.press('Escape');
    for (const name of ['Dashboard', 'Trading', 'History', 'Settings']) {
      await nav(page).getByRole('button', { name, exact: true }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  });
}

test('mobile navigation uses a floating glass pill without changing icon geometry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    const navigation = nav(page);
    const bounds = await navigation.boundingBox();
    const safeAreaBottom = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.position = 'fixed';
      probe.style.bottom = 'env(safe-area-inset-bottom)';
      document.body.append(probe);
      const inset = Number.parseFloat(getComputedStyle(probe).bottom);
      probe.remove();
      return inset;
    });
    const simulatedIphoneGap = await navigation.evaluate((element) => {
      element.style.setProperty('--app-nav-safe-area-bottom', '34px');
      const gap = innerHeight - element.getBoundingClientRect().bottom;
      element.style.removeProperty('--app-nav-safe-area-bottom');
      return gap;
    });
    const styles = await navigation.evaluate((element) => {
      const style = getComputedStyle(element);
      const selected = getComputedStyle(
        element.querySelector('button.selected'),
      );
      const icon = getComputedStyle(element.querySelector('svg'));
      const alpha = (color) => {
        const match = color.match(
          /\/\s*([\d.]+%?)\s*\)$|^rgba\([^)]*,\s*([\d.]+)\)$/,
        );
        const value = match ? match[1] || match[2] : '1';
        return Number.parseFloat(value) / (value.endsWith('%') ? 100 : 1);
      };
      const channels = (color) => {
        const colorMix = color.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/);
        if (colorMix) return colorMix.slice(1).map(Number);

        const hexMatch = color.match(/^#([a-f\d]{3}|[a-f\d]{6})$/i);
        if (!hexMatch) return null;
        const hex =
          hexMatch[1].length === 3
            ? [...hexMatch[1]].map((channel) => channel + channel).join('')
            : hexMatch[1];
        return [0, 2, 4].map(
          (index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255,
        );
      };
      const backgroundChannels = channels(style.backgroundColor);
      const panelChannels = channels(
        getComputedStyle(document.documentElement).getPropertyValue('--panel'),
      );
      return {
        position: style.position,
        borderRadius: style.borderRadius,
        backgroundColor: style.backgroundColor,
        backgroundAlpha: alpha(style.backgroundColor),
        backgroundHasGlassTint: backgroundChannels?.some(
          (channel, index) => Math.abs(channel - panelChannels[index]) > 0.02,
        ),
        selectedBackgroundAlpha: alpha(selected.backgroundColor),
        backdropFilter: style.backdropFilter,
        supportsBlur:
          CSS.supports('backdrop-filter', 'blur(1px)') ||
          CSS.supports('-webkit-backdrop-filter', 'blur(1px)'),
        selectedBorderRadius: selected.borderRadius,
        iconWidth: icon.width,
        iconHeight: icon.height,
      };
    });

    expect(styles.position).toBe('fixed');
    expect(bounds.x).toBeGreaterThanOrEqual(16);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(374);
    expect(844 - bounds.y - bounds.height).toBeCloseTo(
      Math.max(12, safeAreaBottom - 10),
      0,
    );
    expect(simulatedIphoneGap).toBeCloseTo(24, 0);
    expect(styles.borderRadius).toBe('999px');
    expect(styles.selectedBorderRadius).toBe('999px');
    expect(styles.iconWidth).toBe('20px');
    expect(styles.iconHeight).toBe('20px');
    if (styles.supportsBlur) {
      expect(styles.backgroundHasGlassTint).toBe(true);
      expect(styles.backdropFilter).toContain('blur(1px)');
      expect(
        styles.backgroundAlpha,
        styles.backgroundColor,
      ).toBeGreaterThanOrEqual(0.68);
      expect(styles.backgroundAlpha).toBeLessThanOrEqual(0.72);
      expect(styles.selectedBackgroundAlpha).toBeGreaterThanOrEqual(0.16);
      expect(styles.selectedBackgroundAlpha).toBeLessThanOrEqual(0.2);
    } else {
      expect(styles.backdropFilter).toBe('none');
      expect(styles.backgroundAlpha).toBe(1);
      expect(styles.selectedBackgroundAlpha).toBe(1);
    }
  }

  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.locator('#history')).toBeVisible();
  await expect(
    nav(page).getByRole('button', { name: 'History', exact: true }),
  ).toHaveAttribute('aria-current', 'page');

  await page.setViewportSize({ width: 768, height: 844 });
  const desktopStyles = await nav(page).evaluate((element) => {
    const style = getComputedStyle(element);
    const selected = getComputedStyle(element.querySelector('button.selected'));
    const icon = getComputedStyle(element.querySelector('svg'));
    return {
      position: style.position,
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      backdropFilter: style.backdropFilter,
      selectedBackgroundColor: selected.backgroundColor,
      selectedBorderRadius: selected.borderRadius,
      iconWidth: icon.width,
      iconHeight: icon.height,
    };
  });
  expect(desktopStyles.position).toBe('static');
  expect(desktopStyles.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(desktopStyles.borderRadius).toBe('0px');
  expect(desktopStyles.boxShadow).toBe('none');
  expect(desktopStyles.backdropFilter).toBe('none');
  expect(desktopStyles.selectedBackgroundColor).not.toContain(' / ');
  expect(desktopStyles.selectedBorderRadius).toBe('8px');
  expect(desktopStyles.iconWidth).toBe('18px');
  expect(desktopStyles.iconHeight).toBe('18px');
});
