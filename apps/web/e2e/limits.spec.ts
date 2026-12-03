import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall, seedWall, type SeedFrame, showAnySizes } from './helpers';

/**
 * L1: the app holds a wall to the limits its own import schema enforces (`doc/limits.ts`),
 * so it can never save a wall that it will then refuse to open.
 */

const items = (page: Page): Locator => page.locator('svg [data-layer="items"] [data-kind="item"]');
const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const notice = (page: Page): Locator => page.getByTestId('canvas-notice');
const status = (page: Page): Locator => page.getByTestId('save-status');

/** `n` small frames in rows across the 144" × 96" wall, 4 1/2" apart: nothing overlaps. */
const smallFrames = (n: number): SeedFrame[] => Array.from({ length: n }, (_, i) => ({ x: 2 + 4.5 * (i % 31), y: 4 + 4.5 * Math.floor(i / 31), w: 2, h: 2 }));

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

test('a wall fills to 500 pieces by duplicating and takes no more, and still opens after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await showAnySizes(page);
  await page.getByRole('complementary', { name: 'Library' }).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(status(page)).toHaveText('Saved');

  // One short of the cap, written the way the app saves it.
  await seedWall(page, smallFrames(499));
  await page.reload();
  await expect(items(page)).toHaveCount(499);
  await canvasSettled(page);

  // The last piece is the third of the top row: there is clear wall to its right for the copies.
  await page.locator('svg [data-layer="items"] [data-id="seed-499"]').click();
  await expect(inspector(page).getByRole('heading', { name: 'Frame 499' })).toBeVisible();

  // The 500th piece is fine.
  await page.keyboard.press('ControlOrMeta+d');
  await expect(items(page)).toHaveCount(500);
  await expect(notice(page)).toHaveCount(0);

  // The 501st is not made, and the canvas says why.
  await page.keyboard.press('ControlOrMeta+d');
  await expect(notice(page)).toHaveText('A wall can hold up to 500 pieces. Remove some before adding more.');
  await expect(items(page)).toHaveCount(500);

  // Nor does a click in the library add one.
  await showAnySizes(page);
  await page.getByRole('complementary', { name: 'Library' }).locator('[data-piece="frame:8x10"]').click();
  await expect(notice(page)).toHaveText('A wall can hold up to 500 pieces. Remove some before adding more.');
  await expect(items(page)).toHaveCount(500);

  // What was saved is a wall the app opens again.
  await expect(status(page)).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(500);
  await expect(inspector(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a typed size past the limit is refused in the field, and the wall keeps its size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  const surface = page.locator('svg [data-layer="wall"] [data-part="surface"]');
  const width = page.getByRole('complementary', { name: 'New wall' }).getByRole('textbox', { name: 'Width', exact: true });
  await width.fill("101'");
  await width.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That is too big: enter at most 1200"');
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  await expect(surface).toHaveAttribute('width', String(144 * 16));

  await width.fill("100'");
  await width.press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(surface).toHaveAttribute('width', String(1200 * 16));
});
