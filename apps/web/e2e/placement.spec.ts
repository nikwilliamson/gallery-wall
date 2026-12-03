import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearSavedWalls, openPlanner, pieceRects, showAnySizes } from './helpers';

/** L2: pieces added by clicking the library land beside each other, not on top of each other. */

const items = (page: Page): Locator => page.locator('svg [data-layer="items"] [data-kind="item"]');
const library = (page: Page): Locator => page.getByRole('complementary', { name: 'Library' });

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

test('six frames added by clicking the library have no collision mark between them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPlanner(page);
  const sizes = ['frame:8x10', 'frame:8x10', 'frame:11x14', 'frame:16x20', 'frame:6x8', 'frame:8x10'];
  for (const [i, size] of sizes.entries()) {
    await showAnySizes(page);
    await library(page).locator(`[data-piece="${size}"]`).click();
    await expect(items(page)).toHaveCount(i + 1);
  }

  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await expect(page.locator('svg [data-kind="item"][data-collision]')).toHaveCount(0);

  // They sit in one row on the centerline, each at least the 2" minimum gap from the next.
  const row = (await pieceRects(page)).sort((a, b) => a.x - b.x);
  expect(row).toHaveLength(6);
  for (const [i, piece] of row.entries()) {
    expect(piece.y + piece.h / 2).toBe(58);
    const next = row[i + 1];
    if (next !== undefined) expect(next.x - (piece.x + piece.w)).toBeGreaterThanOrEqual(2);
  }
  // The first is still in the middle of the 144" wall, and its neighbors are exactly 2" from it.
  const first = row.find((piece) => piece.x === 68);
  expect(first).toMatchObject({ w: 8, h: 10 });
  expect(row.some((piece) => piece.x === 78)).toBe(true);
  expect(row.some((piece) => piece.x + piece.w === 66)).toBe(true);
});
