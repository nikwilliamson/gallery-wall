import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, openEditWall, gotoBlankWall, showAnySizes } from './helpers';

/** Each test starts with no saved walls. */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)) });
}

const SX_PER_INCH = 16;
/** The new wall: 144" × 96". */
const WALL = { w: 144, h: 96 };

const LEFT = 'Left edge, from left wall';
const RIGHT = 'Right edge, from right wall';
const CENTER_X = 'Center, from left wall';
const BOTTOM = 'Bottom edge, from floor';
const TOP = 'Top edge, from ceiling';
const CENTER_Y = 'Center, from floor';

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
/** A segment of a reference selector, by the full sentence it is named with. */
const choice = (scope: Locator, name: string): Locator => scope.getByRole('radio', { name, exact: true });
const across = (scope: Locator): Locator => scope.getByRole('radiogroup', { name: 'Measure across to' });
const up = (scope: Locator): Locator => scope.getByRole('radiogroup', { name: 'Measure up to' });

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** A new blank wall with onboarding skipped: the plain planner, 144" × 96". */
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

/** Adds a 16" × 20" frame with its left and bottom edges at the given inches. It ends up selected. */
async function addFrame(page: Page, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:16x20"]').click();
  await expect(items(page)).toHaveCount(before + 1);
  const panel = inspector(page);
  await type(field(panel, LEFT), String(xIn));
  await type(field(panel, BOTTOM), String(yIn));
  await expect(field(panel, BOTTOM)).toHaveValue(`${yIn}"`);
}

interface Drawn {
  /** Inches: the left and bottom edges from the wall's corner, then the size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a drawn rect is on the wall, from its SVG attributes (wall units, y down from the ceiling). */
async function drawnRect(shape: Locator): Promise<Drawn> {
  const [x, y, w, h] = await shape.evaluate((el) => ['x', 'y', 'width', 'height'].map((name) => Number(el.getAttribute(name))));
  if (x === undefined || y === undefined || w === undefined || h === undefined) throw new Error('not a rect');
  return { x: x / SX_PER_INCH, y: WALL.h - (y + h) / SX_PER_INCH, w: w / SX_PER_INCH, h: h / SX_PER_INCH };
}

/** The n-th gallery piece's outer rect, back to front. */
const pieceRect = (page: Page, n = 0): Promise<Drawn> => drawnRect(items(page).nth(n).locator('[data-part="moulding"]'));

test('the horizontal reference changes the number, not the piece', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);
  const placed = { x: 40, y: 30, w: 16, h: 20 };
  expect(await pieceRect(page)).toEqual(placed);

  // Left edge by default, and the selector says so.
  await expect(across(panel).getByRole('radio')).toHaveText(['Left', 'Center', 'Right']);
  await expect(choice(panel, LEFT)).toBeChecked();
  await expect(field(panel, LEFT)).toHaveValue('40"');
  await expect(field(panel, RIGHT)).toHaveCount(0);

  // Right: 144 − 40 − 16.
  await choice(panel, RIGHT).click();
  await expect(choice(panel, RIGHT)).toBeChecked();
  await expect(field(panel, RIGHT)).toHaveValue('88"');
  await expect(field(panel, LEFT)).toHaveCount(0);
  expect(await pieceRect(page)).toEqual(placed);

  // Center: 40 + 16 / 2.
  await choice(panel, CENTER_X).click();
  await expect(field(panel, CENTER_X)).toHaveValue('48"');
  expect(await pieceRect(page)).toEqual(placed);

  // The vertical row was not touched by any of it.
  await expect(choice(panel, BOTTOM)).toBeChecked();
  await expect(field(panel, BOTTOM)).toHaveValue('30"');
  expect(errors).toEqual([]);
});

test('typing a distance from the right wall puts the right edge there', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);

  await choice(panel, RIGHT).click();
  await type(field(panel, RIGHT), '10');
  await expect(field(panel, RIGHT)).toHaveValue('10"');
  // Right edge 10" from the right wall: left edge at 144 − 10 − 16.
  expect(await pieceRect(page)).toEqual({ x: 118, y: 30, w: 16, h: 20 });
  await choice(panel, LEFT).click();
  await expect(field(panel, LEFT)).toHaveValue('118"');

  // Typing a center puts the middle there.
  await choice(panel, CENTER_X).click();
  await type(field(panel, CENTER_X), '72');
  expect(await pieceRect(page)).toEqual({ x: 64, y: 30, w: 16, h: 20 });

  // A piece may still hang past the corner, whichever way it is measured.
  await choice(panel, RIGHT).click();
  await type(field(panel, RIGHT), '-2');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(await pieceRect(page)).toEqual({ x: 130, y: 30, w: 16, h: 20 });
});

test('the vertical reference reads from the floor, the ceiling or to the center', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);
  const placed = { x: 40, y: 30, w: 16, h: 20 };

  await expect(up(panel).getByRole('radio')).toHaveText(['Bottom', 'Center', 'Top']);
  await expect(field(panel, BOTTOM)).toHaveValue('30"');

  // Top: 96 − 30 − 20.
  await choice(panel, TOP).click();
  await expect(field(panel, TOP)).toHaveValue('46"');
  expect(await pieceRect(page)).toEqual(placed);

  // Center: 30 + 20 / 2.
  await choice(panel, CENTER_Y).click();
  await expect(field(panel, CENTER_Y)).toHaveValue('40"');
  expect(await pieceRect(page)).toEqual(placed);

  // Top edge 12" below the ceiling: bottom edge at 96 − 12 − 20.
  await choice(panel, TOP).click();
  await type(field(panel, TOP), '12');
  expect(await pieceRect(page)).toEqual({ x: 40, y: 64, w: 16, h: 20 });
  await choice(panel, BOTTOM).click();
  await expect(field(panel, BOTTOM)).toHaveValue('64"');
  await choice(panel, CENTER_Y).click();
  await type(field(panel, CENTER_Y), '57');
  expect(await pieceRect(page)).toEqual({ x: 40, y: 47, w: 16, h: 20 });
});

test('the choice is per object and survives a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 60, 40);

  // Frame 2 from the right and from the ceiling; Frame 1 left as it was.
  await choice(panel, RIGHT).click();
  await choice(panel, TOP).click();
  await expect(field(panel, RIGHT)).toHaveValue('68"');
  await expect(field(panel, TOP)).toHaveValue('36"');
  await page.mouse.move(0, 0);
  // The segments fade between states; the picture is of where they end up.
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await screenshot(page, 'position-fields.png');

  await layers(page).getByRole('button', { name: 'Frame 1' }).click();
  await expect(panel.getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(choice(panel, LEFT)).toBeChecked();
  await expect(choice(panel, BOTTOM)).toBeChecked();
  await expect(field(panel, LEFT)).toHaveValue('20"');
  await expect(field(panel, BOTTOM)).toHaveValue('30"');

  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(2);
  await layers(page).getByRole('button', { name: 'Frame 2' }).click();
  await expect(choice(panel, RIGHT)).toBeChecked();
  await expect(choice(panel, TOP)).toBeChecked();
  await expect(field(panel, RIGHT)).toHaveValue('68"');
  await expect(field(panel, TOP)).toHaveValue('36"');
  await layers(page).getByRole('button', { name: 'Frame 1' }).click();
  await expect(field(panel, LEFT)).toHaveValue('20"');
  await expect(field(panel, BOTTOM)).toHaveValue('30"');

  // A copy is measured the way its original is.
  await layers(page).getByRole('button', { name: 'Frame 2' }).click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(items(page)).toHaveCount(3);
  await expect(panel.getByRole('heading', { name: 'Frame 3' })).toBeVisible();
  await expect(choice(panel, RIGHT)).toBeChecked();
  await expect(choice(panel, TOP)).toBeChecked();
  expect(errors).toEqual([]);
});

test('one undo reverts a reference change, and undoing a typed move puts the piece back', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);

  await choice(panel, RIGHT).click();
  await expect(field(panel, RIGHT)).toHaveValue('88"');
  await undo(page).click();
  await expect(choice(panel, LEFT)).toBeChecked();
  await expect(field(panel, LEFT)).toHaveValue('40"');
  expect(await pieceRect(page)).toEqual({ x: 40, y: 30, w: 16, h: 20 });

  // A typed move in another reference is one step too; undoing it keeps the reference.
  await choice(panel, RIGHT).click();
  await type(field(panel, RIGHT), '10');
  expect(await pieceRect(page)).toEqual({ x: 118, y: 30, w: 16, h: 20 });
  await undo(page).click();
  await expect(choice(panel, RIGHT)).toBeChecked();
  await expect(field(panel, RIGHT)).toHaveValue('88"');
  expect(await pieceRect(page)).toEqual({ x: 40, y: 30, w: 16, h: 20 });
  await undo(page).click();
  await expect(choice(panel, LEFT)).toBeChecked();
});

test('a switch plate reads by its bottom edge until it is switched to its center', async ({ page }) => {
  await openPlanner(page);
  // A wall feature's position is typed in Edit wall; the step shows the selected feature's fields.
  const panel = await openEditWall(page);
  await library(page).locator('[data-feature="switch-single"]').click();
  await expect(field(panel, 'Name')).toHaveValue('Single switch');

  // 2 3/4" × 4 1/2", put at the middle of the wall with its center 48" up.
  await expect(choice(panel, LEFT)).toBeChecked();
  await expect(choice(panel, BOTTOM)).toBeChecked();
  await expect(field(panel, LEFT)).toHaveValue('70 5/8"');
  await expect(field(panel, BOTTOM)).toHaveValue('45 3/4"');

  const body = page.locator('svg [data-kind="fixture"] [data-part="body"]');
  const placed = await drawnRect(body);
  expect(placed).toEqual({ x: 70.625, y: 45.75, w: 2.75, h: 4.5 });
  await choice(panel, CENTER_X).click();
  await choice(panel, CENTER_Y).click();
  await expect(field(panel, CENTER_X)).toHaveValue('72"');
  await expect(field(panel, CENTER_Y)).toHaveValue('48"');
  expect(await drawnRect(body)).toEqual(placed);

  // Typed by its center, it goes where a tape measure to the middle of the plate says.
  await type(field(panel, CENTER_X), '56');
  await type(field(panel, CENTER_Y), '44');
  expect(await drawnRect(body)).toEqual({ x: 54.625, y: 41.75, w: 2.75, h: 4.5 });
  // A fixture stays on the wall's side of the corner.
  await type(field(panel, CENTER_X), '-4');
  await expect(panel.getByRole('alert')).toHaveText('Enter a value that is not negative');
  await field(panel, CENTER_X).press('Escape');
  await expect(field(panel, CENTER_X)).toHaveValue('56"');
});

test('a door has only the horizontal row; a window reads its sill as its bottom edge', async ({ page }) => {
  await openPlanner(page);
  const panel = await openEditWall(page);
  const hint = panel.getByText('Measured to the opening, not the casing.');

  await library(page).locator('[data-feature="door"]').click();
  await expect(field(panel, 'Name')).toHaveValue('Door');
  await expect(across(panel)).toBeVisible();
  await expect(up(panel)).toHaveCount(0);
  await expect(field(panel, BOTTOM)).toHaveCount(0);
  await expect(hint).toBeVisible();
  // The casing is 4" from the corner and 3 1/2" wide: the opening starts at 7 1/2" and is 36" wide.
  await expect(field(panel, LEFT)).toHaveValue('7 1/2"');
  await choice(panel, RIGHT).click();
  await expect(field(panel, RIGHT)).toHaveValue('100 1/2"');
  await choice(panel, CENTER_X).click();
  await expect(field(panel, CENTER_X)).toHaveValue('25 1/2"');
  const opening = page.locator('svg [data-type="door"] [data-part="opening"]');
  expect(await drawnRect(opening)).toEqual({ x: 7.5, y: 0, w: 36, h: 80 });
  await choice(panel, RIGHT).click();
  await type(field(panel, RIGHT), '20');
  expect(await drawnRect(opening)).toEqual({ x: 88, y: 0, w: 36, h: 80 });

  await library(page).locator('[data-feature="window"]').click();
  await expect(field(panel, 'Name')).toHaveValue('Window');
  await expect(hint).toBeVisible();
  await expect(choice(panel, BOTTOM)).toBeChecked();
  const pane = page.locator('svg [data-type="window"] [data-part="opening"]');
  const sill = (await drawnRect(pane)).y;
  await expect(field(panel, BOTTOM)).toHaveValue(`${sill}"`);
  await expect(up(panel).getByRole('radio')).toHaveText(['Bottom', 'Center', 'Top']);
  const { h } = await drawnRect(pane);
  await choice(panel, TOP).click();
  await expect(field(panel, TOP)).toHaveValue(`${WALL.h - sill - h}"`);
  await type(field(panel, TOP), '10');
  expect((await drawnRect(pane)).y).toBe(WALL.h - 10 - h);
  await choice(panel, BOTTOM).click();
  await expect(field(panel, BOTTOM)).toHaveValue(`${WALL.h - 10 - h}"`);
});

test('the center of an odd size is shown to the sixteenth, and typing it back moves nothing', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);
  await panel.getByRole('checkbox', { name: 'Use a mat' }).uncheck();
  await type(field(panel, 'Width'), '5 1/16');
  await expect(field(panel, 'Width')).toHaveValue('5 1/16"');
  const placed = { x: 40, y: 30, w: 5.0625, h: 20 };
  expect(await pieceRect(page)).toEqual(placed);

  // The true center is 42 17/32": shown rounded down to the sixteenth, toward the left edge.
  await choice(panel, CENTER_X).click();
  await expect(field(panel, CENTER_X)).toHaveValue('42 1/2"');
  await type(field(panel, CENTER_X), '42 1/2');
  await expect(field(panel, CENTER_X)).toHaveValue('42 1/2"');
  expect(await pieceRect(page)).toEqual(placed);

  // Moved away and typed back, it returns to exactly where it was.
  await type(field(panel, CENTER_X), '60');
  await expect(field(panel, CENTER_X)).toHaveValue('60"');
  await type(field(panel, CENTER_X), '42.5');
  expect(await pieceRect(page)).toEqual(placed);
  await choice(panel, LEFT).click();
  await expect(field(panel, LEFT)).toHaveValue('40"');
});

test('a locked piece can change its reference, but its distance cannot be typed', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);
  await panel.getByRole('checkbox', { name: 'Locked' }).check();
  await expect(field(panel, LEFT)).toBeDisabled();
  await expect(field(panel, BOTTOM)).toBeDisabled();

  await choice(panel, RIGHT).click();
  await choice(panel, TOP).click();
  await expect(field(panel, RIGHT)).toHaveValue('88"');
  await expect(field(panel, TOP)).toHaveValue('46"');
  await expect(field(panel, RIGHT)).toBeDisabled();
  await expect(field(panel, TOP)).toBeDisabled();
  expect(await pieceRect(page)).toEqual({ x: 40, y: 30, w: 16, h: 20 });

  await panel.getByRole('checkbox', { name: 'Locked' }).uncheck();
  await expect(field(panel, RIGHT)).toBeEnabled();
  await expect(choice(panel, RIGHT)).toBeChecked();
});

test('a multi-selection says which edges its position lines are', async ({ page }) => {
  await openPlanner(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 60, 40);
  // Out of the text field, so the shortcut selects pieces and not text.
  await inspector(page).getByRole('heading', { name: 'Frame 2' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  const summary = inspector(page).getByTestId('selection-summary');
  await expect(summary.getByRole('heading')).toHaveText('2 pieces selected');
  await expect(summary.locator('dt')).toHaveText(['Size', LEFT, BOTTOM]);
  await expect(summary.locator('dd')).toHaveText(['56" × 30"', '20"', '30"']);
  await expect(summary.getByRole('radio')).toHaveCount(0);
});

test('the inspector fits its 260px column with every reference chosen', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);
  await addFrame(page, 40, 30);
  for (const [x, y] of [[LEFT, BOTTOM], [CENTER_X, CENTER_Y], [RIGHT, TOP]] as const) {
    await choice(panel, x).click();
    await choice(panel, y).click();
    await type(field(panel, x), '118 3/16');
    await expect(field(panel, x)).toHaveValue('118 3/16"');
    // Nothing spills sideways, no segment's word is cut short, and the whole value shows in its box.
    const fit = await panel.getByTestId('position-fields').evaluate((el) => {
      const column = el.closest('aside') ?? el;
      const clipped = (node: Element): boolean => node.scrollWidth > node.clientWidth;
      return {
        columnWidth: column.getBoundingClientRect().width,
        spills: column.scrollWidth > column.clientWidth,
        segments: [...el.querySelectorAll('[role="radio"]')].filter(clipped).length,
        inputs: [...el.querySelectorAll('input')].filter(clipped).length,
        oneLineLabels: [...el.querySelectorAll('label')].every((label) => label.getBoundingClientRect().height < 20),
      };
    });
    expect(fit).toEqual({ columnWidth: 260, spills: false, segments: 0, inputs: 0, oneLineLabels: true });
  }
});
