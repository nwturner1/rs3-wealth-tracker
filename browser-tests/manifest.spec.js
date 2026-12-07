import { test, expect } from './fixtures.js';

test('the page declares a favicon that loads as the existing app icon', async ({
  page,
  request,
  baseURL,
}) => {
  const html = await (await request.get('/')).text();
  await page.goto('/manifest.webmanifest');
  const icon = await page.evaluate(
    async ({ html, baseURL }) => {
      const link = new DOMParser()
        .parseFromString(html, 'text/html')
        .querySelector('link[rel="icon"]');
      if (!link) return null;
      const image = new Image();
      image.src = new URL(link.getAttribute('href'), baseURL + '/').href;
      await image.decode();
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        url: image.src,
      };
    },
    { html, baseURL },
  );
  expect(icon).toMatchObject({ width: 192, height: 192 });
  expect((await request.get(icon.url)).ok()).toBe(true);
});

test('the install manifest provides loadable square icons and desktop/mobile screenshots', async ({
  page,
  request,
  baseURL,
}) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.icons.map((image) => image.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );
  expect(
    manifest.screenshots?.some((image) => image.form_factor === 'wide'),
  ).toBe(true);
  expect(
    manifest.screenshots?.some(
      (image) => image.form_factor === 'narrow' || !image.form_factor,
    ),
  ).toBe(true);
  await page.goto('/manifest.webmanifest');
  for (const image of [...manifest.icons, ...manifest.screenshots]) {
    const dimensions = await page.evaluate(
      async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
      },
      new URL(image.src, `${baseURL}/manifest.webmanifest`).href,
    );
    expect(dimensions).toBe(image.sizes);
    if (manifest.icons.includes(image)) {
      const [width, height] = dimensions.split('x');
      expect(width).toBe(height);
    }
  }
});
