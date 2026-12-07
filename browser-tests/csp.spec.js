import { test, expect } from './fixtures.js';

test('a permitted local script cannot use eval or Function', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.route('**/csp-probe.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
      try { eval('window.evalRan = true'); } catch (error) { window.evalBlocked = error.name; }
      try { new Function('window.functionRan = true')(); } catch (error) { window.functionBlocked = error.name; }
    `,
    }),
  );
  await page.goto('/');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.src = './csp-probe.js';
    document.body.append(script);
  });
  await expect
    .poll(() => page.evaluate(() => window.evalBlocked))
    .toBe('EvalError');
  await expect
    .poll(() => page.evaluate(() => window.functionBlocked))
    .toBe('EvalError');
  expect(
    await page.evaluate(() => !!window.evalRan || !!window.functionRan),
  ).toBe(false);
});

for (const path of ['/', '/redirect.html'])
  test(`${path} blocks inline and external scripts through CSP`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.cspViolations.push(event.effectiveDirective);
      });
    });
    await page.route('https://**/*', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: 'window.externalScriptRan = true;',
      }),
    );
    await page.goto(path);
    await page.evaluate(() => {
      const inline = document.createElement('script');
      inline.textContent = 'window.inlineScriptRan = true;';
      document.body.append(inline);
      const external = document.createElement('script');
      external.src = 'https://untrusted.example/script.js';
      document.body.append(external);
    });
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.cspViolations.filter((directive) =>
              directive.startsWith('script-src'),
            ).length,
        ),
      )
      .toBe(2);
    expect(
      await page.evaluate(
        () => !!window.inlineScriptRan || !!window.externalScriptRan,
      ),
    ).toBe(false);
  });

test('CSP permits HTTPS Graph downloads, Wiki requests, dynamic styles and local scripts', async ({
  page,
}) => {
  await page.route('https://**/*', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'ok',
    }),
  );
  await page.goto('/');
  await expect(page.locator('#exampleNotice')).toBeVisible();
  const result = await page.evaluate(async () => {
    const urls = [
      'https://prices.runescape.wiki/api/v2/rs/latest',
      'https://graph.microsoft.com/v1.0/me/drive',
      'https://login.microsoftonline.com/consumers/v2.0/.well-known/openid-configuration',
      'https://variable-storage.example/graph-provided-download',
    ];
    const downloads = await Promise.all(
      urls.map(async (url) => (await fetch(url)).text()),
    );
    const el = document.createElement('span');
    el.style.color = 'rgb(1, 2, 3)';
    document.body.append(el);
    return { downloads, color: getComputedStyle(el).color };
  });
  expect(result.downloads).toEqual(['ok', 'ok', 'ok', 'ok']);
  expect(result.color).toBe('rgb(1, 2, 3)');
  await expect(
    page.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveAttribute('content', /script-src 'self'/);
});
