import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, pressAndDrag, type ScreenPoint, addWallFeature, gotoBlankWall, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)) });
}

const SX = 16;
const WALL = { w: 144, h: 96 };
type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const handles = (page: Page): Locator => page.locator('svg [data-handle]');
const handle = (page: Page, name: HandleName): Locator => page.locator(`svg [data-handle="${name}"]`);
const sizeTag = (page: Page): Locator => page.locator('svg [data-part="size-tag"]');
const sizeReadout = (page: Page): Locator => page.locator('svg [data-part="resize-readout-text"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const width = (page: Page): Locator => field(inspector(page), 'Width');
const height = (page: Page): Locator => field(inspector(page), 'Height');
const standardSize = (page: Page): Locator => inspector(page).getByRole('combobox', { name: 'Standard size' });
const opening = (page: Page): Locator => inspector(page).getByTestId('frame-opening');

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** `95 7/8"` as 95.875. */
function inchesOf(text: string): number {
  const match = /^(-)?(?:(\d+)(?: |$|"))?(?:(\d+)\/(\d+))?"?$/.exec(text.trim());
  if (match === null) throw new Error(`not a length in inches: ${text}`);
  const value = Number(match[2] ?? 0) + (match[3] === undefined ? 0 : Number(match[3]) / Number(match[4]));
  return match[1] === undefined ? value : -value;
}

const read = async (target: Locator): Promise<number> => inchesOf(await target.inputValue());

/** The selected piece's left, bottom, width and height in inches, from the inspector. */
async function placement(page: Page): Promise<{ x: number; y: number; w: number; h: number }> {
  return { x: await read(fromLeft(page)), y: await read(fromFloor(page)), w: await read(width(page)), h: await read(height(page)) };
}

async function pxPerInch(page: Page): Promise<number> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  return wall.width / WALL.w;
}

/** The screen point of a wall position given in inches from the left corner and from the floor. */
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

/**
 * Presses on a handle and drags it by the given inches (right and up are positive), leaving
 * the button down so the test can look at the preview.
 */
async function dragHandle(page: Page, name: HandleName, dxIn: number, dyIn: number): Promise<void> {
  const from = await centreOf(handle(page, name));
  const scale = await pxPerInch(page);
  await pressAndDrag(page, from, { x: from.x + dxIn * scale, y: from.y - dyIn * scale });
}

/** A new blank wall with onboarding skipped: the plain planner, 144" x 96". */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Adds a library piece with its left/bottom corner at the given inches. It ends up selected. */
async function addPiece(page: Page, pieceId: string, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator(`[data-piece="${pieceId}"]`).click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
  await expect(fromFloor(page)).toHaveValue(`${yIn}"`);
}

/** A 16 x 20 frame at 40" from the left and 30" up: right edge 56", top 50". */
const addFrame = (page: Page, xIn = 40, yIn = 30): Promise<void> => addPiece(page, 'frame:16x20', xIn, yIn);

test('a frame’s corner handle keeps its proportions, and Shift releases them', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page);
  await expect(handles(page)).toHaveCount(8);
  const before = await placement(page);
  expect(before).toEqual({ x: 40, y: 30, w: 16, h: 20 });

  // In by 2" and down by 2 1/2": 14" x 17 1/2", which is no standard size.
  await dragHandle(page, 'ne', -2, -2.5);
  await expect(sizeReadout(page)).toHaveText('14" × 17 1/2"');
  await expect(sizeTag(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(sizeReadout(page)).toHaveCount(0);
  const after = await placement(page);
  expect(after.w).toBe(14);
  // The same ratio as before, to within 1/8".
  expect(Math.abs(after.h - (after.w * before.h) / before.w)).toBeLessThanOrEqual(0.125);
  // The opposite corner has not moved.
  expect([after.x, after.y]).toEqual([40, 30]);
  await expect(standardSize(page)).toHaveValue('custom');

  // With Shift the same handle changes each side on its own: 2" wider, the height as it was.
  await page.keyboard.down('Shift');
  await dragHandle(page, 'ne', 2, 0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 16, h: after.h });
  expect(errors).toEqual([]);
});

test('dragging near 11 × 14 lands on exactly 11" × 14" with the size named while dragging', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page);
  // Other pieces on the wall, so the picture shows a wall in use.
  await addPiece(page, 'frame:8x10', 62, 40);
  await addPiece(page, 'frame:11x14', 78, 36);
  // Closer in, where the handles and the tag are easier to see. The snap reach is 6 px on
  // screen, so it is a shorter distance on the wall here than at fit-to-view.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByTestId('zoom-level')).toHaveText('195%');
  const first = await wallPoint(page, 48, 40);
  await page.mouse.click(first.x, first.y);
  await expect(width(page)).toHaveValue('16"');

  // The ratio is locked, so 11.3" wide is 14 1/8" high: within reach of 11 x 14 on both sides.
  await dragHandle(page, 'ne', -4.7, -5.9);
  await expect(sizeTag(page)).toBeVisible();
  await expect(sizeTag(page)).toHaveText('11 × 14');
  await expect(sizeReadout(page)).toHaveText('11" × 14"');
  await expect(handles(page)).toHaveCount(8);
  await screenshot(page, 'm1.7-resize.png');
  await page.mouse.up();

  await expect(sizeTag(page)).toHaveCount(0);
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 11, h: 14 });
  await expect(standardSize(page)).toHaveValue('11x14');
  expect(errors).toEqual([]);
});

test('an edge handle changes one side only, and the far side stays put whichever handle is dragged', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page);

  // The right edge, with the pointer wandering upwards as it goes: the height does not follow.
  await dragHandle(page, 'e', 3, 4);
  await page.mouse.up();
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 19, h: 20 });

  // The top edge: the bottom stays.
  await dragHandle(page, 'n', 5, 1.5);
  await page.mouse.up();
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 19, h: 21.5 });

  // The left edge: the right edge stays at 59".
  await dragHandle(page, 'w', -2.5, 0);
  await page.mouse.up();
  expect(await placement(page)).toEqual({ x: 37.5, y: 30, w: 21.5, h: 21.5 });

  // The bottom-left corner, free: the top-right corner stays at (59", 51 1/2").
  await page.keyboard.down('Shift');
  await dragHandle(page, 'sw', 1.5, 2.5);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const after = await placement(page);
  expect(after).toEqual({ x: 39, y: 32.5, w: 20, h: 19 });
  expect([after.x + after.w, after.y + after.h]).toEqual([59, 51.5]);
  expect(errors).toEqual([]);
});

test('a locked piece and a multi-selection show no handles', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 60, 30);
  await expect(handles(page)).toHaveCount(8);
  await expect(page.locator('svg [data-handles-for]')).toHaveCount(1);

  // Both selected: none.
  const first = await wallPoint(page, 28, 40);
  await page.keyboard.down('Shift');
  await page.mouse.click(first.x, first.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(2);
  await expect(handles(page)).toHaveCount(0);

  // One selected again (a click on empty wall, then on the piece): eight. Locked: none,
  // and they come back when it is unlocked.
  const empty = await wallPoint(page, 100, 80);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(0);
  await page.mouse.click(first.x, first.y);
  await expect(handles(page)).toHaveCount(8);
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  await expect(handles(page)).toHaveCount(0);
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).uncheck();
  await expect(handles(page)).toHaveCount(8);

  // A fixture never has them.
  await addWallFeature(page, 'switch-single');
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(1);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  await expect(handles(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a resize is one undo step, and Escape mid-drag changes nothing', async ({ page }) => {
  const errors = await openPlanner(page);
  // Added by a click and left where it lands, so "Add" is the only step so far.
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:16x20"]').click();
  await expect(items(page)).toHaveCount(1);
  const before = await placement(page);

  // Escape mid-drag: the preview goes, and letting go afterwards commits nothing.
  await dragHandle(page, 'e', 5, 0);
  await expect(sizeReadout(page)).toHaveText('21" × 20"');
  await page.keyboard.press('Escape');
  await expect(sizeReadout(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await placement(page)).toEqual(before);
  await expect(items(page).locator('[data-part="moulding"]')).toHaveAttribute('width', String(16 * SX));
  // Still selected: Escape cancelled the drag, not the selection.
  await expect(handles(page)).toHaveCount(8);

  // A real resize, then one undo: the original size is back, and the frame is still there.
  await dragHandle(page, 'e', 5, 0);
  await page.mouse.up();
  expect(await placement(page)).toEqual({ ...before, w: 21 });
  await undo(page).click();
  expect(await placement(page)).toEqual(before);
  await expect(standardSize(page)).toHaveValue('16x20');
  // The next undo is the "Add": had Escape or the resize left another step, the frame would survive it.
  await undo(page).click();
  await expect(items(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Rotate turns a 16 × 20 into a 20 × 16 about its centre, R does the same, and the mat turns with the frame', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page);
  const panel = inspector(page);
  const moulding = items(page).locator('[data-part="moulding"]');
  const hole = items(page).locator('[data-part="opening"]');
  /** How far the opening is in from the frame's edges, in inches: left, right, top, bottom. */
  const insets = async (): Promise<{ left: number; right: number; top: number; bottom: number }> => {
    const n = async (target: Locator, name: string): Promise<number> => Number(await target.getAttribute(name)) / SX;
    const outer = { x: await n(moulding, 'x'), y: await n(moulding, 'y'), w: await n(moulding, 'width'), h: await n(moulding, 'height') };
    const inner = { x: await n(hole, 'x'), y: await n(hole, 'y'), w: await n(hole, 'width'), h: await n(hole, 'height') };
    return {
      left: inner.x - outer.x,
      right: outer.x + outer.w - (inner.x + inner.w),
      top: inner.y - outer.y,
      bottom: outer.y + outer.h - (inner.y + inner.h),
    };
  };

  // A weighted mat: 3" at the bottom. With the 1" moulding the opening sits 4" up from the frame's bottom edge.
  await type(field(panel, 'Mat bottom'), '3');
  await expect(opening(page)).toHaveText('Opening: 11" × 13"');
  expect(await insets()).toEqual({ left: 2.5, right: 2.5, top: 3, bottom: 4 });

  await panel.getByRole('button', { name: 'Rotate 90°' }).click();
  expect(await placement(page)).toEqual({ x: 38, y: 32, w: 20, h: 16 });
  await expect(items(page)).toHaveAttribute('data-rotation', '90');
  await expect(hole).toHaveAttribute('data-rotation', '90');
  // The heavy side has turned with the frame: it is on the left now, and the old top on the right.
  await expect(opening(page)).toHaveText('Opening: 13" × 11"');
  expect(await insets()).toEqual({ left: 4, right: 3, top: 2.5, bottom: 2.5 });
  await expect(panel.getByTestId('mat-rotated-note')).toBeVisible();
  // Still the same standard size, on its side.
  await expect(standardSize(page)).toHaveValue('16x20');

  // R, with the canvas focused, turns it back.
  const middle = await wallPoint(page, 48, 40);
  await page.mouse.click(middle.x, middle.y);
  await page.keyboard.press('r');
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 16, h: 20 });
  await expect(items(page)).toHaveAttribute('data-rotation', '0');
  expect(await insets()).toEqual({ left: 2.5, right: 2.5, top: 3, bottom: 4 });

  // Each rotation was one step.
  await undo(page).click();
  expect(await placement(page)).toEqual({ x: 38, y: 32, w: 20, h: 16 });
  await undo(page).click();
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 16, h: 20 });
  await expect(items(page)).toHaveAttribute('data-rotation', '0');

  // R turns every unlocked piece in a selection about its own centre; a locked one stays.
  await addFrame(page, 80, 30);
  await panel.getByRole('checkbox', { name: 'Locked' }).check();
  await page.keyboard.down('Shift');
  await page.mouse.click(middle.x, middle.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(2);
  await page.keyboard.press('r');
  await expect(items(page).nth(0)).toHaveAttribute('data-rotation', '90');
  await expect(items(page).nth(1)).toHaveAttribute('data-rotation', '0');
  await expect(moulding.nth(0)).toHaveAttribute('width', String(20 * SX));
  await expect(moulding.nth(1)).toHaveAttribute('width', String(16 * SX));
  expect(errors).toEqual([]);
});

test('resizing a matted frame down stops at the smallest size that still has an opening', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page);
  // 1" moulding; the mat is 1 1/2" at the sides and 2" top and bottom.
  await expect(opening(page)).toHaveText('Opening: 11" × 14"');

  // Free, and far past where the opening would close.
  await page.keyboard.down('Shift');
  await dragHandle(page, 'ne', -15, -18);
  await expect(sizeReadout(page)).toHaveText('5 1/8" × 6 1/8"');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await placement(page)).toEqual({ x: 40, y: 30, w: 5.125, h: 6.125 });
  await expect(opening(page)).toHaveText('Opening: 1/8" × 1/8"');
  await expect(inspector(page).getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
