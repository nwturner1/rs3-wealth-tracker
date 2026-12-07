import { test, expect } from './fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const game of ['rs3', 'osrs']) {
      if (window.testStorage.getItem(game + '-holdings') === null)
        window.testStorage.setItem(game + '-holdings', '[]');
    }
  });
});

test('switching portfolios reuses recent prices and refreshes an expired cache', async ({
  page,
  isMobile,
}) => {
  const requests = [];
  await page.route('https://**/*', (route) => {
    if (route.request().url().endsWith('/latest')) {
      requests.push(route.request().url());
      return route.fulfill({ json: { data: {} } });
    }
    return route.abort();
  });
  await page.goto('/?game=rs3');
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.locator('html')).toHaveAttribute(
    'data-refreshing',
    'false',
  );
  await page.locator('#gameMode').click();
  await expect(page.locator('#gameModeLabel')).toHaveText('Old School');
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.locator('html')).toHaveAttribute(
    'data-refreshing',
    'false',
  );
  await page.locator('#gameMode').click();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#gameModeLabel')).toHaveText('RS3');
  expect(requests).toHaveLength(2);
  if (isMobile) {
    await page.evaluate(() => {
      for (const [type, y] of [
        ['touchstart', 100],
        ['touchmove', 200],
        ['touchend', 200],
      ]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', {
          value: type === 'touchend' ? [] : [{ clientX: 100, clientY: y }],
        });
        document.body.dispatchEvent(event);
      }
    });
    await expect.poll(() => requests.length).toBe(3);
    await expect(page.locator('html')).toHaveAttribute(
      'data-refreshing',
      'false',
    );
  }
  const beforeExpired = requests.length;
  await page.evaluate(() => {
    const market = JSON.parse(localStorage.getItem('osrs-market'));
    market.at = Date.now() - 300000;
    localStorage.setItem('osrs-market', JSON.stringify(market));
  });
  await page.locator('#gameMode').click();
  await expect.poll(() => requests.length).toBe(beforeExpired + 1);
  expect(requests.at(-1)).toContain('/osrs/latest');
});

test('automatic refresh fetches prices again after five minutes', async ({
  page,
}) => {
  await page.clock.install();
  let requests = 0;
  await page.route('https://**/*', (route) => {
    if (route.request().url().endsWith('/latest')) {
      requests++;
      return route.fulfill({ json: { data: {} } });
    }
    return route.abort();
  });
  await page.goto('/?game=rs3');
  await expect.poll(() => requests).toBe(1);
  await expect(page.locator('html')).toHaveAttribute(
    'data-refreshing',
    'false',
  );
  await page.clock.fastForward(300001);
  await expect.poll(() => requests).toBe(2);
});
