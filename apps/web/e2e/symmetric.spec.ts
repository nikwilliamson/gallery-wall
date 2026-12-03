import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall, showAnySizes } from './helpers';

/**
 * Symmetric (M1.13, LAYOUT-6): matching pairs mirrored either side of a center line with the
 * unmatched piece on it, and a Salon layout with a plain-words reason when the pieces cannot be
 * mirrored. The pieces come from the library, so two of one size really are the same size.
 */

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const SX = 16;
/** 1/8", the grid placements land on. */
const EIGHTH = 0.125;

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const panel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const modeButton = (page: Page, name: string): Locator => panel(page).getByRole('group', { name: 'Layout' }).getByRole('button', { name, exact: true });
const status = (page: Page): Locator => panel(page).getByTestId('layout-status');

interface Placed {
  id: string;
  /** Inches, from the drawn moulding: left edge, top edge (down the page), width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
}

async function placed(page: Page): Promise<Placed[]> {
  return items(page).evaluateAll(
    (els, sx) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name)) / sx;
        return { id: el.getAttribute('data-id') ?? '', x: n('x'), y: n('y'), w: n('width'), h: n('height') };
      }),
    SX,
  );
}

const centerX = (p: Placed): number => p.x + p.w / 2;
const byId = (list: readonly Placed[]): Record<string, [number, number]> => Object.fromEntries(list.map((p) => [p.id, [p.x, p.y]]));

/** A new wall in planning, with one frame per size given, each added from the library. */
async function openWall(page: Page, sizes: readonly string[]): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // The session reports an engine result it had to refuse on the console; that must never happen.
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Auto-distribute')) errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  for (const [i, size] of sizes.entries()) {
    await showAnySizes(page);
    await library(page).locator(`[data-piece="frame:${size}"]`).click();
    await expect(items(page)).toHaveCount(i + 1);
  }
  await canvasSettled(page);
  // Nothing selected: the whole wall is what gets arranged.
  await page.keyboard.press('Escape');
  return errors;
}

test('Symmetric mirrors three matching pairs about a 24 × 36 anchor, and one undo puts every piece back', async ({ page }) => {
  const errors = await openWall(page, ['16x20', '8x10', '24x36', '11x14', '8x10', '16x20', '11x14']);
  const before = await placed(page);

  await expect(modeButton(page, 'Symmetric')).toBeEnabled();
  await modeButton(page, 'Symmetric').click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toHaveText('Arranged 7 pieces.');
  await expect(marks(page)).toHaveCount(0);

  const after = await placed(page);
  expect(byId(after)).not.toEqual(byId(before));

  // The 24 × 36 sits on the axis; each pair's two pieces are the same distance either side of it, at the same height.
  const anchor = after.filter((p) => p.w === 24 && p.h === 36);
  expect(anchor).toHaveLength(1);
  const axis = centerX(anchor[0]!);
  for (const [w, h] of [
    [16, 20],
    [11, 14],
    [8, 10],
  ] as const) {
    const pair = after.filter((p) => p.w === w && p.h === h).sort((a, b) => a.x - b.x);
    expect(pair, `${w} × ${h}`).toHaveLength(2);
    const [left, right] = [pair[0]!, pair[1]!];
    expect(centerX(left)).toBeLessThan(axis);
    expect(centerX(right)).toBeGreaterThan(axis);
    expect(Math.abs(axis - centerX(left) - (centerX(right) - axis)), `${w} × ${h} about the axis`).toBeLessThanOrEqual(EIGHTH);
    expect(Math.abs(left.y - right.y), `${w} × ${h} heights`).toBeLessThanOrEqual(EIGHTH);
  }
  // On a clear wall the axis is the middle of the wall (144" wide).
  expect(Math.abs(axis - 72)).toBeLessThanOrEqual(EIGHTH);

  // These pieces have more than one mirrored layout: Shuffle shows the next, still a mirror.
  await expect(panel(page).getByTestId('layout-hint')).toHaveText(/^Layout 1 of \d+$/);
  const shuffle = panel(page).getByRole('button', { name: 'Shuffle' });
  await expect(shuffle).toBeEnabled();
  await shuffle.click();
  await expect(panel(page).getByTestId('layout-hint')).toHaveText(/^Layout 2 of \d+$/);
  await expect(marks(page)).toHaveCount(0);
  const shuffled = await placed(page);
  expect(byId(shuffled)).not.toEqual(byId(after));
  const pair = shuffled.filter((p) => p.w === 16 && p.h === 20);
  expect(Math.abs(centerX(pair[0]!) + centerX(pair[1]!) - 2 * axis)).toBeLessThanOrEqual(EIGHTH);

  // One undo per run.
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(byId(after));
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(byId(before));
  expect(errors).toEqual([]);
});

test('Symmetric falls back to Salon, and says why, when no two pieces match', async ({ page }) => {
  const errors = await openWall(page, ['5x7', '8x10', '11x14', '16x20', '24x36']);
  const before = await placed(page);

  await modeButton(page, 'Symmetric').click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 5 pieces.');
  await expect(status(page)).toContainText("Couldn't make a mirrored layout: 5 pieces have no matching partner. Arranged as Salon instead.");
  await expect(marks(page)).toHaveCount(0);

  const after = await placed(page);
  expect(after).toHaveLength(5);
  expect(byId(after)).not.toEqual(byId(before));
  // Nothing overlaps or sits under the 2" gap (the larger of the two axis gaps is the planner's distance).
  for (const [i, a] of after.entries()) {
    for (const b of after.slice(i + 1)) {
      const separation = Math.max(Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
      expect(separation, `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(2);
    }
  }

  await undo(page).click();
  expect(byId(await placed(page))).toEqual(byId(before));
  expect(errors).toEqual([]);
});
