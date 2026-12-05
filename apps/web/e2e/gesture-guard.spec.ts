import { expect, test, type Locator, type Page } from '@playwright/test';
import { arrangeButton, canvasSettled, clearSavedWalls, gotoBlankWall, lookLayout, pieceRects, pressAndDrag, seedWall, type ScreenPoint, type SeedFrame, showAnySizes } from './helpers';

/**
 * G1: a pointer gesture works from the wall as it was when the pointer went down. Nothing
 * changes the document under it: keyboard commands wait, an auto-arrange result that lands
 * mid-drag is dropped, and if the document does change anyway the gesture is cancelled.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page): Locator => page.getByRole('button', { name: 'Redo' });
const panel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const status = (page: Page): Locator => panel(page).getByTestId('layout-status');
const sizeReadout = (page: Page): Locator => page.locator('svg [data-part="resize-readout-text"]');
const movingLayer = (page: Page): Locator => page.locator('svg [data-layer="moving"] [data-kind="item"]');

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

async function centreOf(target: Locator): Promise<ScreenPoint> {
  const b = await target.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A click the page makes itself: what a result or a command arriving from elsewhere looks like while the mouse is held down on the canvas. */
const clickFromPage = (target: Locator): Promise<void> => target.evaluate((el) => (el as HTMLElement).click());

/** A saved 144" x 96" wall holding exactly `frames` (ids seed-1…), opened in planning. */
async function openWall(page: Page, frames: readonly SeedFrame[]): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await seedWall(page, frames);
  await page.reload();
  await expect(items(page)).toHaveCount(frames.length);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

const FRAMES: SeedFrame[] = [
  { x: 20, y: 40, w: 16, h: 20 },
  { x: 60, y: 40, w: 16, h: 20 },
  { x: 100, y: 40, w: 16, h: 20 },
];

const byId = async (page: Page): Promise<Record<string, [number, number, number, number]>> =>
  Object.fromEntries((await pieceRects(page)).map((p) => [p.id, [p.x, p.y, p.w, p.h]]));

/** Moves seed-1 2" to the right with the keyboard: one step on the undo stack before the gesture under test. */
async function nudgeFirst(page: Page): Promise<void> {
  const at = await wallPoint(page, 28, 50);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  expect((await byId(page))['seed-1']).toEqual([22, 40, 16, 20]);
  await expect(undo(page)).toBeEnabled();
}

test('Undo pressed in the middle of a resize waits: the resize lands as its own step and the earlier step is still there to undo', async ({ page }) => {
  const errors = await openWall(page, FRAMES);
  await nudgeFirst(page);

  // The east handle, 4" to the right, and Cmd/Ctrl+Z with the button still down.
  const from = await centreOf(page.locator('svg [data-handle="e"]'));
  const scale = (await wallRect(page).boundingBox())!.width / WALL.w;
  await pressAndDrag(page, from, { x: from.x + 4 * scale, y: from.y });
  await expect(sizeReadout(page)).toHaveText('20" × 20"');
  await page.keyboard.press('ControlOrMeta+z');
  // The nudge was not undone under the drag, and the preview is still up.
  await expect(sizeReadout(page)).toHaveText('20" × 20"');
  await page.mouse.up();

  const resized = (await byId(page))['seed-1'];
  expect([resized?.[0], resized?.[2], resized?.[3]]).toEqual([22, 20, 20]);
  await expect(redo(page)).toBeDisabled();
  // Two steps, in order: the resize, then the nudge.
  await undo(page).click();
  expect((await byId(page))['seed-1']).toEqual([22, 40, 16, 20]);
  await undo(page).click();
  expect((await byId(page))['seed-1']).toEqual([20, 40, 16, 20]);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('the document changing under a resize cancels it: nothing is written back and redo is kept', async ({ page }) => {
  const errors = await openWall(page, FRAMES);
  await nudgeFirst(page);

  const from = await centreOf(page.locator('svg [data-handle="e"]'));
  const scale = (await wallRect(page).boundingBox())!.width / WALL.w;
  await pressAndDrag(page, from, { x: from.x + 4 * scale, y: from.y });
  await expect(sizeReadout(page)).toHaveText('20" × 20"');
  // An undo from outside the gesture (the button, pressed by the page itself).
  await clickFromPage(undo(page));
  // The preview goes at once, with the button still down.
  await expect(sizeReadout(page)).toHaveCount(0);
  await page.mouse.move(from.x + 6 * scale, from.y);
  await expect(sizeReadout(page)).toHaveCount(0);
  await page.mouse.up();

  // The undo stands: the frame is back where it started, at its old size, and Redo still has the nudge.
  expect((await byId(page))['seed-1']).toEqual([20, 40, 16, 20]);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  await redo(page).click();
  expect((await byId(page))['seed-1']).toEqual([22, 40, 16, 20]);
  expect(errors).toEqual([]);
});

test('the document changing under a move cancels it too', async ({ page }) => {
  const errors = await openWall(page, FRAMES);
  await nudgeFirst(page);

  const from = await wallPoint(page, 30, 50);
  const to = await wallPoint(page, 40, 70);
  await pressAndDrag(page, from, to);
  await expect(movingLayer(page)).toHaveCount(1);
  await clickFromPage(undo(page));
  await expect(movingLayer(page)).toHaveCount(0);
  await page.mouse.up();

  expect((await byId(page))['seed-1']).toEqual([20, 40, 16, 20]);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test('an auto-arrange result that lands in the middle of a drag is dropped: the piece goes where it was dragged and nothing else moves', async ({ page }) => {
  const errors = await openWall(page, FRAMES);
  const before = await byId(page);

  // Select the first frame and unfold "Arrange automatically", which a single selected piece folds away.
  const at = await wallPoint(page, 28, 50);
  await page.mouse.click(at.x, at.y);
  await panel(page).getByRole('button', { name: 'Arrange automatically' }).click();
  // The wall's layout is Row (an undo step of its own); Arrange runs it.
  await lookLayout(page, 'Row').click();
  const row = arrangeButton(page);
  await expect(row).toBeVisible();

  // Drag it 10" right and 20" up, and with the button still down start a Row over the whole wall.
  const to = await wallPoint(page, 38, 70);
  await pressAndDrag(page, at, to);
  await expect(movingLayer(page)).toHaveCount(1);
  await clickFromPage(row);
  // The run ends with nothing to say: its result arrived mid-drag and was dropped.
  await expect(status(page)).toHaveCount(0);
  await expect(movingLayer(page)).toHaveCount(1);
  await page.mouse.up();

  const after = await byId(page);
  expect(after['seed-1']).toEqual([30, 60, 16, 20]);
  expect(after['seed-2']).toEqual(before['seed-2']);
  expect(after['seed-3']).toEqual(before['seed-3']);
  // One step, the move. The same Row afterwards runs as usual.
  await undo(page).click();
  expect(await byId(page)).toEqual(before);
  // The step before it is choosing Row, not a piece of the run: undoing it moves nothing, and that is all.
  await undo(page).click();
  expect(await byId(page)).toEqual(before);
  await expect(undo(page)).toBeDisabled();
  await lookLayout(page, 'Row').click();
  await row.click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  expect(errors).toEqual([]);
});
