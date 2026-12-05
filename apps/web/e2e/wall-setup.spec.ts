import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { WALL_FEATURES } from '../src/doc/presets';
import { addWallFeature, canvasSettled, clearSavedWalls, closeEditWall, editWallButton, editWallPanel, gotoBlankWall, onboardingPanel, openEditWall, pressAndDrag, showAnySizes } from './helpers';

/**
 * The planner's two states. Planning (the default): wall features (doors, windows, switches,
 * vents, custom fixtures) are part of the wall, so they can be selected and read but not
 * added, moved, edited or removed. Edit wall (the Edit wall panel is open, or onboarding is
 * on its room step): they behave as anything else on the wall does.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)) });
}

const SX_PER_INCH = 16;
const NOTE = 'Part of the wall. Change it in Edit wall.';

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const plate = (page: Page): Locator => page.locator('svg [data-kind="fixture"][data-type="fixture"] [data-part="body"]');
const opening = (page: Page): Locator => page.locator('svg [data-type="door"] [data-part="opening"]');
/** The inspector's own way to the Edit wall panel, shown for a selected wall feature. */
const editInSetup = (page: Page): Locator => inspector(page).getByRole('button', { name: 'Edit wall', exact: true });
/** The wall's own size fields in the Edit wall panel (a selected feature has a Width of its own further down). */
const wallSize = (page: Page): Locator => editWallPanel(page).getByRole('region', { name: 'Size' });

interface ScreenBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function box(locator: Locator): Promise<ScreenBox> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

/** `box` rounded to a tenth of a pixel, so "has not moved" is an exact comparison. */
async function rectOf(locator: Locator): Promise<ScreenBox> {
  const b = await box(locator);
  const r = (n: number): number => Math.round(n * 10) / 10;
  return { x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) };
}

/** Drags from the middle of `target` by `dx, dy` screen pixels and lets go. */
async function dragBy(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
  const b = await box(target);
  const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await pressAndDrag(page, from, { x: from.x + dx, y: from.y + dy });
  await page.mouse.up();
}

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** A new blank wall with onboarding skipped: planning. */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await expect(onboardingPanel(page)).toBeVisible();
  await closeEditWall(page);
  return errors;
}

const addFrame = async (page: Page): Promise<void> => {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(before + 1);
};

test('wall features are in the library only while Edit wall is open', async ({ page }) => {
  const errors = await openPlanner(page);

  // Planning: gallery pieces and nothing else. No heading, no note, no entry anywhere on the page.
  await showAnySizes(page);
  await expect(library(page).getByRole('button', { name: 'Gallery pieces' })).toBeVisible();
  await expect(library(page).getByText('Wall features')).toHaveCount(0);
  await expect(page.locator('[data-feature]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Door|Return vent|Window|Single switch)\b/ })).toHaveCount(0);
  await expect(library(page).getByText(/door|vent/i)).toHaveCount(0);
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('wall-edit-tag')).toHaveCount(0);

  // Edit wall: the whole list, above the gallery pieces.
  await openEditWall(page);
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('wall-edit-tag')).toHaveText('Editing wall');
  await expect(library(page).getByRole('button', { name: /Wall features|Gallery pieces/ })).toHaveText(['Wall features', 'Gallery pieces']);
  await expect(library(page).locator('[data-feature]')).toHaveCount(WALL_FEATURES.length);
  for (const name of ['Door', 'Single folding door', 'Double folding doors', 'Window', 'Return vent', 'Custom rectangle', 'Custom circle']) {
    await expect(library(page).locator('[data-feature]').getByText(name, { exact: true })).toHaveCount(1);
  }
  // It is the one add list: the panel has none of its own.
  await expect(editWallPanel(page).locator('[data-feature]')).toHaveCount(0);

  // Adding from it works, and selects the feature with every field in its row.
  await library(page).locator('[data-feature="vent-return"]').click();
  await expect(fixtures(page)).toHaveCount(1);
  const row = editWallPanel(page).getByRole('group', { name: 'Return vent' });
  await expect(row).toHaveAttribute('data-selected', 'true');
  await expect(field(row, 'Width')).toHaveValue('20"');

  // Back in planning the entries are gone again.
  await closeEditWall(page);
  await expect(page.locator('[data-feature]')).toHaveCount(0);
  await expect(library(page).getByText('Wall features')).toHaveCount(0);
  await expect(page.getByTestId('wall-edit-tag')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('in planning a switch cannot be dragged, deleted or edited, and says where it can be', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'switch-single');
  await expect(fixtures(page)).toHaveCount(1);
  const before = await rectOf(plate(page));

  // A drag that starts on it draws a marquee, as on empty wall, and leaves it where it was.
  const at = await box(plate(page));
  const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  await pressAndDrag(page, from, { x: from.x + 120, y: from.y - 60 });
  await expect(page.locator('svg [data-part="marquee"]')).toHaveCount(1);
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);
  expect(await rectOf(plate(page))).toEqual(before);
  await page.mouse.up();
  expect(await rectOf(plate(page))).toEqual(before);
  await expect(outlines(page)).toHaveCount(0);

  // A click selects it: the outline, a padlock, and no move cursor.
  await plate(page).click();
  await expect(outlines(page)).toHaveCount(1);
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(1);
  expect(await fixtures(page).evaluate((el) => getComputedStyle(el).cursor)).toBe('default');

  // Delete, Backspace and the arrows leave it alone.
  for (const key of ['Delete', 'Backspace', 'ArrowRight', 'Shift+ArrowUp']) await page.keyboard.press(key);
  await expect(fixtures(page)).toHaveCount(1);
  expect(await rectOf(plate(page))).toEqual(before);

  // The inspector shows what it is, read-only, with the way to change it.
  const panel = inspector(page);
  await expect(panel.getByRole('heading', { name: 'Single switch' })).toBeVisible();
  await expect(field(panel, 'Name')).toHaveValue('Single switch');
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue('45 3/4"');
  await expect(field(panel, 'Width')).toHaveValue('2 3/4"');
  await expect(field(panel, 'Height')).toHaveValue('4 1/2"');
  // The switch's own fields: the wall's Look heads the inspector whatever is selected.
  const own = panel.getByRole('textbox').and(page.locator(':not([data-testid="look-section"] *)'));
  await expect(own).toHaveCount(5);
  for (const box of await own.all()) await expect(box).toBeDisabled();
  await expect(panel.getByTestId('wall-feature-note')).toHaveText(NOTE);
  await expect(editInSetup(page)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Remove' })).toHaveCount(0);

  // None of that was an edit: the one undo step is adding the switch. Undo is not a way
  // round the lock either (G5): in planning it stops at that step, and Edit wall undoes it.
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(fixtures(page)).toHaveCount(1);
  await openEditWall(page);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('the inspector’s "Edit wall" opens the panel with the switch selected and in view, where it can be dragged, resized and removed', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'switch-single');
  await addWallFeature(page, 'outlet');
  await plate(page).first().click();
  await expect(inspector(page).getByRole('heading', { name: 'Single switch' })).toBeVisible();

  await editInSetup(page).click();
  const setup = editWallPanel(page);
  await expect(setup).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);
  await expect(page.getByTestId('wall-edit-tag')).toBeVisible();
  // Still selected, on the wall and in the panel, and no longer padlocked.
  await expect(outlines(page)).toHaveCount(1);
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(0);
  const row = setup.getByRole('group', { name: 'Single switch' });
  await expect(row).toHaveAttribute('data-selected', 'true');
  // Its row is far down the one column: it has been scrolled into view.
  await expect(row).toBeInViewport();
  await expect(row.getByRole('button', { name: 'Single switch' })).toHaveAttribute('aria-pressed', 'true');
  // Its full fields are there, enabled; the other feature is a compact row that selects on click.
  for (const name of ['Name', 'Left edge, from left wall', 'Bottom edge, from floor', 'Width', 'Height']) await expect(field(row, name)).toBeEnabled();
  const other = setup.getByRole('group', { name: 'Outlet' });
  await expect(other.getByRole('textbox')).toHaveCount(0);
  await other.getByRole('button', { name: 'Outlet' }).click();
  await expect(field(other, 'Width')).toBeEnabled();
  await expect(row.getByRole('textbox')).toHaveCount(0);
  await row.getByRole('button', { name: 'Single switch' }).click();
  await screenshot(page, 'wall-setup-editing.png');

  // Now it drags. (Cmd/Ctrl held: a wall feature snaps to guides like a piece does, and this
  // is about the drag alone. The snapping is in edit-wall.spec.ts.)
  await canvasSettled(page);
  const before = await box(plate(page).first());
  await page.keyboard.down('ControlOrMeta');
  await dragBy(page, plate(page).first(), 90, -45);
  await page.keyboard.up('ControlOrMeta');
  const moved = await box(plate(page).first());
  // On the 1/8" grid, so within a pixel of where the pointer went.
  expect(Math.abs(moved.x - before.x - 90)).toBeLessThan(1.5);
  expect(Math.abs(moved.y - before.y + 45)).toBeLessThan(1.5);
  await expect(field(row, 'Left edge, from left wall')).not.toHaveValue('70 5/8"');

  // Its size is edited here, and so are its name and where it is.
  await type(field(row, 'Width'), '4');
  await expect(plate(page).first()).toHaveAttribute('width', String(4 * SX_PER_INCH));
  await type(field(row, 'Left edge, from left wall'), '30');
  await expect(plate(page).first()).toHaveAttribute('x', String(30 * SX_PER_INCH));
  await type(field(row, 'Name'), 'Dimmer');
  await expect(layers(page).getByRole('button', { name: 'Dimmer' })).toBeVisible();

  // And it is removed here; one undo restores it.
  await setup.getByRole('group', { name: 'Dimmer' }).getByRole('button', { name: 'Remove' }).click();
  await expect(fixtures(page)).toHaveCount(1);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(2);
  await layers(page).getByRole('button', { name: 'Dimmer' }).click();
  await expect(field(setup.getByRole('group', { name: 'Dimmer' }), 'Width')).toHaveValue('4"');
  // The Delete key removes a selected one too, in this state.
  await page.keyboard.press('Delete');
  await expect(layers(page).getByRole('button', { name: 'Dimmer' })).toHaveCount(0);
  await expect(fixtures(page)).toHaveCount(1);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('closing Edit wall, by Done or by Escape, locks the wall features again', async ({ page }) => {
  await openPlanner(page);
  await addWallFeature(page, 'switch-single');

  /** Tries a drag, Delete and an arrow on the switch, and says whether any of them did anything. */
  const unchangedBy = async (): Promise<boolean> => {
    const before = await rectOf(plate(page));
    await dragBy(page, plate(page), 70, -30);
    await plate(page).click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    const there = (await fixtures(page).count()) === 1;
    return there && JSON.stringify(await rectOf(plate(page))) === JSON.stringify(before);
  };

  // Done.
  const setup = await openEditWall(page);
  await dragBy(page, plate(page), 40, 0);
  await setup.getByRole('button', { name: 'Done' }).click();
  await expect(setup).toHaveCount(0);
  await canvasSettled(page);
  expect(await unchangedBy()).toBe(true);
  await expect(inspector(page).getByTestId('wall-feature-note')).toBeVisible();

  // Escape: with something selected it clears the selection first; the second one leaves.
  await openEditWall(page);
  await plate(page).click();
  await expect(outlines(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
  await expect(setup).toBeVisible();
  // In a text field Escape belongs to the field, and never leaves.
  await field(wallSize(page), 'Width').fill('20');
  await field(wallSize(page), 'Width').press('Escape');
  await expect(field(wallSize(page), 'Width')).toHaveValue('144"');
  await field(wallSize(page), 'Width').press('Escape');
  await expect(setup).toBeVisible();
  // A gesture in flight takes the Escape too.
  await page.getByTestId('canvas').focus();
  const wall = await box(wallRect(page));
  await pressAndDrag(page, { x: wall.x + 30, y: wall.y + 30 }, { x: wall.x + 90, y: wall.y + 80 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(setup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(setup).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  expect(await unchangedBy()).toBe(true);

  // Closing keeps what was selected: a feature selected in Edit wall is still selected, now read-only.
  await openEditWall(page);
  await plate(page).click();
  await closeEditWall(page);
  await expect(outlines(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Single switch' })).toBeVisible();
  await expect(field(inspector(page), 'Width')).toBeDisabled();

  // The top bar's button closes as well as opens, and none of the coming and going was an undo step.
  await editWallButton(page).click();
  await expect(setup).toBeVisible();
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'true');
  await editWallButton(page).click();
  await expect(setup).toHaveCount(0);
  // The two steps there are (both edits to the wall) are undone in Edit wall (G5).
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await editWallButton(page).click();
  await undo(page).click();
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});

test('a frame and a door selected together: a drag, an arrow and Delete act on the frame only', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'door');
  await addFrame(page);
  const frame = items(page).first();
  const door = await rectOf(opening(page));

  // Shift-click adds the door to the selection, on the canvas as in the Layers panel.
  await frame.click();
  await opening(page).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(2);
  const summary = inspector(page).getByTestId('selection-summary');
  await expect(summary.getByRole('heading', { name: '2 pieces selected' })).toBeVisible();
  await expect(summary.getByTestId('wall-feature-note')).toHaveText('1 wall feature is part of the wall and stays put.');
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(1);

  const before = await box(frame);
  await dragBy(page, frame, 60, -40);
  const dragged = await box(frame);
  // The frame went with the pointer (give or take a smart guide's pull).
  expect(dragged.x - before.x).toBeGreaterThan(45);
  expect(dragged.y - before.y).toBeLessThan(-25);
  expect(await rectOf(opening(page))).toEqual(door);
  await expect(outlines(page)).toHaveCount(2);

  // Shift+arrow nudges by 1": the frame goes, the door stays.
  const wall = await box(wallRect(page));
  const pxPerInch = wall.width / 144;
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await box(frame)).x - dragged.x).toBeCloseTo(2 * pxPerInch, 0);
  expect(await rectOf(opening(page))).toEqual(door);

  // Each of those was one step on the frame alone.
  await undo(page).click();
  await expect.poll(async () => (await box(frame)).x).toBeCloseTo(dragged.x, 0);
  await undo(page).click();
  await expect.poll(async () => (await box(frame)).x).toBeCloseTo(before.x, 0);
  expect(await rectOf(opening(page))).toEqual(door);

  // Delete removes the frame and leaves the door, still selected.
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(0);
  await expect(fixtures(page)).toHaveCount(1);
  expect(await rectOf(opening(page))).toEqual(door);
  await expect(inspector(page).getByRole('heading', { name: 'Door' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('what a locked door is measured to can still be chosen in planning, and moves nothing', async ({ page }) => {
  await openPlanner(page);
  await addWallFeature(page, 'door');
  const door = await rectOf(opening(page));
  await layers(page).getByRole('button', { name: 'Door' }).click();
  const panel = inspector(page);
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('7 1/2"');
  await expect(field(panel, 'Left edge, from left wall')).toBeDisabled();
  await expect(panel.getByRole('combobox', { name: 'Type' })).toBeDisabled();

  // 144" wall, 36" door at 7 1/2": its right edge is 100 1/2" from the right wall, its center 25 1/2" along.
  await panel.getByRole('radio', { name: 'Right edge, from right wall' }).click();
  await expect(field(panel, 'Right edge, from right wall')).toHaveValue('100 1/2"');
  await expect(field(panel, 'Right edge, from right wall')).toBeDisabled();
  await expect(panel.getByRole('radio', { name: 'Right edge, from right wall' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('radio', { name: 'Center, from left wall' }).click();
  await expect(field(panel, 'Center, from left wall')).toHaveValue('25 1/2"');
  expect(await rectOf(opening(page))).toEqual(door);

  // The choice is saved with the wall and is its own undo step, as for any piece.
  await undo(page).click();
  await expect(field(panel, 'Right edge, from right wall')).toHaveValue('100 1/2"');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await layers(page).getByRole('button', { name: 'Door' }).click();
  await expect(field(inspector(page), 'Right edge, from right wall')).toHaveValue('100 1/2"');
  expect(await rectOf(opening(page))).toEqual(door);
});

test('gallery pieces can still be added, moved and removed while Edit wall is open', async ({ page }) => {
  await openPlanner(page);
  await addFrame(page);
  await addWallFeature(page, 'door');
  await openEditWall(page);
  const frame = items(page).first();

  const before = await box(frame);
  await dragBy(page, frame, 70, -35);
  const moved = await box(frame);
  expect(moved.x - before.x).toBeGreaterThan(55);
  expect(moved.y - before.y).toBeLessThan(-20);
  await expect(outlines(page)).toHaveCount(1);

  // With the door: in Edit wall both move, the door along the floor only.
  const door = await box(opening(page));
  await opening(page).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(2);
  await dragBy(page, frame, 40, -20);
  expect(Math.abs((await box(frame)).x - moved.x - 40)).toBeLessThan(1.5);
  expect(Math.abs((await box(opening(page))).x - door.x - 40)).toBeLessThan(1.5);
  expect((await box(opening(page))).y).toBeCloseTo(door.y, 0);

  // The library still hands out gallery pieces (folded away under the wall features until
  // asked for), and Delete still removes one.
  await expect(library(page).locator('[data-piece]')).toHaveCount(0);
  await library(page).getByRole('button', { name: 'Gallery pieces' }).click();
  await addFrame(page);
  await expect(items(page)).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(1);
});

test('a new wall opens with the wall open for editing, and a reload while planning stays in planning', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  // Nobody asked: a wall made just now starts in onboarding, on the step where the wall is
  // set up. Wall features can be added there, as in Edit wall, though the top bar's button
  // is not pressed: this is not that panel.
  const setup = onboardingPanel(page);
  await expect(setup.getByText('Step 1 of 2')).toBeVisible();
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('wall-edit-tag')).toHaveText('Editing wall');
  await expect(library(page).locator('[data-feature="door"]')).toBeVisible();
  await addWallFeature(page, 'door');
  await expect(setup).toBeVisible();
  await closeEditWall(page);

  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(fixtures(page)).toHaveCount(1);
  await expect(inspector(page)).toBeVisible();
  await expect(setup).toHaveCount(0);
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(editWallButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-feature]')).toHaveCount(0);
  // And the door is locked.
  await canvasSettled(page);
  const door = await rectOf(opening(page));
  await dragBy(page, opening(page), 80, 0);
  expect(await rectOf(opening(page))).toEqual(door);
  await opening(page).click();
  await expect(editInSetup(page)).toBeVisible();

  // A reload while Edit wall is open comes back to planning too: the state is not saved with the wall.
  await openEditWall(page);
  await page.reload();
  await expect(inspector(page)).toBeVisible();
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(setup).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Layers panel lists wall features in their own group, padlocked while planning', async ({ page }) => {
  await openPlanner(page);
  await addFrame(page);
  await addWallFeature(page, 'door');
  await addWallFeature(page, 'vent-return');

  await expect(layers(page).getByRole('heading', { name: 'Wall features' })).toBeVisible();
  const rows = layers(page).getByRole('list', { name: 'Wall features on this wall' }).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.getByRole('button')).toHaveText(['Door', 'Return vent']);
  for (const row of await rows.all()) {
    await expect(row).toHaveAttribute('data-locked', 'true');
    await expect(row.locator('[data-part="lock"] svg')).toBeVisible();
    await expect(row.locator('[data-part="lock"]')).toHaveAttribute('title', NOTE);
  }
  // A row still selects its feature, and Shift-click adds to the selection.
  await rows.getByRole('button', { name: 'Return vent' }).click();
  await expect(inspector(page).getByRole('heading', { name: 'Return vent' })).toBeVisible();
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(1);
  await layers(page).getByRole('button', { name: 'Frame 1' }).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(2);
  await rows.getByRole('button', { name: 'Door' }).click();
  await expect(inspector(page).getByRole('heading', { name: 'Door' })).toBeVisible();
  await screenshot(page, 'wall-setup-planning.png');

  // In Edit wall the padlocks are gone.
  await openEditWall(page);
  await expect(rows).toHaveCount(2);
  await expect(layers(page).locator('[data-part="lock"]')).toHaveCount(0);
  await expect(rows.first()).not.toHaveAttribute('data-locked');
});
