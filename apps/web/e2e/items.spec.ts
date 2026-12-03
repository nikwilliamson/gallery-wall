import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { FRAME_SIZES } from '../src/doc/framing';
import { CANVAS_PIECES, MIRROR_PIECES } from '../src/doc/library';
import { addWallFeature, canvasSettled, openEditWall, closeEditWall, gotoBlankWall, editWallPanel, onboardingPanel, showAnySizes } from './helpers';

/** Each test starts with no saved walls. The debug route never opens IndexedDB, so nothing blocks the delete. */
test.beforeEach(async ({ page }) => {
  await page.goto('./#/debug');
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        ({ name }) =>
          new Promise<void>((resolve, reject) => {
            if (name === undefined) return resolve();
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
            request.onblocked = () => reject(new Error(`deleteDatabase("${name}") is blocked`));
          }),
      ),
    );
  });
});

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)) });
}

const SX_PER_INCH = 16;
const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const ghost = (page: Page): Locator => page.locator('svg [data-part="placing-ghost"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const piece = (page: Page, id: string): Locator => library(page).locator(`[data-piece="${id}"]`);
const opening = (page: Page): Locator => inspector(page).getByTestId('frame-opening');
const warnings = (page: Page): Locator => inspector(page).getByRole('list', { name: 'Collisions' });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');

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

/** A new blank wall with onboarding skipped: the plain planner. */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

test('clicking a size adds a frame and selects it, and the inspector shows the opening the mat leaves', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);

  await showAnySizes(page);
  await library(page).getByRole('list', { name: 'Frame sizes' }).getByRole('button', { name: '16 × 20', exact: true }).click();
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toHaveAttribute('data-type', 'frame');
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  await expect(panel.getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(layers(page).getByRole('button', { name: 'Frame 1' })).toHaveAttribute('aria-pressed', 'true');

  // It arrives at its real size, centred across the wall on the 58" centerline, already matted for 11 × 14.
  await expect(field(panel, 'Width')).toHaveValue('16"');
  await expect(field(panel, 'Height')).toHaveValue('20"');
  await expect(fromLeft(page)).toHaveValue('64"');
  await expect(fromFloor(page)).toHaveValue('48"');
  await expect(panel.getByRole('combobox', { name: 'Standard size' })).toHaveValue('16x20');
  await expect(opening(page)).toHaveText('Opening: 11" × 14"');
  await expect(items(page).locator('[data-part="moulding"]')).toHaveAttribute('width', String(16 * SX_PER_INCH));
  await expect(items(page).locator('[data-part="label"]')).toHaveText('Frame 1');

  // The plan's acceptance case: 1" moulding, mat 2" top, 2" sides, 3" bottom leaves 10" × 13".
  await type(field(panel, 'Moulding'), '1');
  await expect(panel.getByRole('checkbox', { name: 'Same width all round' })).not.toBeChecked();
  await type(field(panel, 'Mat top'), '2');
  await type(field(panel, 'Mat sides'), '2');
  await type(field(panel, 'Mat bottom'), '3');
  await expect(opening(page)).toHaveText('Opening: 10" × 13"');
  const drawn = items(page).locator('[data-part="opening"]');
  await expect(drawn).toHaveAttribute('width', String(10 * SX_PER_INCH));
  await expect(drawn).toHaveAttribute('height', String(13 * SX_PER_INCH));

  // Moulding and mat that leave no opening are refused, with a reason.
  await type(field(panel, 'Moulding'), '6');
  await expect(panel.getByRole('alert')).toHaveText('The moulding and mat leave no opening at that moulding width');
  await field(panel, 'Moulding').press('Escape');
  await type(field(panel, 'Mat sides'), '7');
  await expect(panel.getByRole('alert')).toHaveText('The moulding and mat leave no opening at that mat width');
  await field(panel, 'Mat sides').press('Escape');
  await type(field(panel, 'Width'), '0');
  await expect(panel.getByRole('alert')).toHaveText('Enter a size greater than zero');
  await field(panel, 'Width').press('Escape');
  await expect(opening(page)).toHaveText('Opening: 10" × 13"');

  // Colours: a palette swatch, then a custom hex; a malformed hex is refused.
  await panel.getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Walnut' }).click();
  await expect(items(page).locator('[data-part="moulding"]')).toHaveAttribute('fill', '#5c3d2a');
  const customMat = panel.getByRole('textbox', { name: 'Mat colour, custom hex' });
  await type(customMat, 'cream');
  await expect(panel.getByRole('alert')).toHaveText('Enter a hex colour like #8a6f4d');
  await type(customMat, '#EEE8D5');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(items(page).locator('[data-part="mat"]')).toHaveAttribute('fill', '#eee8d5');

  // One width for the whole mat.
  await panel.getByRole('checkbox', { name: 'Same width all round' }).check();
  await expect(field(panel, 'Mat width')).toHaveValue('2"');
  await expect(field(panel, 'Mat top')).toHaveCount(0);
  await expect(opening(page)).toHaveText('Opening: 10" × 14"');

  // Rotating turns it about its centre; editing the size away from the preset clears it.
  await panel.getByRole('button', { name: 'Rotate 90°' }).click();
  await expect(field(panel, 'Width')).toHaveValue('20"');
  await expect(field(panel, 'Height')).toHaveValue('16"');
  await expect(fromLeft(page)).toHaveValue('62"');
  await expect(fromFloor(page)).toHaveValue('50"');
  await expect(panel.getByRole('combobox', { name: 'Standard size' })).toHaveValue('16x20');
  await type(field(panel, 'Width'), '21');
  await expect(panel.getByRole('combobox', { name: 'Standard size' })).toHaveValue('custom');
  await panel.getByRole('combobox', { name: 'Standard size' }).selectOption('11x14');
  await expect(field(panel, 'Width')).toHaveValue('14"');
  await expect(field(panel, 'Height')).toHaveValue('11"');

  // Each of those was one step: the last undo puts the 21" width back.
  await undo(page).click();
  await expect(field(panel, 'Width')).toHaveValue('21"');
  await panel.getByRole('checkbox', { name: 'Use a mat' }).uncheck();
  await expect(items(page).locator('[data-part="mat"]')).toHaveCount(0);
  await expect(opening(page)).toHaveText('Opening: 19" × 14"');
  expect(errors).toEqual([]);
});

test('the library lists every standard and A-series frame size, the canvases and the mirrors', async ({ page }) => {
  await openPlanner(page);
  await showAnySizes(page);
  const frames = library(page).getByRole('list', { name: 'Frame sizes' });

  expect(FRAME_SIZES.map((s) => s.id)).toEqual([
    '5x7', '8x10', '11x14', '12x12', '12x16', '16x20', '18x24', '20x24', '24x30', '24x36',
    'a5', 'a4', 'a3', 'a2', 'a1',
  ]);
  await expect(frames.getByRole('button')).toHaveCount(FRAME_SIZES.length);
  await expect(frames.getByRole('button')).toHaveText(FRAME_SIZES.map((s) => s.name));
  await showAnySizes(page);
  for (const size of FRAME_SIZES) await expect(piece(page, `frame:${size.id}`)).toHaveAttribute('title', new RegExp(`^${size.label.replace(/[()]/g, '\\$&')} frame, `));
  // A-series entries carry the true millimetre size, and the stored size beside it.
  await showAnySizes(page);
  await expect(piece(page, 'frame:a4')).toHaveAttribute('title', 'A4 (210 × 297 mm) frame, 8 1/4" × 11 11/16"');
  await showAnySizes(page);
  await expect(piece(page, 'frame:24x36')).toHaveAttribute('title', '24 × 36 frame, 24" × 36"');

  await expect(library(page).getByRole('list', { name: 'Canvas sizes' }).getByRole('button')).toHaveText(CANVAS_PIECES.map((p) => p.name));
  await expect(library(page).getByRole('list', { name: 'Mirrors' }).getByRole('button')).toHaveCount(MIRROR_PIECES.length);
  await expect(piece(page, 'mirror:rect').locator('[data-part="size"]')).toHaveText('24" × 36"');
  await expect(piece(page, 'mirror:round').locator('[data-part="size"]')).toHaveText('24" dia.');
  await expect(piece(page, 'mirror:oval').locator('[data-part="size"]')).toHaveText('20" × 30"');
  // Gallery pieces are all the library has while planning: wall features are only there in Edit wall.
  await expect(library(page).getByRole('heading', { level: 3 })).toHaveText(['Gallery pieces']);

  // Landscape turns the whole section, and what it hands out.
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await showAnySizes(page);
  await expect(piece(page, 'frame:16x20')).toHaveText('20 × 16');
  await showAnySizes(page);
  await expect(piece(page, 'frame:a4')).toHaveText('A4');
  await expect(piece(page, 'mirror:oval').locator('[data-part="size"]')).toHaveText('30" × 20"');
  await showAnySizes(page);
  await piece(page, 'frame:a4').click();
  await expect(field(inspector(page), 'Width')).toHaveValue('11 11/16"');
  await expect(field(inspector(page), 'Height')).toHaveValue('8 1/4"');
  await expect(inspector(page).getByRole('combobox', { name: 'Standard size' })).toHaveValue('a4');
  await expect(inspector(page).getByRole('combobox', { name: 'Standard size' }).getByRole('option')).toHaveCount(FRAME_SIZES.length + 1);

  // Metric reformats the sizes.
  await page.getByRole('radio', { name: 'Metric' }).click();
  await expect(piece(page, 'mirror:round').locator('[data-part="size"]')).toHaveText('610 mm dia.');
  await expect(field(inspector(page), 'Width')).toHaveValue('297 mm');
});

test('dragging a size from the library drops it centred on the cursor in one undo step, and off the canvas adds nothing', async ({ page }) => {
  const errors = await openPlanner(page);
  await showAnySizes(page);
  const source = await centre(piece(page, 'frame:8x10'));

  // Dropped with the cursor at 100" from the left and 60" up: an 8 × 10 frame's corner is at 96", 55".
  const target = await wallPoint(page, 100, 60);
  await dragTo(page, source, target);
  // The ghost follows the pointer at true scale; nothing is in the doc yet.
  const wall = await box(wallRect(page));
  const ghostBox = await box(ghost(page).locator('rect'));
  // The box includes the outline's 1.5 px stroke.
  expect(Math.abs(ghostBox.width - (8 / WALL.w) * wall.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(ghostBox.height - (10 / WALL.w) * wall.width)).toBeLessThanOrEqual(2);
  expect(ghostBox.x + ghostBox.width / 2).toBeCloseTo(target.x, 0);
  expect(ghostBox.y + ghostBox.height / 2).toBeCloseTo(target.y, 0);
  await expect(items(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await page.mouse.up();

  await expect(ghost(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  const left = inchesOf(await fromLeft(page).inputValue());
  const bottom = inchesOf(await fromFloor(page).inputValue());
  expect(Math.abs(left - 96)).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(bottom - 55)).toBeLessThanOrEqual(1 / 8);
  // Snapped to the 1/8" grid.
  expect(Number.isInteger(left * 8) && Number.isInteger(bottom * 8)).toBe(true);
  await expect(field(inspector(page), 'Width')).toHaveValue('8"');

  // One undo step: it removes the frame and there is nothing left to undo.
  await undo(page).click();
  await expect(items(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();

  // Released over the inspector, outside the canvas: no ghost, nothing added.
  const outside = await centre(inspector(page));
  await dragTo(page, source, outside);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(items(page)).toHaveCount(0);

  // Released back over the library: nothing added either (and not treated as a click).
  await dragTo(page, source, target);
  await expect(ghost(page)).toHaveCount(1);
  await page.mouse.move(source.x + 30, source.y + 4, { steps: 4 });
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(items(page)).toHaveCount(0);

  // Escape drops it mid-drag.
  await dragTo(page, source, target);
  await expect(ghost(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(items(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();

  // A plain click still adds, after all that.
  await showAnySizes(page);
  await piece(page, 'frame:8x10').click();
  await expect(items(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a round mirror renders a circle, an oval an ellipse, and a canvas takes a floater frame', async ({ page }) => {
  await openPlanner(page);
  const panel = inspector(page);

  await piece(page, 'mirror:round').click();
  const mirror = page.locator('svg [data-kind="item"][data-type="mirror"]');
  await expect(mirror).toHaveAttribute('data-shape', 'round');
  // It casts the piece shadow, as every gallery piece does: round, like the mirror.
  const id = await mirror.getAttribute('data-id');
  const shadow = page.locator(`svg [data-layer="items"] > [data-part="shadows"] > [data-shadow-for="${id}"]`);
  await expect(shadow.locator('ellipse')).not.toHaveCount(0);
  await expect(shadow.locator('text')).toHaveCount(0);
  await expect(page.locator('svg filter')).toHaveCount(0);
  await expect(mirror.locator('circle[data-part="frame"]')).toHaveAttribute('r', String(12 * SX_PER_INCH));
  await expect(mirror.locator('circle[data-part="glass"]')).toHaveAttribute('r', String(11 * SX_PER_INCH));
  await expect(mirror.locator('rect')).toHaveCount(0);
  const round = await box(mirror.locator('circle[data-part="frame"]'));
  expect(round.width).toBeCloseTo(round.height, 1);
  // A round mirror has one size.
  await expect(field(panel, 'Diameter')).toHaveValue('24"');
  await expect(field(panel, 'Width')).toHaveCount(0);
  await type(field(panel, 'Diameter'), '30');
  await expect(mirror.locator('circle[data-part="frame"]')).toHaveAttribute('r', String(15 * SX_PER_INCH));
  await type(field(panel, 'Frame width'), '15');
  await expect(panel.getByRole('alert')).toHaveText('The frame leaves no glass');
  await field(panel, 'Frame width').press('Escape');

  // Oval fills the box; back to round squares it up on the shorter side.
  await panel.getByRole('radio', { name: 'Oval' }).click();
  await type(field(panel, 'Height'), '40');
  await expect(mirror.locator('ellipse[data-part="frame"]')).toHaveAttribute('ry', String(20 * SX_PER_INCH));
  await expect(mirror.locator('ellipse[data-part="frame"]')).toHaveAttribute('rx', String(15 * SX_PER_INCH));
  await panel.getByRole('radio', { name: 'Round' }).click();
  await expect(field(panel, 'Diameter')).toHaveValue('30"');
  await panel.getByRole('radio', { name: 'Rectangle' }).click();
  await expect(mirror.locator('rect[data-part="glass"]')).toHaveCount(1);

  // A canvas: a flat face, and with a floater a thin frame outside a gap.
  await piece(page, 'canvas:12x16').click();
  const canvas = page.locator('svg [data-kind="item"][data-type="canvas"]');
  await expect(canvas.locator('[data-part="face"]')).toHaveAttribute('width', String(12 * SX_PER_INCH));
  await expect(canvas.locator('[data-part="floater"]')).toHaveCount(0);
  await expect(field(panel, 'Depth')).toHaveValue('1 1/2"');
  await panel.getByRole('checkbox', { name: 'Floater frame' }).check();
  await expect(canvas.locator('[data-part="floater"]')).toHaveAttribute('width', String(12 * SX_PER_INCH));
  await expect(canvas.locator('[data-part="face"]')).toHaveAttribute('width', String(11 * SX_PER_INCH));
  await type(field(panel, 'Floater width'), '1/2');
  await expect(canvas.locator('[data-part="face"]')).toHaveAttribute('width', String(10.5 * SX_PER_INCH));
  await panel.getByRole('group', { name: 'Floater colour' }).getByRole('button', { name: 'Natural oak' }).click();
  await expect(canvas.locator('[data-part="floater"]')).toHaveAttribute('fill', '#c8a36e');

  // Layers list the pieces front to back.
  await expect(layers(page).getByRole('list', { name: 'Gallery pieces on this wall' }).getByRole('button')).toHaveText([
    'Canvas 1',
    'Mirror 1',
  ]);
});

test('a frame dragged onto a switch is marked red, within its clearance amber, and clear of it not at all', async ({ page }) => {
  const errors = await openPlanner(page);
  // The switch plate is 2 3/4" × 4 1/2", centred 72" along and 48" up.
  await addWallFeature(page, 'switch-single');
  await showAnySizes(page);
  await piece(page, 'frame:8x10').click();
  const frame = items(page);
  const outline = page.locator('svg [data-collision-for]');
  // Click-to-add keeps off the switch and outside its clearance.
  await expect(frame).toHaveCount(1);
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(outline).toHaveCount(0);
  await expect(warnings(page)).toHaveCount(0);
  const start = [await fromLeft(page).inputValue(), await fromFloor(page).inputValue()];

  // Onto the switch: red while still dragging (the doc has not changed), and red at rest.
  await dragTo(page, await centre(frame), await wallPoint(page, 72, 48));
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await expect(outline).toHaveAttribute('stroke', '#dc2626');
  await expect(fromLeft(page)).toHaveValue(start[0] ?? '');
  await page.mouse.up();
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await expect(outline).toHaveAttribute('data-severity', 'red');
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Overlaps Single switch']);
  await expect(layers(page).locator('[data-collision="red"]')).toHaveCount(1);
  expect(Math.abs(inchesOf(await fromLeft(page).inputValue()) - 68)).toBeLessThanOrEqual(1 / 8);

  // Beside it, about 1 1/2" from the plate's right edge (73 3/8"): inside the 3" clearance.
  await dragTo(page, await centre(frame), await wallPoint(page, 73.375 + 1.5 + 4, 48));
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await page.mouse.up();
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await expect(outline).toHaveAttribute('stroke', '#b45309');
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Closer than 3" to Single switch']);

  // Well clear: no mark, no warning.
  await dragTo(page, await centre(frame), await wallPoint(page, 100, 48));
  await expect(frame).not.toHaveAttribute('data-collision');
  await page.mouse.up();
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(outline).toHaveCount(0);
  await expect(warnings(page)).toHaveCount(0);

  // Three drags, three undo steps; then the two adds.
  await undo(page).click();
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await undo(page).click();
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await undo(page).click();
  await expect(fromLeft(page)).toHaveValue(start[0] ?? '');
  await expect(fromFloor(page)).toHaveValue(start[1] ?? '');

  // Two pieces closer than the 2" gap warn about each other.
  await showAnySizes(page);
  await piece(page, 'frame:5x7').click();
  await type(fromLeft(page), String(inchesOf(start[0] ?? '') + 9));
  await type(fromFloor(page), start[1] ?? '');
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Closer than 2" to Frame 1']);
  await expect(page.locator('svg [data-collision-for][data-severity="amber"]')).toHaveCount(2);

  // Clicking empty wall clears the selection; clicking a piece selects it.
  const corner = await wallPoint(page, 10, 85);
  await page.mouse.click(corner.x, corner.y);
  await expect(inspector(page).getByRole('heading', { name: 'Wall', exact: true })).toBeVisible();
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(0);
  await frame.first().click();
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Delete removes the selected piece, and a fixture only in Edit wall; undo restores it; not while typing in a field', async ({ page }) => {
  await openPlanner(page);
  await piece(page, 'canvas:16x20').click();
  await expect(items(page)).toHaveCount(1);

  // In a text field, Backspace edits the text.
  const label = field(inspector(page), 'Label');
  await label.fill('Seascape');
  await label.press('Backspace');
  await expect(label).toHaveValue('Seascap');
  await expect(items(page)).toHaveCount(1);
  await label.press('Enter');
  await expect(layers(page).getByRole('button', { name: 'Seascap' })).toBeVisible();

  // With focus on the canvas, Delete removes the selected piece.
  await items(page).click();
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: 'Wall', exact: true })).toBeVisible();
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).locator('[data-part="label"]')).toHaveText('Seascap');

  // Backspace does the same.
  await items(page).click();
  await page.keyboard.press('Backspace');
  await expect(items(page)).toHaveCount(0);
  // A fixture is part of the wall: while planning, Delete leaves a selected one where it is.
  await addWallFeature(page, 'outlet');
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(1);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(1);
  // In Edit wall it works on a fixture too.
  await openEditWall(page);
  await page.keyboard.press('Delete');
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(0);
  await undo(page).click();
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(1);
  await closeEditWall(page);

  // With nothing selected it does nothing.
  const empty = await wallPoint(page, 10, 85);
  await page.mouse.click(empty.x, empty.y);
  await page.keyboard.press('Delete');
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(1);

  // The inspector's Remove button is the pointer route. First the wall goes back to bare
  // (adding the outlet is a wall edit, undone in Edit wall: G5), then the piece comes back.
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await openEditWall(page);
  await undo(page).click();
  await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(0);
  await closeEditWall(page);
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  await items(page).click();
  await inspector(page).getByRole('button', { name: 'Remove' }).click();
  await expect(items(page)).toHaveCount(0);
});

test('a wall with a matted frame, a floated canvas, a round mirror and a collision survives a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  const panel = inspector(page);
  const place = async (left: string, floor: string): Promise<void> => {
    await type(fromLeft(page), left);
    await type(fromFloor(page), floor);
  };

  // The baseboard, the door and the switch go on in Edit wall, where the selected feature's position is typed.
  const setup = await openEditWall(page);
  await setup.getByRole('checkbox', { name: 'Baseboard', exact: true }).check();
  await library(page).locator('[data-feature="door"]').click();
  await library(page).locator('[data-feature="switch-single"]').click();
  // The switch's center at 56": its left edge at 54 5/8".
  await type(field(setup, 'Left edge, from left wall'), '54.625');
  await closeEditWall(page);

  // A matted 16 × 20 in walnut beside the door, with a small landscape frame above the door.
  await showAnySizes(page);
  await piece(page, 'frame:16x20').click();
  await place('64', '44');
  await panel.getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Walnut' }).click();
  await type(field(panel, 'Label'), 'Harbour print');
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await showAnySizes(page);
  await piece(page, 'frame:5x7').click();
  await place('20', '87');
  await library(page).getByRole('radio', { name: 'Portrait' }).click();

  // A canvas in an oak floater, and a round mirror in gold.
  await piece(page, 'canvas:12x16').click();
  await place('84', '48');
  await panel.getByRole('checkbox', { name: 'Floater frame' }).check();
  await panel.getByRole('group', { name: 'Floater colour' }).getByRole('button', { name: 'Natural oak' }).click();
  await piece(page, 'mirror:round').click();
  await place('100', '42');
  await panel.getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Gold' }).click();

  // One collision: a small frame hung over the switch.
  await showAnySizes(page);
  await piece(page, 'frame:5x7').click();
  await place('53', '46');
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Overlaps Single switch']);

  await expect(items(page)).toHaveCount(5);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(1);
  await expect(page.locator('svg [data-collision-for]')).toHaveAttribute('data-severity', 'red');
  // Hang the pointer over nothing, so no hover state is in the picture.
  await page.mouse.move(0, 0);
  await screenshot(page, 'm1.3-items.png');

  const before = await items(page).evaluateAll((els) =>
    els.map((el) => [el.getAttribute('data-type'), el.getAttribute('data-collision'), el.getBoundingClientRect().x.toFixed(0)]),
  );
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(5);
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(onboardingPanel(page)).toHaveCount(0);
  const after = await items(page).evaluateAll((els) =>
    els.map((el) => [el.getAttribute('data-type'), el.getAttribute('data-collision'), el.getBoundingClientRect().x.toFixed(0)]),
  );
  expect(after).toEqual(before);
  expect(after.map((row) => row[0])).toEqual(['frame', 'frame', 'canvas', 'mirror', 'frame']);
  await expect(layers(page).getByRole('list', { name: 'Gallery pieces on this wall' }).getByRole('button')).toHaveText([
    // The renamed frame gave up its number, so the next two frames took 1 and 2.
    /Frame 2/,
    /Mirror 1/,
    /Canvas 1/,
    /Frame 1/,
    /Harbour print/,
  ]);

  // The styles came back too.
  await layers(page).getByRole('button', { name: /Harbour print/ }).click();
  await expect(opening(page)).toHaveText('Opening: 11" × 14"');
  await expect(page.locator('svg [data-kind="item"] [data-part="moulding"]').first()).toHaveAttribute('fill', '#5c3d2a');
  await expect(page.locator('svg [data-kind="item"] circle[data-part="frame"]')).toHaveAttribute('fill', '#b9974f');
  await expect(page.locator('svg [data-kind="item"] [data-part="floater"]')).toHaveCount(1);
  // Loading is not an undoable step.
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});
