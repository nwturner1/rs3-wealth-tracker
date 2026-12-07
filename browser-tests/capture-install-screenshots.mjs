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
const browser = await chromium.launch({
  channel:
    process.env.PLAYWRIGHT_CHANNEL ??
    (process.platform === 'win32' ? 'msedge' : undefined),
});
let server;
try {
  server = await startServer();
  await mkdir(new URL('../public/screenshots', import.meta.url), {
    recursive: true,
  });
  for (const [name, viewport] of [
    ['desktop', { width: 1280, height: 800 }],
    ['mobile', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
      viewport,
      colorScheme: 'light',
      reducedMotion: 'reduce',
      locale: 'en-US',
      serviceWorkers: 'block',
      isMobile: name === 'mobile',
      hasTouch: name === 'mobile',
    });
    await context.addInitScript((sample) => {
      for (const [field, value] of Object.entries(sample)) {
        const key =
          field === 'legacyInvestmentGP' ? 'legacy-investment-gp' : field;
        localStorage.setItem('rs3-' + key, JSON.stringify(value));
      }
    }, sample);
    const page = await context.newPage();
    await page.route('https://**/*', (route) => route.abort());
    await page.route(
      'https://prices.runescape.wiki/api/v2/rs/latest',
      (route) => {
        const time = Math.floor(Date.now() / 1000);
        const prices = [
          [565, 1030],
          [1513, 400],
          [11698, 4300000],
          [536, 2900],
          [11720, 8200000],
          [15259, 2100000],
        ];
        return route.fulfill({
          json: {
            data: Object.fromEntries(
              prices.map(([id, high]) => [id, { high, highTime: time }]),
            ),
          },
        });
      },
    );
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(
      () => document.documentElement.dataset.refreshing === 'false',
    );
    await page.screenshot({
      path: fileURLToPath(
        new URL(`../public/screenshots/${name}.png`, import.meta.url),
      ),
      animations: 'disabled',
    });
    await context.close();
  }
} finally {
  await browser.close();
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
