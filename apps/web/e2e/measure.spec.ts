import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall, pressAndDrag, screenshot, seedWall, type ScreenPoint, type SeedFrame, showAnySizes } from './helpers';

/**
 * Hover-to-measure (G9): with something selected, hovering another object shows the
 * distance between the two in place of the selected object's four gap readouts.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const readouts = (page: Page): Locator => page.locator('svg [data-readout]');
const measure = (page: Page): Locator => page.locator('svg [data-part="measure"]');
const lines = (page: Page): Locator => page.locator('svg [data-measure]');
const line = (page: Page, axis: 'x' | 'y'): Locator => page.locator(`svg [data-measure="${axis}"]`);
const target = (page: Page): Locator => page.locator('svg [data-part="measure-target"]');
const movingLayer = (page: Page): Locator => page.locator('svg [data-layer="moving"] [data-kind="item"]');

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

const hover = async (page: Page, xIn: number, yIn: number): Promise<void> => {
  const at = await wallPoint(page, xIn, yIn);
  await page.mouse.move(at.x, at.y, { steps: 3 });
};

const click = async (page: Page, xIn: number, yIn: number, modifiers: Array<'Shift'> = []): Promise<void> => {
  const at = await wallPoint(page, xIn, yIn);
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.click(at.x, at.y);
  for (const key of modifiers) await page.keyboard.up(key);
};

/**
 * The wall these tests measure on, in inches from the left corner and the floor:
 * - a door whose opening is x 8..44, floor to 80" (its casing reaches 47 1/2");
 * - a switch, x 52..54 3/4, y 46..50 1/2;
 * - A (seed-1) x 64..80, y 40..60;
 * - B (seed-2) x 90..98, y 44..54: beside A, 10" to its right;
 * - C (seed-3) x 104..112, y 70..80: up and to the right of both;
 * - D (seed-4) x 120..130, y 10..20 and E (seed-5) x 125..135, y 15..25, which overlap.
 */
const FRAMES: SeedFrame[] = [
  { x: 64, y: 40, w: 16, h: 20 },
  { x: 90, y: 44, w: 8, h: 10 },
  { x: 104, y: 70, w: 8, h: 10 },
  { x: 120, y: 10, w: 10, h: 10 },
  { x: 125, y: 15, w: 10, h: 10 },
];

async function openWall(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  for (const feature of ['door', 'switch-single']) await library(page).locator(`[data-feature="${feature}"]`).click();
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await seedWall(page, FRAMES, { doorX: 8, presets: { 'switch-single': { x: 52, y: 46 } } });
  await page.reload();
  await expect(items(page)).toHaveCount(FRAMES.length);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

test('with a frame selected, hovering the frame beside it shows the one gap between them in place of the four readouts', async ({ page }) => {
  const errors = await openWall(page);
  await click(page, 72, 50);
  await expect(outlines(page)).toHaveCount(1);
  await expect(readouts(page)).toHaveCount(4);
  await expect(measure(page)).toHaveCount(0);

  // B is 10" to the right of A: 90 - 80.
  await hover(page, 94, 49);
  await expect(lines(page)).toHaveCount(1);
  await expect(line(page, 'x').locator('text')).toHaveText('10"');
  await expect(measure(page)).toHaveAttribute('data-to', 'seed-2');
  await expect(measure(page)).toHaveAttribute('data-to-kind', 'piece');
  await expect(target(page)).toHaveCount(1);
  await expect(readouts(page)).toHaveCount(0);
  // Hovering selects nothing.
  await expect(outlines(page)).toHaveCount(1);

  // Off it, onto empty wall: the four readouts are back.
  await hover(page, 90, 88);
  await expect(measure(page)).toHaveCount(0);
  await expect(readouts(page)).toHaveCount(4);
  // The selected frame itself measures nothing.
  await hover(page, 70, 45);
  await expect(measure(page)).toHaveCount(0);
  await expect(readouts(page)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('a diagonal neighbour shows the gap across and the gap up, each with its extension line', async ({ page }) => {
  const errors = await openWall(page);
  await click(page, 72, 50);
  // C starts 24" right of A's right edge (104 - 80) and 10" above its top (70 - 60).
  await hover(page, 108, 75);
  await expect(lines(page)).toHaveCount(2);
  await expect(line(page, 'x').locator('text')).toHaveText('24"');
  await expect(line(page, 'y').locator('text')).toHaveText('10"');
  await expect(page.locator('svg [data-part="measure-extension"]')).toHaveCount(2);
  await expect(readouts(page)).toHaveCount(0);
  await screenshot(page, 'hover-measure.png');
  expect(errors).toEqual([]);
});

test('hovering a switch measures to the switch, and hovering a door measures to its opening', async ({ page }) => {
  const errors = await openWall(page);
  await click(page, 72, 50);

  // The switch's right edge is at 54 3/4": 9 1/4" from A's left edge at 64".
  await hover(page, 53.4, 48);
  await expect(lines(page)).toHaveCount(1);
  await expect(line(page, 'x').locator('text')).toHaveText('9 1/4"');
  await expect(measure(page)).toHaveAttribute('data-to-kind', 'feature');

  // The door's opening ends at 44" (its casing at 47 1/2"): 20" from A.
  await hover(page, 26, 30);
  await expect(lines(page)).toHaveCount(1);
  await expect(line(page, 'x').locator('text')).toHaveText('20"');
  await expect(measure(page)).toHaveAttribute('data-to-kind', 'feature');

  // A wall feature selected in planning measures to a hovered piece as well: the switch to A.
  await click(page, 53.4, 48);
  await expect(readouts(page)).toHaveCount(0);
  await hover(page, 72, 50);
  await expect(line(page, 'x').locator('text')).toHaveText('9 1/4"');
  await expect(measure(page)).toHaveAttribute('data-to', 'seed-1');
  expect(errors).toEqual([]);
});

test('nothing is measured during a drag, and nothing with nothing selected', async ({ page }) => {
  const errors = await openWall(page);
  // Nothing selected: hovering shows nothing.
  await hover(page, 94, 49);
  await expect(measure(page)).toHaveCount(0);
  await expect(target(page)).toHaveCount(0);

  // A dragged across B: the drag's own readouts show, and no hover measurement.
  await click(page, 72, 50);
  await hover(page, 94, 49);
  await expect(lines(page)).toHaveCount(1);
  await pressAndDrag(page, await wallPoint(page, 72, 50), await wallPoint(page, 94, 49));
  await expect(movingLayer(page)).toHaveCount(1);
  await expect(measure(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(movingLayer(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a multi-selection measures from its bounding box, and two pieces that overlap say so', async ({ page }) => {
  const errors = await openWall(page);
  // A and B together span x 64..98, y 40..60. C is 6" to the right (104 - 98) and 10" up (70 - 60).
  await click(page, 72, 50);
  await click(page, 94, 49, ['Shift']);
  await expect(outlines(page)).toHaveCount(2);
  await hover(page, 108, 75);
  await expect(lines(page)).toHaveCount(2);
  await expect(line(page, 'x').locator('text')).toHaveText('6"');
  await expect(line(page, 'y').locator('text')).toHaveText('10"');
  // One of the selection is not measured to.
  await hover(page, 94, 49);
  await expect(measure(page)).toHaveCount(0);

  // D and E overlap: no line, and a tag that says so.
  await click(page, 122, 12);
  await expect(outlines(page)).toHaveCount(1);
  await hover(page, 133, 23);
  await expect(page.locator('svg [data-part="measure-overlap"] text')).toHaveText('Overlapping');
  await expect(lines(page)).toHaveCount(0);
  await expect(readouts(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});
