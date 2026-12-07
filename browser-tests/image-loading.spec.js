import { test, expect } from './fixtures.js';

test('item images load in every tab before the tab is opened', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify(
        [1044, 1050].map((id) => ({
          id,
          name: 'Holding ' + id,
          category: 0,
          quantity: 1,
          unit: 100,
          automatic: false,
        })),
      ),
    );
    window.testStorage.setItem(
      'rs3-flips',
      JSON.stringify([{ id: 1057, name: 'Flip', quantity: 1 }]),
    );
    window.testStorage.setItem(
      'rs3-sales',
      JSON.stringify([
        {
          saleId: 'sale',
          date: '2026-12-01T12:00:00Z',
          id: 561,
          name: 'Sold item',
          category: 0,
          quantity: 1,
          price: 100,
          cost: 50,
        },
      ]),
    );
  });
  let imageRequests = 0;
  await page.route('https://**/*', (route) => {
    const url = route.request().url();
    if (url.includes('/latest')) {
      const time = Math.floor(Date.now() / 1000);
      return route.fulfill({
        json: {
          data: Object.fromEntries(
            [1044, 1050, 1057].map((id) => [
              id,
              { high: 2000, highTime: time, low: 1800, lowTime: time - 1 },
            ]),
          ),
        },
      });
    }
    if (url.includes('obj_sprite.gif')) {
      imageRequests++;
      return route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6YQAAAAASUVORK5CYII=',
          'base64',
        ),
      });
    }
    return route.abort();
  });
  await page.goto('/');
  await page.waitForFunction(
    () => document.documentElement.dataset.refreshing === 'false',
  );
  await expect(page.locator('#dashboard')).toBeVisible();
  for (const [selector, count] of [
    ['#holdingsList', 3],
    ['#flipEditor', 1],
    ['#recentTradeRows', 6],
    ['#salesRows', 1],
  ]) {
    const images = page.locator(selector + ' img');
    await expect(images).toHaveCount(count);
    await expect
      .poll(() =>
        images.evaluateAll((images) =>
          images.every((image) => image.complete && image.naturalWidth > 0),
        ),
      )
      .toBe(true);
  }
  const loadedRequests = imageRequests;
  const nav = page.getByRole('navigation', { name: 'Views' });
  await nav.getByRole('button', { name: 'Trading', exact: true }).click();
  for (const name of ['Active Flips', 'Long-term Holdings', 'Market Activity'])
    await page.getByRole('button', { name, exact: true }).click();
  await nav.getByRole('button', { name: 'History', exact: true }).click();
  expect(imageRequests).toBe(loadedRequests);
});
