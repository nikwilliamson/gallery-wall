import { expect, test, type Page } from '@playwright/test';

async function openDebug(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  return errors;
}

test('Grid lays out the 12 equal frames with no overlaps', async ({ page }) => {
  const errors = await openDebug(page);
  await page.getByLabel('Fixture', { exact: true }).selectOption({ label: 'Gate wall, 12 equal 8x10 frames' });
  await page.getByRole('button', { name: 'Grid', exact: true }).click();

  await expect(page.getByTestId('item')).toHaveCount(12);
  await expect(page.getByTestId('overlap-badge')).toHaveText('0 overlaps');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Row lays out the 12 small frames with no overlaps', async ({ page }) => {
  const errors = await openDebug(page);
  await page.getByLabel('Fixture', { exact: true }).selectOption({ label: 'Gate wall, 12 small 5x7 frames' });
  await page.getByRole('button', { name: 'Row', exact: true }).click();

  await expect(page.getByTestId('item')).toHaveCount(12);
  await expect(page.getByTestId('overlap-badge')).toHaveText('0 overlaps');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Organic lays out the clear wall with no overlaps', async ({ page }) => {
  const errors = await openDebug(page);
  await page.getByLabel('Fixture', { exact: true }).selectOption({ label: 'Salon: clear wall' });
  await page.getByRole('button', { name: 'Organic', exact: true }).click();

  await expect(page.getByTestId('item')).toHaveCount(12);
  await expect(page.getByTestId('overlap-badge')).toHaveText('0 overlaps');
  // Seed 0 is the best of the ranked pool.
  await expect(page.getByTestId('variant-label')).toContainText('layout 1 of');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Symmetric mirrors the clear wall with no overlaps', async ({ page }) => {
  const errors = await openDebug(page);
  await page.getByLabel('Fixture', { exact: true }).selectOption({ label: 'Symmetric: clear wall' });
  await page.getByRole('button', { name: 'Symmetric', exact: true }).click();

  await expect(page.getByTestId('item')).toHaveCount(7);
  await expect(page.getByTestId('overlap-badge')).toHaveText('0 overlaps');
  // A mirror, not a Salon fallback: no warning is listed, and seed 0 is the best of its few layouts.
  await expect(page.getByTestId('variant-label')).toContainText('layout 1 of 3');
  await expect(page.locator('.warnings')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('invalid fixture JSON shows a readable error and does not crash', async ({ page }) => {
  const errors = await openDebug(page);
  const textarea = page.getByLabel('Fixture JSON');

  await textarea.fill('{ "wall": oops');
  await page.getByRole('button', { name: 'Apply JSON' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid JSON');

  // Well-formed JSON with a non-integer length is rejected with the path of the bad value.
  await textarea.fill(
    JSON.stringify({
      wall: { x: 0, y: 0, w: 1600, h: 1600 },
      zone: { x: 0, y: 0, w: 1600, h: 1600 },
      obstacles: [],
      items: [{ id: 'a', w: 160.5, h: 160 }],
    }),
  );
  await page.getByRole('button', { name: 'Apply JSON' }).click();
  await expect(page.getByRole('alert')).toContainText('items[0].w');

  // The page is still alive and the previous fixture is still drawn.
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Wall: Gate wall, 12 equal/ })).toBeVisible();
  expect(errors).toEqual([]);
});
