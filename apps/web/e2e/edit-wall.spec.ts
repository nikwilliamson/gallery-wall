/**
 * Edit wall: one panel with every wall control, in place of the step-by-step wizard it replaced.
 * And what comes with it on the canvas: wall features snap and show distance readouts while
 * they are dragged there, and every readout, for a frame too, measures to the nearest thing
 * of any kind: a gallery piece, a wall feature or the wall's edge.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addWallFeature,
  canvasSettled,
  clearSavedWalls,
  closeEditWall,
  editWallButton,
  editWallPanel,
  openEditWall,
  openPlanner,
  pressAndDrag,
  screenshot,
  type ScreenPoint,
  showAnySizes,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const plate = (page: Page): Locator => page.locator('svg [data-kind="fixture"][data-type="fixture"] [data-part="body"]');
const guides = (page: Page): Locator => page.locator('svg [data-layer="guides"] [data-guide]');
const readouts = (page: Page): Locator => page.locator('svg [data-readout]');
const readout = (page: Page, side: 'left' | 'right' | 'top' | 'bottom'): Locator => page.locator(`svg [data-readout="${side}"]`);
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
/** One feature's row under Wall features in the Edit wall panel. */
const row = (page: Page, name: string): Locator => editWallPanel(page).getByRole('group', { name, exact: true });
const selectRow = (page: Page, name: string): Promise<void> => row(page, name).getByRole('button', { name, exact: true }).click();

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** The screen point of a wall position given in inches from the left corner and from the floor. */
async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const pxPerInch = wall.width / WALL.w;
  return { x: wall.x + xIn * pxPerInch, y: wall.y + (WALL.h - yIn) * pxPerInch };
}

/** A blank 12' × 8' wall in planning, at a fixed window size, with page errors collected. */
async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPlanner(page);
  return errors;
}

/** Adds an 8 × 10 frame with its left and bottom edges at the given inches. It ends up selected. */
async function addFrame(page: Page, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(field(inspector(page), 'Left edge, from left wall'), String(xIn));
  await type(field(inspector(page), 'Bottom edge, from floor'), String(yIn));
}

test('Edit wall is one panel: size, trim, spacing and wall features all at once, with no steps', async ({ page }) => {
  const errors = await open(page);
  await addWallFeature(page, 'switch-single');
  await addWallFeature(page, 'door');
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'false');

  await editWallButton(page).click();
  const panel = editWallPanel(page);
  await expect(panel).toBeVisible();
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'true');
  // It has the inspector's place.
  await expect(inspector(page)).toHaveCount(0);
  await expect(panel.getByRole('heading', { name: 'Edit wall', level: 2 })).toBeVisible();

  // Every block of controls is in the one column, in this order, all present at the same time.
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Size', 'Trim', 'Spacing', 'Wall features']);
  const size = panel.getByRole('region', { name: 'Size' });
  await expect(field(size, 'Width')).toHaveValue('144"');
  await expect(field(size, 'Height')).toHaveValue('96"');
  await expect(size.getByLabel('Colour')).toHaveValue('#f4f1ea');
  const trim = panel.getByRole('region', { name: 'Trim' });
  for (const name of ['Baseboard', 'Crown', 'Chair rail']) await expect(trim.getByRole('checkbox', { name, exact: true })).toBeAttached();
  const spacing = panel.getByRole('region', { name: 'Spacing' });
  await expect(field(spacing, 'Minimum gap')).toHaveValue('2"');
  await expect(field(spacing, 'Edge margin')).toHaveValue('3"');
  await expect(field(spacing, 'Fixture clearance')).toHaveValue('3"');
  await expect(field(spacing, 'Centerline height')).toHaveValue('58"');
  // The wall features: one row each with its name, its type and Remove; the selected one unfolded to its full fields.
  const features = panel.getByRole('region', { name: 'Wall features' });
  const rows = features.getByRole('list', { name: 'On this wall' }).getByRole('group');
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('[data-part="kind"]')).toHaveText(['Fixture', 'Door']);
  await expect(rows.getByRole('button', { name: 'Remove' })).toHaveCount(2);
  await expect(row(page, 'Door')).toHaveAttribute('data-selected', 'true');
  for (const name of ['Name', 'Left edge, from left wall', 'Width', 'Height', 'Casing']) await expect(field(row(page, 'Door'), name)).toBeEnabled();
  await expect(row(page, 'Door').getByRole('combobox', { name: 'Type' })).toBeEnabled();
  await expect(row(page, 'Door').getByRole('radio', { name: 'Right edge, from right wall' })).toBeAttached();
  await expect(row(page, 'Single switch').getByRole('textbox')).toHaveCount(0);

  // No step indicator, no Back, no Next: only Done.
  await expect(panel.getByText(/Step \d/)).toHaveCount(0);
  await expect(panel.locator('[data-step]')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /^(Back|Next)/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Skip setup' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Done', exact: true })).toBeVisible();

  // The column scrolls up and down and never sideways.
  expect(await panel.locator('[data-part="wall-controls"]').evaluate((el) => (el.parentElement?.scrollWidth ?? 0) <= (el.parentElement?.clientWidth ?? 0))).toBe(true);

  // Edits made here are ordinary undo steps; opening the panel was not one.
  await type(field(spacing, 'Centerline height'), '57');
  await expect(page.locator('svg [data-guide="centerline"]')).toHaveAttribute('y1', String((96 - 57) * 16));
  await undo(page).click();
  await expect(field(spacing, 'Centerline height')).toHaveValue('58"');

  // A gallery piece can still be selected and moved here, but the panel stays on the wall and says where the piece's own fields are.
  await library(page).getByRole('button', { name: 'Gallery pieces' }).click();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(panel).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);
  await expect(panel.getByTestId('edit-wall-piece-note')).toHaveText('Close Edit wall to change the selected piece.');
  await selectRow(page, 'Door');
  await expect(panel.getByTestId('edit-wall-piece-note')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the planning inspector has no wall settings: a summary of the wall and the way to Edit wall', async ({ page }) => {
  const errors = await open(page);
  await addWallFeature(page, 'switch-single');
  await addWallFeature(page, 'door');
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);

  const panel = inspector(page);
  // Arrange automatically, then the wall at a glance.
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Look', 'Arrange automatically', 'Wall']);
  const summary = panel.getByTestId('wall-summary');
  await expect(summary.locator('[data-part="size"]')).toHaveText('144" × 96"');
  await expect(summary.locator('[data-part="centerline"]')).toHaveText('58"');
  await expect(summary.locator('[data-part="features"]')).toHaveText('2');
  // Read-only: nothing to type into, no trim switches, no spacing fields.
  await expect(summary.getByRole('textbox')).toHaveCount(0);
  await expect(summary.getByRole('checkbox')).toHaveCount(0);
  for (const name of ['Width', 'Height', 'Minimum gap', 'Edge margin', 'Fixture clearance', 'Centerline height']) await expect(field(panel, name)).toHaveCount(0);
  for (const name of ['Baseboard', 'Crown', 'Chair rail']) await expect(panel.getByRole('checkbox', { name, exact: true })).toHaveCount(0);
  await expect(panel.getByRole('heading', { name: /^(Wall settings|Trim|Spacing)$/ })).toHaveCount(0);
  await expect(panel.getByLabel('Colour')).toHaveCount(0);

  // The one way on from here.
  await summary.getByRole('button', { name: 'Edit wall', exact: true }).click();
  await expect(editWallPanel(page)).toBeVisible();
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'true');
  await type(field(editWallPanel(page).getByRole('region', { name: 'Size' }), 'Width'), "10'");
  await closeEditWall(page);
  // Back in planning the summary has the new size.
  await expect(summary.locator('[data-part="size"]')).toHaveText('120" × 96"');
  expect(errors).toEqual([]);
});

test('a switch dragged in Edit wall shows its four distances and snaps to another feature’s edge; Cmd/Ctrl turns the snap off', async ({ page }) => {
  const errors = await open(page);
  await openEditWall(page);
  // A thermostat with its left edge at 100", and a switch where the library puts it: 70 5/8" along, 45 3/4" up.
  // (A thermostat, because it is wider than the switch: only their left edges can line up.)
  await library(page).locator('[data-feature="thermostat"]').click();
  await type(field(row(page, 'Thermostat'), 'Left edge, from left wall'), '100');
  await type(field(row(page, 'Thermostat'), 'Bottom edge, from floor'), '20');
  await library(page).locator('[data-feature="switch-single"]').click();
  await expect(fixtures(page)).toHaveCount(2);
  const sw = row(page, 'Single switch');
  await expect(field(sw, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await canvasSettled(page);

  // Selected and at rest in Edit wall, the switch shows its four distances.
  await expect(readouts(page)).toHaveCount(4);
  await expect(readout(page, 'left').locator('text')).toHaveText('70 5/8"');
  await expect(readout(page, 'bottom').locator('text')).toHaveText('45 3/4"');

  // Dragged to 0.3" right of the thermostat's left edge and well above it (the plate is 2 3/4" × 4 1/2").
  const centre = (left: number, bottom: number): Promise<ScreenPoint> => wallPoint(page, left + 1.375, bottom + 2.25);
  await pressAndDrag(page, await centre(70.625, 45.75), await centre(100.3, 70));
  // Mid-drag: a guide on the thermostat's edge, and the four distances, live.
  await expect(guides(page)).toHaveCount(1);
  await expect(guides(page)).toHaveAttribute('data-guide', 'edge');
  await expect(guides(page)).toHaveAttribute('data-axis', 'x');
  await expect(readouts(page)).toHaveCount(4);
  await expect(readout(page, 'left')).toHaveAttribute('data-to', 'wall');
  await expect(readout(page, 'left').locator('text')).toHaveText('100"');
  // Below it is the thermostat, a wall feature: there is no rule between two of them, so the readout is plain.
  await expect(readout(page, 'bottom')).toHaveAttribute('data-to-kind', 'feature');
  await expect(readout(page, 'bottom')).toHaveAttribute('data-state', 'plain');
  // Nothing is committed until the release.
  await expect(field(sw, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await page.mouse.up();
  // It landed exactly in line with the thermostat.
  await expect(field(sw, 'Left edge, from left wall')).toHaveValue('100"');
  await expect(guides(page)).toHaveCount(0);
  await expect(readouts(page)).toHaveCount(4);

  // The same drag with Cmd/Ctrl held: no guide, and it lands where it was put, on the 1/8" grid.
  await undo(page).click();
  await expect(field(sw, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await pressAndDrag(page, await centre(70.625, 45.75), await centre(100.3, 70));
  await expect(guides(page)).toHaveCount(1);
  await page.keyboard.down('ControlOrMeta');
  await expect(guides(page)).toHaveCount(0);
  // The distances stay on while the snap is off.
  await expect(readouts(page)).toHaveCount(4);
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');
  await expect(field(sw, 'Left edge, from left wall')).not.toHaveValue('100"');
  await expect(field(sw, 'Left edge, from left wall')).toHaveValue(/^100 (1\/8|1\/4|3\/8|1\/2)"$/);

  // Out of Edit wall the switch is part of the wall again: still selected, and no distances.
  await closeEditWall(page);
  await expect(outlines(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Single switch' })).toBeVisible();
  await expect(readouts(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a frame beside a switch shows its distance to the switch, amber when under the fixture clearance', async ({ page }) => {
  const errors = await open(page);
  // The switch is 70 5/8" to 73 3/8" along and 45 3/4" to 50 1/4" up.
  await addWallFeature(page, 'switch-single');
  // An 8 × 10 frame level with it, its left edge 2" from the plate: inside the 3" clearance.
  await addFrame(page, 75.375, 43);
  const left = readout(page, 'left');
  await expect(left.locator('text')).toHaveText('2"');
  await expect(left).toHaveAttribute('data-to-kind', 'feature');
  await expect(left).toHaveAttribute('data-state', 'under');
  // Amber is the collision warning's colour, and the frame carries that warning.
  await expect(items(page)).toHaveAttribute('data-collision', 'amber');
  const amber = await left.locator('rect').getAttribute('fill');
  // The other three sides go to the wall's edges, and are plain.
  for (const side of ['right', 'top', 'bottom'] as const) {
    await expect(readout(page, side)).toHaveAttribute('data-to', 'wall');
    await expect(readout(page, side)).toHaveAttribute('data-state', 'plain');
  }

  // At exactly the clearance it is marked as the standard gap is between pieces; beyond it, plain.
  await type(field(inspector(page), 'Left edge, from left wall'), '76.375');
  await expect(left.locator('text')).toHaveText('3"');
  await expect(left).toHaveAttribute('data-state', 'exact');
  await expect(items(page)).not.toHaveAttribute('data-collision');
  expect(await left.locator('rect').getAttribute('fill')).not.toBe(amber);
  await type(field(inspector(page), 'Left edge, from left wall'), '80');
  await expect(left.locator('text')).toHaveText('6 5/8"');
  await expect(left).toHaveAttribute('data-state', 'plain');

  // While the frame is dragged the readout follows it, to the switch as long as that is the nearest thing on that side.
  await canvasSettled(page);
  const centre = (x: number, y: number): Promise<ScreenPoint> => wallPoint(page, x + 4, y + 5);
  await pressAndDrag(page, await centre(80, 43), await centre(90, 44));
  await expect(left).toHaveAttribute('data-to-kind', 'feature');
  await page.mouse.up();

  // A second frame between the two: the first now reads its distance to that piece, by the minimum gap.
  await addFrame(page, 78, 43);
  await items(page).first().click();
  await expect(left).toHaveAttribute('data-to-kind', 'piece');
  expect(errors).toEqual([]);
});

test('distances to a door are measured to its opening, on the frame and on the door itself', async ({ page }) => {
  const errors = await open(page);
  // A 36" door whose opening runs from 7 1/2" to 43 1/2"; its 3 1/2" casing ends at 47".
  await addWallFeature(page, 'door');
  await expect(field(inspector(page), 'Left edge, from left wall')).toHaveValue('7 1/2"');
  const doorId = await fixtures(page).getAttribute('data-id');

  // A frame 7" right of the opening: 3 1/2" clear of the casing, so outside the 3" clearance.
  await addFrame(page, 50.5, 30);
  const left = readout(page, 'left');
  await expect(left).toHaveAttribute('data-to', doorId ?? '');
  await expect(left).toHaveAttribute('data-to-kind', 'feature');
  await expect(left.locator('text')).toHaveText('7"');
  await expect(left).toHaveAttribute('data-state', 'plain');
  await expect(items(page)).not.toHaveAttribute('data-collision');
  // The clearance is kept from the casing: 6 1/2" from the opening is exactly 3" from it, and 5 1/2" is too close.
  await type(field(inspector(page), 'Left edge, from left wall'), '50');
  await expect(left.locator('text')).toHaveText('6 1/2"');
  await expect(left).toHaveAttribute('data-state', 'exact');
  await type(field(inspector(page), 'Left edge, from left wall'), '49');
  await expect(left.locator('text')).toHaveText('5 1/2"');
  await expect(left).toHaveAttribute('data-state', 'under');
  await expect(items(page)).toHaveAttribute('data-collision', 'amber');

  // Above the door: the opening is 80" tall, so a frame whose bottom edge is 86" up reads 6".
  await type(field(inspector(page), 'Left edge, from left wall'), '20');
  await type(field(inspector(page), 'Bottom edge, from floor'), '86');
  await expect(readout(page, 'bottom')).toHaveAttribute('data-to', doorId ?? '');
  await expect(readout(page, 'bottom').locator('text')).toHaveText('6"');

  // The door itself, selected in Edit wall, is measured from its opening too: the same numbers as its position fields.
  await type(field(inspector(page), 'Left edge, from left wall'), '50.5');
  await type(field(inspector(page), 'Bottom edge, from floor'), '30');
  await openEditWall(page);
  await selectRow(page, 'Door');
  await expect(field(row(page, 'Door'), 'Left edge, from left wall')).toHaveValue('7 1/2"');
  await expect(left).toHaveAttribute('data-to', 'wall');
  await expect(left.locator('text')).toHaveText('7 1/2"');
  await expect(readout(page, 'right')).toHaveAttribute('data-to-kind', 'piece');
  await expect(readout(page, 'right').locator('text')).toHaveText('7"');
  // The opening is 80" of a 96" wall.
  await expect(readout(page, 'top').locator('text')).toHaveText('16"');
  await screenshot(page, 'edit-wall-readouts.png');
  expect(errors).toEqual([]);
});

test('Done and Escape close Edit wall, and the wall features lock again', async ({ page }) => {
  const errors = await open(page);
  await addWallFeature(page, 'switch-single');
  /** Tries a drag, an arrow and Delete on the switch, and says whether it is where it was. */
  const stayedPut = async (): Promise<boolean> => {
    const before = await plate(page).boundingBox();
    if (before === null) throw new Error('no switch');
    const from = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    await pressAndDrag(page, from, { x: from.x + 70, y: from.y - 30 });
    await page.mouse.up();
    await plate(page).click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    if ((await fixtures(page).count()) !== 1) return false;
    const after = await plate(page).boundingBox();
    return after !== null && Math.abs(after.x - before.x) < 0.1 && Math.abs(after.y - before.y) < 0.1;
  };

  // Open: the switch moves.
  const panel = await openEditWall(page);
  expect(await stayedPut()).toBe(false);
  await undo(page).click();
  await undo(page).click();
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(1);

  // Done.
  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('wall-edit-tag')).toHaveCount(0);
  await expect(library(page).locator('[data-feature]')).toHaveCount(0);
  await canvasSettled(page);
  expect(await stayedPut()).toBe(true);
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(1);
  await expect(inspector(page).getByTestId('wall-feature-note')).toHaveText('Part of the wall. Change it in Edit wall.');

  // Escape: the selection first, then the panel.
  await inspector(page).getByRole('button', { name: 'Edit wall', exact: true }).click();
  await expect(editWallPanel(page)).toBeVisible();
  await expect(row(page, 'Single switch')).toHaveAttribute('data-selected', 'true');
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
  await expect(editWallPanel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  expect(await stayedPut()).toBe(true);
  // None of the opening and closing was an undo step: the one step left is adding the switch,
  // a wall edit, which planning's Undo does not reach (G5) and Edit wall's does.
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await openEditWall(page);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('closing Edit wall from inside the panel returns focus to the top bar’s Edit wall button (G8)', async ({ page }) => {
  const errors = await open(page);
  // Escape straight after opening: focus is on the panel's heading, which goes with the panel.
  let panel = await openEditWall(page);
  await expect(panel.getByRole('heading', { name: 'Edit wall' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(editWallButton(page)).toBeFocused();
  // And with focus on one of the panel's buttons.
  await page.keyboard.press('Enter');
  panel = editWallPanel(page);
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Rail', exact: true }).or(panel.getByRole('button', { name: 'Done', exact: true })).first().focus();
  await page.keyboard.press('Escape');
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(editWallButton(page)).toBeFocused();

  // Done, by the keyboard and by the pointer.
  await page.keyboard.press('Enter');
  panel = editWallPanel(page);
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Done', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(editWallButton(page)).toBeFocused();
  await openEditWall(page);
  await editWallPanel(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(editWallButton(page)).toBeFocused();

  // With focus on the canvas, Escape closes the panel and focus stays where it was.
  await openEditWall(page);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(page.getByTestId('canvas')).toBeFocused();
  expect(errors).toEqual([]);
});

test('a locked wall feature shows the default cursor in planning, and the move cursor only in Edit wall (G8)', async ({ page }) => {
  const errors = await open(page);
  await addWallFeature(page, 'switch-single');
  await addWallFeature(page, 'door');
  const cursors = (): Promise<string[]> =>
    fixtures(page).evaluateAll((els) => [...new Set(els.flatMap((el) => [el, ...el.querySelectorAll('*')].map((node) => getComputedStyle(node).cursor)))]);
  expect(await cursors()).toEqual(['default']);
  await openEditWall(page);
  expect(await cursors()).toEqual(['move']);
  await closeEditWall(page);
  expect(await cursors()).toEqual(['default']);
  expect(errors).toEqual([]);
});

test('Edit wall on the example room', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPlanner(page, { wall: 'example' });
  await openEditWall(page);
  await selectRow(page, 'Thermostat');
  await expect(row(page, 'Thermostat')).toBeInViewport();
  await expect(readouts(page)).toHaveCount(4);
  // The thermostat is 3 3/8" square, 135 1/8" along: its right edge is 7" short of the door's opening.
  await expect(readout(page, 'right').locator('text')).toHaveText('7"');
  await page.mouse.move(0, 0);
  await screenshot(page, 'edit-wall.png');
});
