import { expect, test, type Locator, type Page } from '@playwright/test';
import { addWallFeature, canvasSettled, clearSavedWalls, editWallPanel, openEditWall, openPlanner, pieceRects, pressAndDrag, setWallField, showAnySizes } from './helpers';

/**
 * G6: wall features and the wall are not left in impossible states without saying so.
 * A feature's typed position has to keep it on the wall (casing included); the wall can be
 * made smaller under what is on it, and then every feature that no longer fits is flagged
 * and nothing is moved; and the wall cannot be made lower than its own trim.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const wallSize = (page: Page): Locator => page.getByTestId('wall-size');
const row = (page: Page, name: string): Locator => editWallPanel(page).getByRole('group', { name, exact: true });
const selectRow = (page: Page, name: string): Promise<void> => row(page, name).getByRole('button', { name, exact: true }).click();
/** The two position boxes of the feature whose row is unfolded: across, then up. */
const position = (page: Page, name: string): Locator => row(page, name).getByTestId('position-fields').getByRole('textbox');
const warning = (page: Page): Locator => editWallPanel(page).getByTestId('off-wall-warning');
const canvasMarks = (page: Page): Locator => page.locator('svg [data-off-wall-for]');
const listMarks = (page: Page): Locator => editWallPanel(page).locator('[data-part="off-wall"]');

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** The wall's own Width and Height boxes, under Size (a selected feature has a Width and a Height of its own). */
const size = (page: Page): Locator => editWallPanel(page).getByRole('region', { name: 'Size' });

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPlanner(page);
  return errors;
}

test('a typed position that would put a wall feature off the wall is refused with a reason, casing included', async ({ page }) => {
  const errors = await open(page);
  await openEditWall(page);
  await setWallField(size(page), 'Width', '24');
  await expect(wallSize(page)).toHaveText('24" × 96"');
  await canvasSettled(page);
  await addWallFeature(page, 'switch-single');
  const across = position(page, 'Single switch').nth(0);
  const up = position(page, 'Single switch').nth(1);
  const before = [await across.inputValue(), await up.inputValue()];

  // 9999" on a 24" wall.
  await type(across, '9999');
  await expect(across).toHaveAttribute('aria-invalid', 'true');
  await expect(row(page, 'Single switch').getByRole('alert')).toHaveText("That puts Single switch off the wall. It has to stay between the wall's two ends (24\" apart).");
  await expect(canvasMarks(page)).toHaveCount(0);
  await across.press('Escape');
  await expect(across).toHaveValue(before[0] ?? '');
  // And up through the ceiling.
  await type(up, '9999');
  await expect(row(page, 'Single switch').getByRole('alert')).toHaveText('That puts Single switch off the wall. It has to stay between the floor and the ceiling (96").');
  await up.press('Escape');
  await expect(up).toHaveValue(before[1] ?? '');

  // The last place that fits: its 2 3/4" against the wall's end.
  await type(across, '21 1/4');
  await expect(across).toHaveValue('21 1/4"');
  await expect(across).toHaveAttribute('aria-invalid', 'false');
  await type(across, '21 3/8');
  await expect(across).toHaveAttribute('aria-invalid', 'true');
  await across.press('Escape');

  // A door is held with its casing: a 36" opening with 3 1/2" casing needs 43" of wall.
  await setWallField(size(page), 'Width', '144');
  await canvasSettled(page);
  await addWallFeature(page, 'door');
  const doorX = position(page, 'Door').nth(0);
  await type(doorX, '0');
  await expect(row(page, 'Door').getByRole('alert')).toHaveText("That puts Door off the wall. It has to stay between the wall's two ends (144\" apart), casing included.");
  await type(doorX, '3 1/2');
  await expect(doorX).toHaveValue('3 1/2"');
  await expect(doorX).toHaveAttribute('aria-invalid', 'false');
  await type(doorX, '104 5/8');
  await expect(doorX).toHaveAttribute('aria-invalid', 'true');
  await type(doorX, '104 1/2');
  await expect(doorX).toHaveValue('104 1/2"');
  await expect(listMarks(page)).toHaveCount(0);
  await expect(canvasMarks(page)).toHaveCount(0);

  // A drag stops in the same place: pulled far to the left, the casing meets the wall's end.
  const opening = await page.locator('svg [data-type="door"] [data-part="opening"]').boundingBox();
  if (opening === null) throw new Error('no door');
  const from = { x: opening.x + opening.width / 2, y: opening.y + opening.height / 2 };
  await pressAndDrag(page, from, { x: from.x - 900, y: from.y });
  await page.mouse.up();
  await expect(doorX).toHaveValue('3 1/2"');
  await expect(canvasMarks(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('shrinking the wall under features and pieces flags each feature that no longer fits and says how many are outside; nothing is moved', async ({ page }) => {
  const errors = await open(page);
  // A frame at 120", then a door at 100" and a switch at 80".
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  const left = inspector(page).getByRole('textbox', { name: 'Left edge, from left wall', exact: true });
  await type(left, '120');
  await expect(left).toHaveValue('120"');
  const panel = await openEditWall(page);
  await addWallFeature(page, 'door');
  await type(position(page, 'Door').nth(0), '100');
  await addWallFeature(page, 'switch-single');
  await type(position(page, 'Single switch').nth(0), '80');
  await expect(position(page, 'Single switch').nth(0)).toHaveValue('80"');
  await expect(warning(page)).toHaveCount(0);
  await expect(listMarks(page)).toHaveCount(0);
  await expect(canvasMarks(page)).toHaveCount(0);
  const piecesBefore = await pieceRects(page);

  // 90" wide: the door (opening from 100") and the frame are outside; the switch still fits.
  await setWallField(size(page), 'Width', '90');
  await expect(wallSize(page)).toHaveText('90" × 96"');
  await expect(warning(page)).toHaveText('1 wall feature and 1 piece are now outside the wall. Nothing was moved.');
  await expect(row(page, 'Door')).toHaveAttribute('data-off-wall', 'true');
  await expect(row(page, 'Door').locator('[data-part="off-wall"]')).toHaveText('Off the wall');
  await expect(row(page, 'Single switch')).not.toHaveAttribute('data-off-wall', 'true');
  await expect(canvasMarks(page)).toHaveCount(1);
  await expect(canvasMarks(page).locator('text')).toHaveText('Off the wall');

  // 70" wide: the switch too.
  await setWallField(size(page), 'Width', '70');
  await expect(warning(page)).toHaveText('2 wall features and 1 piece are now outside the wall. Nothing was moved.');
  await expect(listMarks(page)).toHaveCount(2);
  await expect(canvasMarks(page)).toHaveCount(2);

  // Nothing was moved or deleted.
  await expect(fixtures(page)).toHaveCount(2);
  expect(await pieceRects(page)).toEqual(piecesBefore);
  await selectRow(page, 'Door');
  await expect(position(page, 'Door').nth(0)).toHaveValue('100"');
  await selectRow(page, 'Single switch');
  await expect(position(page, 'Single switch').nth(0)).toHaveValue('80"');

  // The marks show in planning as well, and go when the wall is big enough again.
  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(canvasMarks(page)).toHaveCount(2);
  await openEditWall(page);
  // A feature brought back onto the wall loses its mark.
  await selectRow(page, 'Single switch');
  await type(position(page, 'Single switch').nth(0), '40');
  await expect(warning(page)).toHaveText('1 wall feature and 1 piece are now outside the wall. Nothing was moved.');
  await expect(listMarks(page)).toHaveCount(1);
  await setWallField(size(page), 'Width', '144');
  await expect(warning(page)).toHaveCount(0);
  await expect(listMarks(page)).toHaveCount(0);
  await expect(canvasMarks(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the wall cannot be made lower than its trim', async ({ page }) => {
  const errors = await open(page);
  const panel = await openEditWall(page);
  const height = size(page).getByRole('textbox', { name: 'Height', exact: true });
  await panel.getByRole('checkbox', { name: 'Baseboard' }).check();
  await setWallField(panel, 'Baseboard height', '8');
  await panel.getByRole('checkbox', { name: 'Chair rail' }).check();
  await setWallField(panel, 'Chair rail height', '36');

  await type(height, '30');
  await expect(height).toHaveAttribute('aria-invalid', 'true');
  await expect(size(page).getByRole('alert')).toHaveText('The wall can\'t be lower than its chair rail (36")');
  await expect(wallSize(page)).toHaveText('144" × 96"');
  // Exactly as tall as the tallest trim is allowed.
  await type(height, '36');
  await expect(wallSize(page)).toHaveText('144" × 36"');
  await expect(height).toHaveAttribute('aria-invalid', 'false');
  // With the chair rail gone, the baseboard is what is in the way.
  await panel.getByRole('checkbox', { name: 'Chair rail' }).uncheck();
  await type(height, '6');
  await expect(size(page).getByRole('alert')).toHaveText('The wall can\'t be lower than its baseboard (8")');
  await expect(wallSize(page)).toHaveText('144" × 36"');
  expect(errors).toEqual([]);
});
