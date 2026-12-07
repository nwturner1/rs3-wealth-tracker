import { test, expect, openHoldings } from './fixtures.js';

test.use({ isMobile: true, hasTouch: true });

for (const colorScheme of ['light', 'dark']) {
  test(`mobile status-bar surface stays solid and preserves controls in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
      window.testStorage.setItem(
        'rs3-holdings',
        JSON.stringify(
          Array.from({ length: 20 }, (_, i) => ({
            id: 3000 + i,
            name: 'Test item ' + i,
            category: 0,
            quantity: 1,
            unit: 100,
            automatic: false,
          })),
        ),
      );
      window.testStorage.setItem('rs3-flips', '[]');
    });
    await page.route('https://**/*', (route) => route.abort());
    await page.goto('/');
    const surface = page.locator('.status-bar-surface');
    await expect(surface).toBeVisible();
    await expect(surface).toHaveAttribute('aria-hidden', 'true');
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => scrollTo(0, 0));
      const bounds = await surface.boundingBox();
      expect(bounds.x).toBe(0);
      expect(bounds.y).toBe(0);
      expect(bounds.width).toBe(viewport.width);
      expect(bounds.height).toBeGreaterThan(10);
      const header = await page.locator('main > header').boundingBox();
      expect(header.y).toBeGreaterThanOrEqual(bounds.height);
      expect(
        await surface.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            color: style.backgroundColor,
            body: getComputedStyle(document.body).backgroundColor,
            opacity: style.opacity,
            filter: style.backdropFilter,
            pointerEvents: style.pointerEvents,
          };
        }),
      ).toEqual({
        color:
          colorScheme === 'dark' ? 'rgb(16, 22, 23)' : 'rgb(243, 245, 245)',
        body: colorScheme === 'dark' ? 'rgb(16, 22, 23)' : 'rgb(243, 245, 245)',
        opacity: '1',
        filter: 'none',
        pointerEvents: 'none',
      });
      await openHoldings(page);
      await page.evaluate(() => scrollTo(0, 300));
      expect((await surface.boundingBox()).y).toBe(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page
        .getByRole('navigation', { name: 'Views' })
        .getByRole('button', { name: 'Dashboard', exact: true })
        .click();
      await expect(page.locator('#dashboard')).toBeVisible();
    }
  });
}
