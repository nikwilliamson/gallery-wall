import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearSavedWalls, openPlanner, pieceRects, type ScreenPoint, showAnySizes } from './helpers';

/**
 * G2: Space + drag pans wherever keyboard focus is. Space is followed at the window, so a
 * press on the canvas while it is held never selects or moves the piece under the cursor.
 * The keystroke itself still belongs to a text field (it types a space) and to a control
 * (it presses the button): there it arms nothing.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const canvas = (page: Page): Locator => page.getByTestId('canvas');
const zoom = (page: Page): Locator => page.getByTestId('zoom-level');
const fromLeft = (page: Page): Locator => inspector(page).getByRole('textbox', { name: 'Left edge, from left wall', exact: true });

async function boxOf(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await target.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

async function centreOf(target: Locator): Promise<ScreenPoint> {
  const b = await boxOf(target);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A blank wall in planning with one 16 x 20 frame on it, selected. */
async function openWithFrame(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPlanner(page);
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:16x20"]').click();
  await expect(items(page)).toHaveCount(1);
  return errors;
}

/**
 * Holds Space, drags from the middle of the frame by (60, -30) screen pixels, and lets go.
 * Expects a pan: the wall has moved with the pointer, and the frame is where it was on it.
 */
async function expectSpaceDragPans(page: Page): Promise<void> {
  const piecesBefore = await pieceRects(page);
  const wallBefore = await boxOf(wallRect(page));
  const from = await centreOf(items(page).first());
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y - 15, { steps: 3 });
  await page.mouse.move(from.x + 60, from.y - 30, { steps: 3 });
  // Mid-drag: nothing is being moved.
  await expect(page.locator('svg [data-layer="moving"] [data-kind="item"]')).toHaveCount(0);
  await expect(canvas(page)).toHaveClass(/cursor-grabbing/);
  await page.mouse.up();
  await page.keyboard.up('Space');

  const wallAfter = await boxOf(wallRect(page));
  expect(wallAfter.x).toBeCloseTo(wallBefore.x + 60, 0);
  expect(wallAfter.y).toBeCloseTo(wallBefore.y - 30, 0);
  expect(wallAfter.width).toBeCloseTo(wallBefore.width, 0);
  expect(await pieceRects(page)).toEqual(piecesBefore);
}

test('after a click on "Zoom in", Space + drag starting on a piece pans and does not move it', async ({ page }) => {
  const errors = await openWithFrame(page);
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  await zoomIn.click();
  await expect(zoomIn).toBeFocused();
  await expect(zoom(page)).toHaveText('125%');

  await expectSpaceDragPans(page);
  // The button the key went down on was not pressed by it: the drag took the keystroke.
  await expect(zoom(page)).toHaveText('125%');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  // Only the add is there to undo: no move.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(items(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('after selecting a piece from its Layers row, Space + drag pans', async ({ page }) => {
  const errors = await openWithFrame(page);
  const row = page.getByRole('region', { name: 'Layers' }).getByRole('button', { name: /^Frame 1/ }).first();
  await row.click();
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute('aria-pressed', 'true');

  await expectSpaceDragPans(page);
  // Still selected, and the one piece: the press on the canvas was not a click on it either.
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('after typing a position and pressing Enter, Space + drag pans', async ({ page }) => {
  const errors = await openWithFrame(page);
  await fromLeft(page).fill('30');
  await fromLeft(page).press('Enter');
  await expect(fromLeft(page)).toHaveValue('30"');
  await expect(fromLeft(page)).toBeFocused();
  expect((await pieceRects(page))[0]?.x).toBe(30);

  await expectSpaceDragPans(page);
  await expect(fromLeft(page)).toHaveValue('30"');
  expect(errors).toEqual([]);
});

test('with focus on the canvas, or nowhere, Space arms the grab cursor and the drag pans', async ({ page }) => {
  const errors = await openWithFrame(page);
  await canvas(page).focus();
  await page.keyboard.down('Space');
  await expect(canvas(page)).toHaveClass(/cursor-grab(?!bing)/);
  await page.keyboard.up('Space');
  await expect(canvas(page)).toHaveClass(/cursor-default/);
  await expectSpaceDragPans(page);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expectSpaceDragPans(page);
  expect(errors).toEqual([]);
});

test('in a text field Space types a space and arms nothing', async ({ page }) => {
  const errors = await openWithFrame(page);
  const name = page.getByRole('textbox', { name: 'Wall name' });
  await name.fill('Hall');
  await page.keyboard.down('Space');
  await expect(name).toHaveValue('Hall ');
  await expect(canvas(page)).toHaveClass(/cursor-default/);
  await page.keyboard.up('Space');
  await page.keyboard.type('way');
  await expect(name).toHaveValue('Hall way');
  await name.press('Enter');

  // With the key up again, a drag on the piece is a drag on the piece.
  const before = (await pieceRects(page))[0];
  const from = await centreOf(items(page).first());
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y, { steps: 4 });
  await page.mouse.up();
  expect((await pieceRects(page))[0]?.x).toBeGreaterThan(before?.x ?? NaN);
  expect(errors).toEqual([]);
});

test('on a button, a checkbox or a radio Space works the control and arms nothing', async ({ page }) => {
  const errors = await openWithFrame(page);
  const wallBefore = await boxOf(wallRect(page));

  // A button: pressed once, on the key coming up.
  await page.getByRole('button', { name: 'Zoom in' }).focus();
  await page.keyboard.down('Space');
  await expect(canvas(page)).toHaveClass(/cursor-default/);
  await page.keyboard.up('Space');
  await expect(zoom(page)).toHaveText('125%');
  await page.getByRole('button', { name: 'Fit wall to view' }).click();
  await expect(zoom(page)).toHaveText('100%');

  // A checkbox: ticked.
  const locked = inspector(page).getByRole('checkbox', { name: 'Locked' });
  await locked.focus();
  await page.keyboard.down('Space');
  await expect(canvas(page)).toHaveClass(/cursor-default/);
  await page.keyboard.up('Space');
  await expect(locked).toBeChecked();

  // A radio: chosen.
  const metric = page.getByRole('radio', { name: 'Metric', exact: true });
  await metric.focus();
  await page.keyboard.down('Space');
  await expect(canvas(page)).toHaveClass(/cursor-default/);
  await page.keyboard.up('Space');
  await expect(metric).toHaveAttribute('aria-checked', 'true');

  // None of it panned.
  const wallAfter = await boxOf(wallRect(page));
  expect([wallAfter.x, wallAfter.y]).toEqual([wallBefore.x, wallBefore.y]);
  expect(errors).toEqual([]);
});
