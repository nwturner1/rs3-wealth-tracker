import { test as base, expect } from '@playwright/test';
import { startServer } from './server.mjs';

export const test = base.extend({
  previewURL: [async ({}, use) => {
    const server = await startServer();
    try {
      await use(`http://127.0.0.1:${server.address().port}`);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }, { scope: 'worker' }],
  baseURL: async ({ previewURL }, use) => use(previewURL)
});
export { expect };
