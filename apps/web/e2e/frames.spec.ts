import { expect, test } from '@playwright/test';

test('the frame inventory page draws the whole retailer list', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./#/frames');
  await expect(page.getByRole('heading', { name: 'Frame inventory' })).toBeVisible();

  const tiles = page.getByTestId('frame-tile');
  await expect(tiles).toHaveCount(596);
  await expect(page.getByTestId('frame-counts')).toContainText('596 frames · 484 drawn · 112 not drawn');

  // Every drawn tile is the planner's own frame drawing; the rest say why they are not drawn.
  await expect(page.locator('[data-testid="frame-tile"][data-drawn="true"] [data-part="moulding"]')).toHaveCount(484);
  await expect(page.locator('[data-testid="frame-tile"][data-drawn="false"] [data-part="placeholder"]')).toHaveCount(112);
  await expect(page.getByTestId('frame-retailer')).toHaveCount(6);

  // A plain frame with no mat, and a matted one.
  const abel = page.getByTestId('frame-product').filter({ hasText: 'Abel Black Picture Frame' });
  await expect(abel.getByTestId('frame-tile')).toHaveCount(3);
  await expect(abel.locator('[data-part="mat"]')).toHaveCount(0);
  const matted = page.getByTestId('frame-product').filter({ hasText: 'Gallery Brass Picture Frame with White Mat' });
  await expect(matted.locator('[data-part="mat"]')).toHaveCount(5);

  expect(errors).toEqual([]);
});

test('the filters narrow the list', async ({ page }) => {
  await page.goto('./#/frames');
  await page.getByLabel('Retailer').selectOption('CB2');
  await expect(page.getByTestId('frame-tile')).toHaveCount(33);
  await expect(page.getByTestId('frame-retailer')).toHaveCount(1);

  await page.getByLabel('Retailer').selectOption('all');
  await page.getByLabel('Show').selectOption('not-drawn');
  await expect(page.getByTestId('frame-tile')).toHaveCount(112);
  await expect(page.locator('[data-testid="frame-tile"][data-drawn="true"]')).toHaveCount(0);
});

test('the planner still opens at the root', async ({ page }) => {
  await page.goto('./#/frames');
  await expect(page.getByRole('heading', { name: 'Frame inventory' })).toBeVisible();
  await page.goto('./#/');
  await expect(page.getByRole('heading', { name: 'Salon', exact: true })).toBeVisible();
});
