import { test, expect } from './fixtures.js';

test('the install manifest provides loadable square icons and desktop/mobile screenshots', async ({ page, request, baseURL }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.icons.map(image => image.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(manifest.screenshots?.some(image => image.form_factor === 'wide')).toBe(true);
  expect(manifest.screenshots?.some(image => image.form_factor === 'narrow' || !image.form_factor)).toBe(true);
  await page.goto('/manifest.webmanifest');
  for (const image of [...manifest.icons, ...manifest.screenshots]) {
    const dimensions = await page.evaluate(async src => {
      const image = new Image(); image.src = src;
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, new URL(image.src, `${baseURL}/manifest.webmanifest`).href);
    expect(dimensions).toBe(image.sizes);
    if (manifest.icons.includes(image)) {
      const [width, height] = dimensions.split('x');
      expect(width).toBe(height);
    }
  }
});
