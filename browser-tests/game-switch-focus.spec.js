import { test, expect } from './fixtures.js';

test('browser-restored game switch focus cannot activate with Enter', async ({
  page,
}) => {
  await page.goto('/?game=rs3');
  await page.locator('h1').click();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    document.getElementById('gameMode').focus();
  });
  await expect(page.locator('#gameMode')).not.toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/game=rs3/);
  await expect(page.locator('#gameMode')).not.toBeFocused();
});

test('Tab navigation still allows keyboard game switching', async ({
  page,
}) => {
  await page.goto('/?game=rs3');
  await page.keyboard.press('Tab');
  await expect(page.locator('#gameMode')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/game=osrs/);
});
