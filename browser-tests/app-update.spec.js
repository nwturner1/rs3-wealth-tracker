import { test, expect } from './fixtures.js';

test('the app prepares a detected update before Update app is tapped', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = { updates: 0, waiting: false };
    const worker = {
      state: 'installing',
      listeners: new Set(),
      addEventListener(_, listener) {
        this.listeners.add(listener);
        state.waiting = true;
      },
      removeEventListener(_, listener) {
        this.listeners.delete(listener);
      },
    };
    const registration = {
      installing: worker,
      async update() {
        state.updates++;
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: async () => registration,
        getRegistration: async () => registration,
      },
    });
    window.__appUpdate = state;

    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.url,
        location.href,
      );
      if (
        url.pathname === new URL('./', location.href).pathname &&
        init?.cache === 'no-cache'
      ) {
        const latest = new URL(
          document.querySelector('script[type="module"][src]').src,
        );
        latest.searchParams.set('v', 'update-ready');
        return new Response(
          `<script type="module" src="${latest.href}"></script>`,
          { status: 200 },
        );
      }
      return fetch(input, init);
    };
  });
  await page.goto('/');

  const update = page.getByRole('button', { name: 'Update app', exact: true });
  await expect(update).toBeVisible();
  await page.waitForFunction(
    () => window.__appUpdate.updates === 1 && window.__appUpdate.waiting,
  );
  await update.click();
  await expect(update).toBeDisabled();
  await expect
    .poll(() => page.evaluate(() => window.__appUpdate.updates))
    .toBe(1);
});
