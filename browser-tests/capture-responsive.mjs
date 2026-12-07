import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startServer } from '../scripts/server.mjs';

const sample = JSON.parse(
  await readFile(
    new URL('../public/example-portfolio.json', import.meta.url),
    'utf8',
  ),
).portfolios.rs3;
sample.sales = [
  {
    saleId: 'sample-sale',
    date: '2026-12-05T15:00:00Z',
    id: 565,
    name: 'Blood rune',
    category: 4,
    quantity: 500,
    price: 1100,
    cost: 950,
  },
];
sample.history = Array.from({ length: 10 }, (_, index) => ({
  date: `2026-11-${20 + index}`,
  value: 15000000 + index * 100000 + Math.sin(index) * 500000,
})).map((entry) => ({ ...entry, value: Math.round(entry.value) }));
const browser = await chromium.launch({
  channel:
    process.env.PLAYWRIGHT_CHANNEL ??
    (process.platform === 'win32' ? 'msedge' : undefined),
});
const server = await startServer();
const output = new URL('../test-results/layouts/', import.meta.url);
await mkdir(output, { recursive: true });
try {
  for (const [name, viewport] of [
    ['mobile', { width: 390, height: 844 }],
    ['tablet', { width: 768, height: 1024 }],
    ['desktop', { width: 1280, height: 800 }],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport,
        colorScheme,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        locale: 'en-US',
      });
      await context.addInitScript((sample) => {
        for (const [key, value] of Object.entries(sample))
          localStorage.setItem('rs3-' + key, JSON.stringify(value));
      }, sample);
      const page = await context.newPage();
      await page.route('https://**/*', (route) => route.abort());
      await page.route(
        'https://prices.runescape.wiki/api/v2/rs/latest',
        (route) => {
          const time = Math.floor(Date.now() / 1000);
          return route.fulfill({
            json: {
              data: Object.fromEntries(
                [
                  [565, 1030],
                  [1513, 400],
                  [11698, 4300000],
                  [536, 2900],
                ].map(([id, high]) => [
                  id,
                  { high, highTime: time, low: high - 50, lowTime: time - 60 },
                ]),
              ),
            },
          });
        },
      );
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(
        () => document.documentElement.dataset.refreshing === 'false',
      );
      const capture = (view) =>
        page.screenshot({
          path: fileURLToPath(
            new URL(`${name}-${colorScheme}-${view}.png`, output),
          ),
          fullPage: true,
        });
      await capture('dashboard');
      for (const view of ['Trading', 'History']) {
        await page
          .getByRole('navigation')
          .getByRole('button', { name: view, exact: true })
          .click();
        await capture(view.toLowerCase());
        if (view === 'Trading') {
          for (const [label, file] of [
            ['Active Flips', 'flips'],
            ['Long-term Holdings', 'longterm'],
          ]) {
            await page
              .getByRole('button', { name: label, exact: true })
              .click();
            await capture(file);
            if (file === 'longterm') {
              const palette = await page
                .locator('#holdingFilter option')
                .first()
                .evaluate((option) => {
                  const style = getComputedStyle(option);
                  return {
                    text: style.color,
                    background: style.backgroundColor,
                  };
                });
              console.log(
                `${name}/${colorScheme} dropdown: ${JSON.stringify(palette)}`,
              );
              await page
                .locator('#holdingsList .overflow-trigger')
                .first()
                .click();
              await capture('holding-menu');
              await page.keyboard.press('Escape');
            }
          }
        }
      }
      await page
        .getByRole('navigation')
        .getByRole('button', { name: 'Trading', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Long-term Holdings', exact: true })
        .click();
      const firstRow = page.locator('#holdingsList .holding').first();
      await firstRow.locator('.overflow-trigger').click();
      await firstRow.locator('.overflow-options button').first().click();
      await capture('dialog');
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
console.log(
  'Captured mobile, tablet, desktop screens and dialogs in light/dark themes under test-results/layouts/.',
);
