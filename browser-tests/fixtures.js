import { test as base, expect } from '@playwright/test';
import { startServer } from '../scripts/server.mjs';
import { installPortfolioFixture } from './portfolio-fixture.js';

export const test = base.extend({
  portfolioFixture: [
    async ({ page }, use) => {
      const add = page.addInitScript.bind(page);
      // Each fixture init installs access before its own seed callback. Ordering
      // between multiple Playwright init scripts is deliberately unspecified.
      page.addInitScript = (script, arg) =>
        typeof script === 'function'
          ? add({
              content: `(${installPortfolioFixture})();(${script})(${JSON.stringify(arg)});`,
            })
          : add(script, arg);
      await add(installPortfolioFixture);
      await use();
    },
    { auto: true },
  ],
  previewURL: [
    async ({}, use) => {
      const server = await startServer();
      try {
        await use(`http://127.0.0.1:${server.address().port}`);
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ previewURL }, use) => use(previewURL),
});
export { expect };

export async function itemAction(page, name, action) {
  await page
    .getByRole('button', { name: 'Actions for ' + name, exact: true })
    .click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

export async function editItem(page, name) {
  await itemAction(page, name, 'Edit ' + name);
}

export async function openHoldings(page) {
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('button', { name: 'Trading', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Long-term Holdings', exact: true })
    .click();
}
