import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const stylesheet = await readFile(
  new URL('../public/style.css', import.meta.url),
  'utf8',
);

test.beforeEach(async ({ page }) => {
  await page.setContent(
    `<style>${stylesheet}</style><svg id="pie" viewBox="0 0 340 340"><path class="slice" d="M0 0h150v150h-150z"></path></svg>`,
  );
});

test('pie slice opacity transitions are limited to hover devices', async ({
  page,
  isMobile,
}) => {
  const slice = page.locator('#pie .slice');
  await expect(slice).toHaveCSS(
    'transition-duration',
    isMobile ? '0s' : '0.12s',
  );
});

test('pie slice opacity transitions stay immediate in compact layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const supportsHover = await page.evaluate(
    () => matchMedia('(hover: hover)').matches,
  );
  test.skip(!supportsHover, 'browser does not support hover input');
  await expect(page.locator('#pie .slice')).toHaveCSS(
    'transition-duration',
    '0s',
  );
});

test('pie slices suppress the touch tap highlight', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  const supportsTapHighlight = await page.evaluate(() =>
    CSS.supports('-webkit-tap-highlight-color', 'transparent'),
  );
  test.skip(
    !supportsTapHighlight,
    'browser does not support tap highlight color',
  );
  await expect(page.locator('#pie .slice')).toHaveCSS(
    '-webkit-tap-highlight-color',
    'rgba(0, 0, 0, 0)',
  );
});
