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
  await expect(page.getByRole('img', { name: /^Untitled wall: wall 144" wide by 96" high$/ })).toBeVisible();

  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  expect(errors).toEqual([]);
});
