import { test, expect } from './fixtures.js';

for (const active of ['rs3', 'osrs']) {
  test(`${active} startup preloads both portfolios without switching games`, async ({
    page,
  }) => {
    const images = [];
    await page.addInitScript(() => {
      for (const game of ['rs3', 'osrs']) {
        const id = game === 'rs3' ? 1044 : 4151;
        window.testStorage.setItem(
          game + '-holdings',
          JSON.stringify([
            {
              id,
              name: 'Tracked item',
              quantity: 1,
              unit: 100,
              category: 0,
              automatic: false,
            },
            {
              id,
              name: 'Invested item',
              quantity: 1,
              unit: 100,
              category: 4,
              automatic: false,
            },
          ]),
        );
        window.testStorage.setItem(
          game + '-flips',
          JSON.stringify([
            { id, name: 'Flip', quantity: 1, buy: null, target: null },
          ]),
        );
      }
    });
    await page.route('https://**/*', (route) => {
      if (route.request().url().startsWith('https://secure.runescape.com/'))
        images.push(route.request().url());
      return route.abort();
    });
    await page.goto('/?game=' + active);
    await expect
      .poll(() =>
        images.some((url) =>
          url.includes('m=itemdb_rs/obj_sprite.gif?id=1044'),
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        images.some((url) =>
          url.includes('m=itemdb_oldschool/obj_sprite.gif?id=4151'),
        ),
      )
      .toBe(true);
    await expect(
      page.locator('head link[rel="preload"][as="image"]'),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /portfolio. Switch to/ }),
    ).toBeEnabled();
    const inactive =
      active === 'rs3'
        ? 'm=itemdb_oldschool/obj_sprite.gif?id=4151'
        : 'm=itemdb_rs/obj_sprite.gif?id=1044';
    expect(images.filter((url) => url.includes(inactive))).toHaveLength(1);
  });
}

test('startup preloads example images for the missing portfolio without replacing saved items', async ({
  page,
}) => {
  const images = [];
  await page.addInitScript(() => {
    window.testStorage.setItem(
      'rs3-holdings',
      JSON.stringify([
        {
          id: 1044,
          name: 'Saved item',
          quantity: 1,
          unit: 100,
          category: 0,
          automatic: false,
        },
      ]),
    );
  });
  await page.route('https://**/*', (route) => {
    if (route.request().url().startsWith('https://secure.runescape.com/'))
      images.push(route.request().url());
    return route.abort();
  });
  await page.goto('/?game=rs3');
  await expect
    .poll(() =>
      images.some((url) =>
        url.includes('m=itemdb_oldschool/obj_sprite.gif?id=4587'),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      images.some((url) =>
        url.includes('m=itemdb_oldschool/obj_sprite.gif?id=4151'),
      ),
    )
    .toBe(true);
  expect(
    images.some((url) => url.includes('m=itemdb_rs/obj_sprite.gif?id=11720')),
  ).toBe(false);
  expect(
    images.some((url) => url.includes('m=itemdb_rs/obj_sprite.gif?id=1044')),
  ).toBe(true);
  await expect(page.locator('#exampleNotice')).toBeHidden();
});

test('first launch preloads both examples with a single example fetch', async ({
  page,
}) => {
  const images = [];
  let examples = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/example-portfolio.json')) examples++;
  });
  await page.route('https://**/*', (route) => {
    if (route.request().url().startsWith('https://secure.runescape.com/'))
      images.push(route.request().url());
    return route.abort();
  });
  await page.goto('/?game=rs3');
  await expect(page.locator('#exampleNotice')).toBeVisible();
  await expect
    .poll(() =>
      images.some((url) =>
        url.includes('m=itemdb_oldschool/obj_sprite.gif?id=4587'),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      images.some((url) => url.includes('m=itemdb_rs/obj_sprite.gif?id=11720')),
    )
    .toBe(true);
  expect(examples).toBe(1);
});
