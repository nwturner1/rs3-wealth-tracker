import { test, expect } from './fixtures.js';

test('the actual bundled MSAL SDK initializes in the supported browser engines', async ({
  page,
}) => {
  await page.addInitScript(() =>
    window.testStorage.setItem('rs3-holdings', '[]'),
  );
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { PublicClientApplication } =
      await import('./vendor/msal-browser.js');
    const client = new PublicClientApplication({
      auth: {
        clientId: '9cefd23f-3946-47aa-969f-da26aab56e1b',
        authority: 'https://login.microsoftonline.com/consumers',
        redirectUri:
          'https://nwturner1.github.io/rs3-wealth-tracker/redirect.html',
      },
      cache: { cacheLocation: 'localStorage' },
    });
    await client.initialize();
    const response = await client.handleRedirectPromise();
    return { accounts: client.getAllAccounts().length, response };
  });
  expect(result).toEqual({ accounts: 0, response: null });
});
