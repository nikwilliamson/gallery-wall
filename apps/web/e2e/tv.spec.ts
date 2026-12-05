import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sx } from '@salon/geometry';
import { formatDocLength, formatDocSize } from '../src/doc/display';
import { DEFAULT_TV_BEZEL, diagonalFromOuter, TV_PRESETS, tvOuterSize, tvPresetFor, tvScreenSize } from '../src/doc/tv';
import { arrangeIn, canvasSettled, clearSavedWalls, gotoBlankWall, showAnySizes } from './helpers';

/** Each test starts with no saved walls. */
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
/** The sizes everything here is checked against come from the same arithmetic the app uses. */
const OUTER = Object.fromEntries(TV_PRESETS.map((d) => [d, tvOuterSize(d, DEFAULT_TV_BEZEL)])) as Record<number, { w: number; h: number }>;
const len = (n: number): string => formatDocLength(sx(n), 'imperial');
const size = (s: { w: number; h: number }): string => formatDocSize(sx(s.w), sx(s.h), 'imperial');

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const tv = (page: Page): Locator => page.locator('svg [data-type="tv"]');
const marker = (page: Page): Locator => page.locator('svg [data-part="tv-utility"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const piece = (page: Page, id: string): Locator => library(page).locator(`[data-piece="${id}"]`);
const preset = (page: Page): Locator => inspector(page).getByRole('combobox', { name: 'Size preset' });
const screenLine = (page: Page): Locator => inspector(page).getByTestId('tv-screen');
const warnings = (page: Page): Locator => inspector(page).getByRole('list', { name: 'Collisions' });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const behind = (page: Page, name: string): Locator =>
  inspector(page).getByRole('radiogroup', { name: 'Outlet or cable box behind it' }).getByRole('radio', { name, exact: true });

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

/** `95 7/8"` as 95.875. */
function inchesOf(text: string): number {
  const match = /^(-)?(?:(\d+)(?: |$|"))?(?:(\d+)\/(\d+))?"?$/.exec(text.trim());
  if (match === null) throw new Error(`not a length in inches: ${text}`);
  const value = Number(match[2] ?? 0) + (match[3] === undefined ? 0 : Number(match[3]) / Number(match[4]));
  return match[1] === undefined ? value : -value;
}

const inchesIn = async (target: Locator): Promise<number> => inchesOf(await target.inputValue());

/** The screen point of a wall position given in inches from the left corner and from the floor. */
async function wallPoint(page: Page, xIn: number, yIn: number): Promise<{ x: number; y: number }> {
  const wall = await box(wallRect(page));
  const pxPerInch = wall.width / WALL.w;
  return { x: wall.x + xIn * pxPerInch, y: wall.y + (WALL.h - yIn) * pxPerInch };
}

async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const b = await box(locator);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Presses on `from` and moves to `to` in steps, leaving the button down. */
async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
}

/** Drags a resize handle by the given inches (right and up are positive), leaving the button down. */
async function dragHandle(page: Page, name: string, dxIn: number, dyIn: number): Promise<void> {
  const from = await centre(page.locator(`svg [data-handle="${name}"]`));
  const wall = await box(wallRect(page));
  const pxPerInch = wall.width / WALL.w;
  await dragTo(page, from, { x: from.x + dxIn * pxPerInch, y: from.y - dyIn * pxPerInch });
}

/** A new blank wall with onboarding skipped: the plain planner, 144" x 96". */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  await showAnySizes(page);
  return errors;
}

/** Clicks a TV preset in the library: the TV lands on the centerline, selected. */
async function addTv(page: Page, diagonal = 65): Promise<void> {
  await piece(page, `tv:${diagonal}`).click();
  await expect(tv(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'TV 1' })).toBeVisible();
}

/** Adds a library piece with its left/bottom corner at the given inches. It ends up selected. */
async function addPiece(page: Page, pieceId: string, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await piece(page, pieceId).click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
  await expect(fromFloor(page)).toHaveValue(len(yIn * SX));
}

/** Measures the selected piece to its centre, both ways, and returns the two fields. */
async function measureToCentre(page: Page): Promise<{ x: Locator; y: Locator }> {
  const panel = inspector(page);
  await panel.getByRole('radiogroup', { name: 'Measure across to' }).getByRole('radio', { name: 'Center, from left wall' }).click();
  await panel.getByRole('radiogroup', { name: 'Measure up to' }).getByRole('radio', { name: 'Center, from floor' }).click();
  return { x: field(panel, 'Center, from left wall'), y: field(panel, 'Center, from floor') };
}

test('the library lists the six TV presets with their outer sizes, and clicking 65" adds a TV at that size', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);

  const entries = library(page).getByRole('list', { name: 'TV sizes' }).getByRole('button');
  await expect(entries).toHaveCount(6);
  for (const d of TV_PRESETS) {
    await expect(piece(page, `tv:${d}`)).toContainText(`${d}"`);
    await expect(piece(page, `tv:${d}`).locator('[data-part="size"]')).toHaveText(size(OUTER[d] ?? { w: 0, h: 0 }));
  }
  // Turning the library to landscape does nothing to a TV.
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await expect(piece(page, 'tv:65').locator('[data-part="size"]')).toHaveText('57 5/8" × 32 7/8"');

  await addTv(page, 65);
  await expect(tv(page)).toHaveAttribute('data-kind', 'item');
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  await expect(layers(page).getByRole('button', { name: 'TV 1' })).toHaveAttribute('aria-pressed', 'true');

  // 65" at 16:9 is a 56 5/8" x 31 7/8" screen; with 1/2" of bezel all round, 57 5/8" x 32 7/8".
  const outer = tvOuterSize(65, DEFAULT_TV_BEZEL);
  const screen = tvScreenSize(65);
  await expect(field(panel, 'Width')).toHaveValue(len(outer.w));
  await expect(field(panel, 'Height')).toHaveValue(len(outer.h));
  await expect(field(panel, 'Width')).toHaveValue('57 5/8"');
  await expect(field(panel, 'Height')).toHaveValue('32 7/8"');
  await expect(screenLine(page)).toHaveText(`Screen: ${size(screen)}`);
  await expect(screenLine(page)).toHaveText('Screen: 56 5/8" × 31 7/8"');
  await expect(preset(page)).toHaveValue('65');
  await expect(field(panel, 'Diagonal')).toHaveValue('65"');
  await expect(field(panel, 'Bezel')).toHaveValue('1/2"');
  await expect(panel.getByRole('radio', { name: 'Flat' })).toBeChecked();
  await expect(behind(page, 'None')).toBeChecked();
  // Unlocked, like everything else.
  await expect(panel.getByRole('checkbox', { name: 'Locked' })).not.toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Already on the wall' })).not.toBeChecked();

  // Drawn as a screen inside a bezel, with its label; nothing behind it yet.
  await expect(tv(page).locator('[data-part="bezel"]')).toHaveAttribute('width', String(outer.w));
  await expect(tv(page).locator('[data-part="screen"]')).toHaveAttribute('width', String(screen.w));
  await expect(tv(page).locator('[data-part="screen"]')).toHaveAttribute('height', String(screen.h));
  await expect(tv(page).locator('[data-part="label"]')).toHaveText('TV 1');
  await expect(marker(page)).toHaveCount(0);

  // A tilt mount looks the same on the wall: only the inspector says so.
  await expect(panel.getByTestId('tv-mount-tag')).toHaveCount(0);
  await panel.getByRole('radio', { name: 'Tilt' }).click();
  await expect(panel.getByTestId('tv-mount-tag')).toHaveText('tilt');
  expect(errors).toEqual([]);
});

test('choosing the 55" preset, or typing a diagonal, resizes the TV about its centre', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  const at = await measureToCentre(page);
  const before = { x: await inchesIn(at.x), y: await inchesIn(at.y) };

  await preset(page).selectOption('55');
  const outer = tvOuterSize(55, DEFAULT_TV_BEZEL);
  await expect(field(panel, 'Width')).toHaveValue(len(outer.w));
  await expect(field(panel, 'Height')).toHaveValue(len(outer.h));
  await expect(field(panel, 'Diagonal')).toHaveValue('55"');
  await expect(screenLine(page)).toHaveText(`Screen: ${size(tvScreenSize(55))}`);
  expect(Math.abs((await inchesIn(at.x)) - before.x)).toBeLessThanOrEqual(1 / 16);
  expect(Math.abs((await inchesIn(at.y)) - before.y)).toBeLessThanOrEqual(1 / 16);
  // The corner is on the 1/8" grid.
  await panel.getByRole('radiogroup', { name: 'Measure across to' }).getByRole('radio', { name: 'Left edge, from left wall' }).click();
  expect(Number.isInteger((await inchesIn(fromLeft(page))) * 8)).toBe(true);
  await panel.getByRole('radiogroup', { name: 'Measure across to' }).getByRole('radio', { name: 'Center, from left wall' }).click();

  // A diagonal that is no preset reads Custom, and still keeps the centre and the bezel.
  await type(field(panel, 'Diagonal'), '60.5');
  await expect(field(panel, 'Diagonal')).toHaveValue('60.5"');
  await expect(preset(page)).toHaveValue('custom');
  await expect(field(panel, 'Width')).toHaveValue(len(tvOuterSize(60.5, DEFAULT_TV_BEZEL).w));
  await expect(field(panel, 'Bezel')).toHaveValue('1/2"');
  expect(Math.abs((await inchesIn(at.x)) - before.x)).toBeLessThanOrEqual(1 / 16);
  expect(Math.abs((await inchesIn(at.y)) - before.y)).toBeLessThanOrEqual(1 / 16);

  // A diagonal has to be a size a TV comes in.
  await type(field(panel, 'Diagonal'), '0');
  await expect(panel.getByRole('alert')).toHaveText('Enter a diagonal greater than zero');
  await type(field(panel, 'Diagonal'), '151');
  await expect(panel.getByRole('alert')).toHaveText('A TV can\'t be bigger than 150"');
  await type(field(panel, 'Diagonal'), 'huge');
  await expect(panel.getByRole('alert')).toHaveText('Enter a diagonal in inches, like 65');
  await field(panel, 'Diagonal').press('Escape');
  await expect(field(panel, 'Diagonal')).toHaveValue('60.5"');

  // Typing a preset's diagonal is the preset.
  await type(field(panel, 'Diagonal'), '75');
  await expect(preset(page)).toHaveValue('75');
  expect(errors).toEqual([]);
});

test('a new bezel changes the outer size about the centre and leaves the screen', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  const at = await measureToCentre(page);
  const before = { x: await inchesIn(at.x), y: await inchesIn(at.y) };
  const screenText = `Screen: ${size(tvScreenSize(65))}`;
  await expect(screenLine(page)).toHaveText(screenText);

  await type(field(panel, 'Bezel'), '1 1/4');
  const outer = tvOuterSize(65, sx(20));
  await expect(field(panel, 'Bezel')).toHaveValue('1 1/4"');
  await expect(field(panel, 'Width')).toHaveValue(len(outer.w));
  await expect(field(panel, 'Height')).toHaveValue(len(outer.h));
  await expect(field(panel, 'Width')).not.toHaveValue(len(OUTER[65]?.w ?? 0));
  await expect(screenLine(page)).toHaveText(screenText);
  await expect(field(panel, 'Diagonal')).toHaveValue('65"');
  await expect(preset(page)).toHaveValue('65');
  await expect(tv(page).locator('[data-part="screen"]')).toHaveAttribute('width', String(tvScreenSize(65).w));
  expect(Math.abs((await inchesIn(at.x)) - before.x)).toBeLessThanOrEqual(1 / 16);
  expect(Math.abs((await inchesIn(at.y)) - before.y)).toBeLessThanOrEqual(1 / 16);

  // No bezel at all is fine; a negative one is not.
  await type(field(panel, 'Bezel'), '0');
  await expect(field(panel, 'Width')).toHaveValue(len(tvScreenSize(65).w));
  await expect(screenLine(page)).toHaveText(screenText);
  await type(field(panel, 'Bezel'), '-1');
  await expect(panel.getByRole('alert')).toBeVisible();
  await field(panel, 'Bezel').press('Escape');

  // A width the bezel leaves no screen in is refused.
  await type(field(panel, 'Bezel'), '2');
  await type(field(panel, 'Width'), '4');
  await expect(panel.getByRole('alert')).toHaveText('The bezel leaves no screen at that size');
  expect(errors).toEqual([]);
});

test('a corner handle keeps the screen 16:9, snaps to a preset and names it, and Shift releases the proportions', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  const bezel = DEFAULT_TV_BEZEL / SX;
  const read = async (): Promise<{ w: number; h: number }> => ({ w: await inchesIn(field(panel, 'Width')), h: await inchesIn(field(panel, 'Height')) });

  // Pulled in by 14" across and 8" down: about a 47" TV, no preset.
  await dragHandle(page, 'ne', -14, -8);
  await page.mouse.up();
  await expect(field(panel, 'Width')).not.toHaveValue(len(OUTER[65]?.w ?? 0));
  const smaller = await read();
  expect(smaller.w).toBeLessThan(50);
  // The screen (the outline less the bezel, which did not scale) is still 16:9.
  expect(Math.abs(smaller.w - 2 * bezel - ((smaller.h - 2 * bezel) * 16) / 9)).toBeLessThanOrEqual(1 / 8);
  const landed = tvPresetFor(smaller.w * SX, smaller.h * SX, DEFAULT_TV_BEZEL);
  await expect(preset(page)).toHaveValue(landed === null ? 'custom' : String(landed));
  await expect(field(panel, 'Diagonal')).toHaveValue(`${diagonalFromOuter(smaller.w * SX, smaller.h * SX, DEFAULT_TV_BEZEL)}"`);
  await expect(field(panel, 'Bezel')).toHaveValue('1/2"');

  // Dragged to within a few pixels of the 55": it snaps there, and the tag says so.
  const target = tvOuterSize(55, DEFAULT_TV_BEZEL);
  await dragHandle(page, 'ne', target.w / SX - smaller.w + 0.3, target.h / SX - smaller.h + 0.3);
  await expect(page.locator('svg [data-part="size-tag"]')).toHaveText('55"');
  await page.mouse.up();
  await expect(preset(page)).toHaveValue('55');
  await expect(field(panel, 'Diagonal')).toHaveValue('55"');
  await expect(field(panel, 'Width')).toHaveValue(len(target.w));
  await expect(field(panel, 'Height')).toHaveValue(len(target.h));

  // With Shift the corner changes each side on its own: wider, no taller, and no preset any more.
  await page.keyboard.down('Shift');
  await dragHandle(page, 'ne', 6, 0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  // (The 55" is an odd number of sixteenths tall, so its top edge may step onto the 1/8" grid.)
  const wider = await read();
  expect(Math.abs(wider.h - target.h / SX)).toBeLessThanOrEqual(1 / 16);
  expect(wider.w).toBeGreaterThan(target.w / SX + 5);
  await expect(preset(page)).toHaveValue('custom');
  await expect(field(panel, 'Diagonal')).toHaveValue(`${diagonalFromOuter(wider.w * SX, wider.h * SX, DEFAULT_TV_BEZEL)}"`);
  expect(errors).toEqual([]);
});

test('a TV can’t be rotated', async ({ page }) => {
  const errors = await openPlanner(page);
  await addTv(page, 55);
  const rotate = inspector(page).getByRole('button', { name: 'Rotate 90°' });
  await expect(rotate).toBeDisabled();
  await expect(rotate).toHaveAttribute('title', 'TVs stay landscape');
  // The R key leaves it alone too.
  await page.keyboard.press('r');
  await expect(tv(page)).toHaveAttribute('data-rotation', '0');
  await expect(field(inspector(page), 'Width')).toHaveValue(len(OUTER[55]?.w ?? 0));

  // A frame beside it still turns.
  await piece(page, 'frame:8x10').click();
  await expect(inspector(page).getByRole('button', { name: 'Rotate 90°' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('an outlet or a cable box behind the TV is marked at its place, and has to stay behind the TV', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  const left = field(panel, 'From left');
  const bottom = field(panel, 'From bottom');
  await expect(left).toHaveCount(0);

  await behind(page, 'Outlet').click();
  await expect(marker(page)).toHaveCount(1);
  await expect(marker(page)).toHaveAttribute('data-utility', 'outlet');
  // A 2 3/4" x 4 1/2" plate, centred across the TV in its lower half.
  await expect(marker(page)).toHaveAttribute('width', '44');
  await expect(marker(page)).toHaveAttribute('height', '72');
  await expect(left).toHaveValue('27 1/2"');
  await expect(bottom).toHaveValue('6"');
  await expect(panel.getByTestId('tv-utility-size')).toContainText('2 3/4" × 4 1/2"');

  // Measured from the TV's own left and bottom edges.
  const tvBox = await box(tv(page).locator('[data-part="bezel"]'));
  const pxPerInch = tvBox.width / ((OUTER[65]?.w ?? 1) / SX);
  await type(left, '10');
  await type(bottom, '20');
  const drawn = await box(marker(page));
  expect(Math.abs(drawn.x - (tvBox.x + 10 * pxPerInch))).toBeLessThanOrEqual(1.5);
  expect(Math.abs(drawn.y + drawn.height - (tvBox.y + tvBox.height - 20 * pxPerInch))).toBeLessThanOrEqual(1.5);

  // Past the TV's right edge, or its top: refused, with the reason.
  await type(left, '56');
  await expect(panel.getByRole('alert')).toHaveText('Outlet (2 3/4" × 4 1/2") has to stay behind the TV (57 5/8" × 32 7/8")');
  await left.press('Escape');
  await expect(left).toHaveValue('10"');
  await type(bottom, '30');
  await expect(panel.getByRole('alert')).toHaveText('Outlet (2 3/4" × 4 1/2") has to stay behind the TV (57 5/8" × 32 7/8")');
  await bottom.press('Escape');
  await expect(bottom).toHaveValue('20"');
  // The far corner is as far as it goes.
  await type(left, '54 7/8');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(left).toHaveValue('54 7/8"');

  // A cable box takes the same place as near as its size allows; a smaller TV brings it along.
  await behind(page, 'Cable box').click();
  await expect(marker(page)).toHaveAttribute('data-utility', 'cableBox');
  await expect(marker(page)).toHaveAttribute('width', '192');
  await expect(left).toHaveValue('45 5/8"');
  await preset(page).selectOption('43');
  await expect(left).toHaveValue('26 1/2"');
  await expect(marker(page)).toHaveCount(1);

  await behind(page, 'None').click();
  await expect(marker(page)).toHaveCount(0);
  await expect(left).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a frame dragged onto the TV is marked red, and the inspector says what it overlaps', async ({ page }) => {
  const errors = await openPlanner(page);
  await addTv(page, 65);
  await addPiece(page, 'frame:8x10', 10, 12);
  const frame = page.locator('svg [data-type="frame"]');
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(warnings(page)).toHaveCount(0);

  await dragTo(page, await centre(frame), await centre(tv(page).locator('[data-part="bezel"]')));
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await page.mouse.up();
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await expect(tv(page)).toHaveAttribute('data-collision', 'red');
  await expect(page.locator('svg [data-collision-for][data-severity="red"]')).toHaveCount(2);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Overlaps TV 1']);

  // And the other way round.
  await layers(page).getByRole('button', { name: /TV 1/ }).click();
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Overlaps Frame 1']);
  expect(errors).toEqual([]);
});

test('a locked TV stays where it is while Grid arranges six frames around it', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  await panel.getByRole('checkbox', { name: 'Locked' }).check();
  await expect(tv(page)).toHaveAttribute('data-locked', 'true');
  // Locked: its size is shown but can't be changed.
  await expect(preset(page)).toBeDisabled();
  await expect(field(panel, 'Diagonal')).toBeDisabled();
  const where = { left: await fromLeft(page).inputValue(), floor: await fromFloor(page).inputValue() };

  // Six frames, added where the library puts them: along the centerline, beside the TV and each other, clear of both (L2).
  for (let i = 0; i < 6; i++) {
    await piece(page, 'frame:8x10').click();
    await expect(items(page)).toHaveCount(i + 2);
  }
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  await page.keyboard.press('Escape');
  const auto = panel.getByTestId('auto-arrange');
  await arrangeIn(page, 'Grid');
  await expect(auto.getByTestId('layout-status')).toHaveAttribute('data-status', 'done');
  await expect(auto.getByTestId('layout-status')).toContainText('Arranged 6 pieces.');
  await expect(auto.getByTestId('layout-status')).toContainText('1 locked piece stayed put.');

  // Nothing overlaps the TV or sits within the gap of it, and nothing else is flagged.
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await expect(items(page).and(page.locator('[data-collision]'))).toHaveCount(0);
  await layers(page).getByRole('button', { name: /TV 1/ }).click();
  await expect(fromLeft(page)).toHaveValue(where.left);
  await expect(fromFloor(page)).toHaveValue(where.floor);
  await expect(field(panel, 'Width')).toHaveValue(len(OUTER[65]?.w ?? 0));
  expect(errors).toEqual([]);
});

test('diagonal, bezel, mount and the outlet marker survive a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addTv(page, 65);
  await type(field(panel, 'Diagonal'), '58.5');
  await type(field(panel, 'Bezel'), '3/4');
  await panel.getByRole('radio', { name: 'Tilt' }).click();
  await behind(page, 'Outlet').click();
  await type(field(panel, 'From left'), '12');
  await type(field(panel, 'From bottom'), '9 1/2');
  const width = await field(panel, 'Width').inputValue();
  const screenText = await screenLine(page).innerText();
  const drawn = await box(marker(page));

  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(tv(page)).toHaveCount(1);
  await canvasSettled(page);
  await expect(marker(page)).toHaveCount(1);
  await expect(marker(page)).toHaveAttribute('data-utility', 'outlet');
  const again = await box(marker(page));
  expect(Math.abs(again.x - drawn.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(again.y - drawn.y)).toBeLessThanOrEqual(1);

  await layers(page).getByRole('button', { name: /TV 1/ }).click();
  await expect(field(panel, 'Diagonal')).toHaveValue('58.5"');
  await expect(preset(page)).toHaveValue('custom');
  await expect(field(panel, 'Bezel')).toHaveValue('3/4"');
  await expect(field(panel, 'Width')).toHaveValue(width);
  await expect(screenLine(page)).toHaveText(screenText);
  await expect(panel.getByRole('radio', { name: 'Tilt' })).toBeChecked();
  await expect(panel.getByTestId('tv-mount-tag')).toHaveText('tilt');
  await expect(behind(page, 'Outlet')).toBeChecked();
  await expect(field(panel, 'From left')).toHaveValue('12"');
  await expect(field(panel, 'From bottom')).toHaveValue('9 1/2"');
  expect(errors).toEqual([]);
});

test('dragging a TV preset from the library drops it centred on the cursor', async ({ page }) => {
  const errors = await openPlanner(page);
  await piece(page, 'tv:50').scrollIntoViewIfNeeded();
  const source = await centre(piece(page, 'tv:50'));
  const outer = tvOuterSize(50, DEFAULT_TV_BEZEL);

  // Portrait or landscape, a TV comes out landscape.
  const target = await wallPoint(page, 70, 52);
  await dragTo(page, source, target);
  const wall = await box(wallRect(page));
  const ghostBox = await box(page.locator('svg [data-part="placing-ghost"] rect'));
  // The box includes the outline's 1.5 px stroke.
  expect(Math.abs(ghostBox.width - (outer.w / SX / WALL.w) * wall.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(ghostBox.height - (outer.h / SX / WALL.w) * wall.width)).toBeLessThanOrEqual(2);
  expect(ghostBox.x + ghostBox.width / 2).toBeCloseTo(target.x, 0);
  await expect(items(page)).toHaveCount(0);
  await page.mouse.up();

  await expect(tv(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'TV 1' })).toBeVisible();
  await expect(preset(page)).toHaveValue('50');
  await expect(field(inspector(page), 'Width')).toHaveValue(len(outer.w));
  const left = await inchesIn(fromLeft(page));
  const bottom = await inchesIn(fromFloor(page));
  expect(Math.abs(left - (70 - outer.w / SX / 2))).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(bottom - (52 - outer.h / SX / 2))).toBeLessThanOrEqual(1 / 8);
  expect(Number.isInteger(left * 8) && Number.isInteger(bottom * 8)).toBe(true);
  // One undo step takes it away again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(items(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('several TVs share bezel and mount; a TV and a frame share no fields', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addPiece(page, 'tv:43', 4, 50);
  await panel.getByRole('radio', { name: 'Tilt' }).click();
  await addPiece(page, 'tv:50', 50, 50);
  await addPiece(page, 'frame:8x10', 110, 50);

  // Both TVs: the bezel they share, and a mount that differs.
  await layers(page).getByRole('button', { name: /TV 1/ }).click();
  await layers(page).getByRole('button', { name: /TV 2/ }).click({ modifiers: ['Shift'] });
  await expect(panel.getByRole('heading', { name: '2 pieces selected' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'TVs' })).toBeVisible();
  await expect(field(panel, 'Bezel')).toHaveValue('1/2"');
  const mount = panel.getByRole('radiogroup', { name: 'Mount' });
  await expect(mount).toHaveAttribute('data-mixed', 'true');
  await expect(mount.getByRole('radio', { checked: true })).toHaveCount(0);
  // (In the selection's fields: the Look above has a Mixed layout.)
  await expect(panel.getByTestId('selection-inspector').getByText('Mixed', { exact: true })).toBeVisible();

  await mount.getByRole('radio', { name: 'Flat' }).click();
  await expect(mount.getByRole('radio', { name: 'Flat' })).toBeChecked();
  await expect(panel.getByTestId('selection-inspector').getByText('Mixed', { exact: true })).toHaveCount(0);
  await type(field(panel, 'Bezel'), '1');
  await expect(field(panel, 'Bezel')).toHaveValue('1"');
  await expect(tv(page).first().locator('[data-part="bezel"]')).toHaveAttribute('width', String(tvOuterSize(43, sx(16)).w));
  await expect(tv(page).last().locator('[data-part="bezel"]')).toHaveAttribute('width', String(tvOuterSize(50, sx(16)).w));
  // One undo step for both.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(field(panel, 'Bezel')).toHaveValue('1/2"');

  // A TV and a frame: nothing of either's own.
  await layers(page).getByRole('button', { name: /TV 1/ }).click();
  await layers(page).getByRole('button', { name: /Frame 1/ }).click({ modifiers: ['Shift'] });
  await expect(panel.getByRole('heading', { name: '2 pieces selected' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'TVs' })).toHaveCount(0);
  await expect(field(panel, 'Bezel')).toHaveCount(0);
  await expect(panel.getByRole('radiogroup', { name: 'Mount' })).toHaveCount(0);
  await expect(field(panel, 'Moulding')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a 65" TV with a cable box behind it, among frames', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  await addPiece(page, 'frame:16x20', 21, 47);
  await addPiece(page, 'frame:8x10', 8, 59);
  await addPiece(page, 'frame:8x10', 8, 45);
  await addPiece(page, 'frame:11x14', 107, 59);
  await addPiece(page, 'frame:8x10', 107, 45);
  await addPiece(page, 'frame:12x16', 122, 51);
  await addTv(page, 65);
  await behind(page, 'Cable box').click();
  await type(field(panel, 'From left'), '22 3/4');
  await type(field(panel, 'From bottom'), '5');
  await expect(marker(page)).toHaveCount(1);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await expect(tv(page).locator('[data-part="label"]')).toHaveText('TV 1');
  await expect(tv(page).locator('[data-part="tv-utility-caption"]')).toHaveText('Cable box');
  // For the picture: the whole inspector, from the top, with nothing focused.
  await page.setViewportSize({ width: 1280, height: 1040 });
  await canvasSettled(page);
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await panel.getByRole('heading', { name: 'TV 1' }).scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await screenshot(page, 'tv.png');
  expect(errors).toEqual([]);
});
