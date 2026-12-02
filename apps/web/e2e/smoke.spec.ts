import { expect, test } from '@playwright/test';

test('loads under the base path with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('requestfailed', (request) => errors.push(`request failed: ${request.url()}`));

  await page.goto('./');
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible();
  // A first visit opens the example room: 280" × 99", with its TV as the one piece on it.
  await expect(page.getByRole('img', { name: /^Untitled wall: wall 280" wide by 99" high, 1 piece$/ })).toBeVisible();

  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  expect(errors).toEqual([]);
});
