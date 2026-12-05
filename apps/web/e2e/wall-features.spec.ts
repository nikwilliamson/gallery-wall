import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { formatShapeSize } from '../src/doc/display';
import { DOOR_DEFAULTS, FIXTURE_PRESETS, WALL_FEATURES, WINDOW_DEFAULTS } from '../src/doc/presets';
import { addWallFeature, canvasSettled, closeEditWall, editWallButton, editWallPanel, gotoBlankWall, onboardingPanel, openEditWall, showAnySizes } from './helpers';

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

/** Whichever panel has the wall's controls: Edit wall, or onboarding on its room step. One or the other, never both. */
const wallPanel = (page: Page): Locator => editWallPanel(page).or(onboardingPanel(page));
/** The wall's own size fields: there are two boxes called Width while a feature is selected, so each is asked for by its section. */
const sizeSection = (page: Page): Locator => wallPanel(page).getByRole('region', { name: 'Size' });
/** The selected feature's row under Wall features, which holds every one of its fields. */
const selectedRow = (page: Page): Locator => wallPanel(page).locator('[data-added][data-selected="true"]');
const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
/** Anything left of the layout zone that used to be drawn: there should be none. */
const zone = (page: Page): Locator => page.locator('svg [data-zone], svg [data-part="zone"], svg [data-part="zone-label"]');
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

async function openNewWall(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await expect(onboardingPanel(page)).toBeVisible();
  return errors;
}

/** A new blank wall with onboarding skipped: the plain planner. */
async function openPlanner(page: Page): Promise<string[]> {
  const errors = await openNewWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Adds a wall feature from the library. The list is only there while the wall is open for editing: open Edit wall first. */
const addFromLibrary = (page: Page, feature: string): Promise<void> =>
  library(page).locator(`[data-feature="${feature}"]`).click();

/** One feature's row under Wall features; selected, it holds that feature's fields. */
const row = (page: Page, name: string): Locator => wallPanel(page).getByRole('group', { name, exact: true });
const selectRow = (page: Page, name: string): Promise<void> => row(page, name).getByRole('button', { name, exact: true }).click();

test('a new wall opens in onboarding, and setting up the room leaves the wall with its fixtures', async ({ page }) => {
  const errors = await openNewWall(page);
  const w = onboardingPanel(page);
  // Onboarding sits beside the canvas in place of the inspector; the wall stays visible.
  await expect(inspector(page)).toHaveCount(0);
  await expect(w.getByText('Step 1 of 2')).toBeVisible();
  await expect(w.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  await expect(undo(page)).toBeDisabled();

  // Everything about the wall is on this one step. Size: 12' x 8'.
  await type(field(sizeSection(page), 'Width'), "12'");
  await type(field(sizeSection(page), 'Height'), "8'");
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');

  // Trim: a 5" baseboard, which counts as a keep-out and is hatched.
  await w.getByRole('checkbox', { name: 'Baseboard', exact: true }).check();
  await type(field(w, 'Baseboard height'), '5');
  await expect(page.locator('svg [data-trim="baseboard"]')).toHaveAttribute('data-keep-out', 'true');
  await expect(page.locator('svg [data-trim="baseboard"] [data-part="keep-out-hatch"]')).toHaveCount(1);

  // Doors, windows and switches, each with its position. One sentence says why they matter.
  await expect(w.getByRole('heading', { name: 'Wall features' })).toBeVisible();
  await expect(w.getByText('pieces are arranged around them, and flagged when they get too close')).toBeVisible();
  await expect(fixtures(page)).toHaveCount(0);
  // They are added from the library, which has them while the wall is open for editing; the panel lists what was added.
  await expect(w.locator('[data-feature]')).toHaveCount(0);
  for (const feature of ['door', 'switch-single', 'vent-supply']) await addFromLibrary(page, feature);
  await expect(fixtures(page)).toHaveCount(3);
  await expect(w.getByRole('list', { name: 'On this wall' }).getByRole('group')).toHaveCount(3);

  // The selected one shows its fields: select each in turn and set where it is.
  const door = { x: 8, width: 36, casing: 3.5 };
  await selectRow(page, 'Door');
  await type(field(row(page, 'Door'), 'Left edge, from left wall'), String(door.x));
  // Its size is here too, not left for later.
  await expect(field(row(page, 'Door'), 'Width')).toHaveValue('36"');
  await expect(field(row(page, 'Door'), 'Casing')).toHaveValue('3 1/2"');
  // The switch by its edges: a 2 3/4" × 4 1/2" plate centered 56" along and 48" up.
  await selectRow(page, 'Single switch');
  await expect(row(page, 'Door').getByRole('textbox')).toHaveCount(0);
  await type(field(row(page, 'Single switch'), 'Left edge, from left wall'), '54.625');
  await type(field(row(page, 'Single switch'), 'Bottom edge, from floor'), '45.75');
  // The vent by its center, which is one click away.
  await selectRow(page, 'Supply vent');
  const vent = row(page, 'Supply vent');
  await vent.getByRole('radio', { name: 'Center, from left wall' }).click();
  await type(field(vent, 'Center, from left wall'), '110');
  await expect(field(vent, 'Center, from left wall')).toHaveValue('110"');

  // On to the frames, which this wall skips: planning, with the wall as it was set up.
  await w.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(w.getByText('Step 2 of 2')).toBeVisible();
  await expect(w.getByRole('heading', { name: 'Choose your frames' })).toBeVisible();
  await w.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  // Nothing was left selected by the skip: the inspector sums the wall up.
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall-summary').locator('[data-part="features"]')).toHaveText('3');
  await expect(page.getByTestId('wall-summary').locator('[data-part="size"]')).toHaveText('144" × 96"');

  // Three fixtures, all subdued, each with a clearance halo.
  await expect(fixtures(page)).toHaveCount(3);
  const opacities = await fixtures(page).evaluateAll((els) => els.map((el) => Number(el.getAttribute('opacity'))));
  expect(opacities).toHaveLength(3);
  for (const opacity of opacities) {
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
  }
  await expect(page.locator('svg [data-halo-for]')).toHaveCount(3);
  expect(await fixtures(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-type')))).toEqual([
    'door',
    'fixture',
    'fixture',
  ]);
  // The door is drawn as casing around an opening.
  await expect(page.locator('svg [data-type="door"] [data-part="casing"]')).toHaveCount(1);
  await expect(page.locator('svg [data-type="door"] [data-part="opening"]')).toHaveAttribute('width', String(door.width * SX_PER_INCH));

  // No layout zone is drawn: pieces go around the door. The centerline is still there.
  await expect(zone(page)).toHaveCount(0);
  await expect(page.getByText(/layout zone/i)).toHaveCount(0);
  await expect(page.locator('svg [data-guide="centerline"]')).toHaveCount(1);

  // The layers panel lists them by name, and a row selects its fixture.
  await expect(layers(page).getByRole('button')).toHaveText(['Door', 'Single switch', 'Supply vent']);
  await layers(page).getByRole('button', { name: 'Single switch' }).click();
  await expect(layers(page).getByRole('button', { name: 'Single switch' })).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector(page).getByRole('heading', { name: 'Single switch' })).toBeVisible();
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  await screenshot(page, 'm1.2-fixtures.png');

  // Leaving onboarding was not an undo step: the last one is the last edit made in it. That
  // is a wall edit, so planning's Undo stops short of it (G5) and Edit wall's takes it back.
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await openEditWall(page);
  await undo(page).click();
  await closeEditWall(page);
  await expect(fixtures(page)).toHaveCount(3);
  await layers(page).getByRole('button', { name: 'Supply vent' }).click();
  await expect(field(inspector(page), 'Center, from left wall')).not.toHaveValue('110"');

  // Saved, and not offered again after a reload.
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(fixtures(page)).toHaveCount(3);
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(editWallPanel(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('onboarding steps on and back and can be skipped; Edit wall then opens from the top bar as one panel', async ({ page }) => {
  await openNewWall(page);
  const o = onboardingPanel(page);
  await expect(o.getByText('Step 1 of 2')).toBeVisible();
  await expect(o.getByRole('button', { name: 'Back' })).toHaveCount(0);

  // A value with an error has not been saved, so Next stays on the step until it is fixed.
  await field(sizeSection(page), 'Width').fill('-3');
  await o.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(o.getByText('Step 1 of 2')).toBeVisible();
  await expect(o.getByRole('alert')).toHaveText('Enter a size greater than zero');
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  await field(sizeSection(page), 'Width').press('Escape');
  await o.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(o.getByText('Step 2 of 2')).toBeVisible();
  await o.getByRole('button', { name: 'Back' }).click();
  await expect(o.getByText('Step 1 of 2')).toBeVisible();

  await o.getByRole('button', { name: 'Skip setup' }).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: 'Wall', exact: true })).toBeVisible();
  await expect(undo(page)).toBeDisabled();

  // Edit wall is one panel: no steps, no Back, no Next.
  await editWallButton(page).click();
  const w = editWallPanel(page);
  await expect(w).toBeVisible();
  await expect(w.getByText(/Step \d/)).toHaveCount(0);
  await expect(w.getByRole('button', { name: /Back|Next/ })).toHaveCount(0);
  // The same rule for Done: a field with an error keeps the panel open.
  await field(sizeSection(page), 'Width').fill('-3');
  await w.getByRole('button', { name: 'Done' }).click();
  await expect(w).toBeVisible();
  await expect(w.getByRole('alert')).toHaveText('Enter a size greater than zero');
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  await field(sizeSection(page), 'Width').press('Escape');
  await w.getByRole('button', { name: 'Done' }).click();
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});

test('in Edit wall the library lists every wall feature at the size in the preset table', async ({ page }) => {
  await openPlanner(page);
  const rows = library(page).locator('[data-feature]');
  // Planning has none of them; Edit wall has them all.
  await expect(rows).toHaveCount(0);
  await openEditWall(page);
  const panel = selectedRow(page);

  expect(WALL_FEATURES).toHaveLength(FIXTURE_PRESETS.length + 7);
  await expect(rows).toHaveCount(WALL_FEATURES.length);
  for (const feature of WALL_FEATURES) {
    const row = library(page).locator(`[data-feature="${feature.id}"]`);
    await expect(row).toContainText(feature.name);
    await expect(row.locator('[data-part="size"]')).toHaveText(
      formatShapeSize(feature.shape, feature.width, feature.height, 'imperial'),
    );
  }
  // Spot checks against the real-world sizes, independent of the table.
  await expect(library(page).locator('[data-feature="switch-single"] [data-part="size"]')).toHaveText('2 3/4" × 4 1/2"');
  await expect(library(page).locator('[data-feature="switch-double"] [data-part="size"]')).toHaveText('4 9/16" × 4 1/2"');
  await expect(library(page).locator('[data-feature="vent-return"] [data-part="size"]')).toHaveText('20" × 20"');
  await expect(library(page).locator('[data-feature="smoke-detector"] [data-part="size"]')).toHaveText('5 1/2" dia.');
  await expect(library(page).locator('[data-feature="door"] [data-part="size"]')).toHaveText('36" × 80"');

  // What lands on the wall is that size too, at the preset's conventional height.
  for (const preset of FIXTURE_PRESETS) {
    await addFromLibrary(page, preset.id);
    const body = fixtures(page).last().locator('[data-part="body"]');
    if (preset.shape === 'circle') await expect(body).toHaveAttribute('r', String(preset.width / 2));
    else {
      await expect(body).toHaveAttribute('width', String(preset.width));
      await expect(body).toHaveAttribute('height', String(preset.height));
    }
  }
  await expect(fixtures(page)).toHaveCount(FIXTURE_PRESETS.length);

  // Adding selects the feature, and its row shows every one of its fields.
  await addFromLibrary(page, 'door');
  await expect(field(panel, 'Width')).toHaveValue(`${DOOR_DEFAULTS.width / SX_PER_INCH}"`);
  await expect(field(panel, 'Height')).toHaveValue(`${DOOR_DEFAULTS.height / SX_PER_INCH}"`);
  await expect(field(panel, 'Casing')).toHaveValue('3 1/2"');
  await addFromLibrary(page, 'window');
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue(`${WINDOW_DEFAULTS.sillHeight / SX_PER_INCH}"`);
  await expect(field(panel, 'Height')).toHaveValue(`${WINDOW_DEFAULTS.height / SX_PER_INCH}"`);

  // Metric reformats the list.
  await page.getByRole('radio', { name: 'Metric' }).click();
  await expect(library(page).locator('[data-feature="door"] [data-part="size"]')).toHaveText('914 mm × 2032 mm');
});

test('a custom circle fixture is added, renders as a circle and is edited by diameter', async ({ page }) => {
  await openPlanner(page);
  // Wall features are added and edited in Edit wall; the selected one's fields are in its row.
  await openEditWall(page);
  const panel = selectedRow(page);
  await addFromLibrary(page, 'custom-circle');

  const circle = page.locator('svg [data-kind="fixture"][data-shape="circle"]');
  await expect(circle).toHaveCount(1);
  await expect(circle.locator('circle[data-part="body"]')).toHaveAttribute('r', String(3 * SX_PER_INCH));
  await expect(circle.locator('rect')).toHaveCount(0);
  const shape = await box(circle.locator('circle'));
  expect(shape.width).toBeCloseTo(shape.height, 1);

  // Adding selects it: its row shows a name and a diameter, not a width and height.
  await expect(field(panel, 'Name')).toHaveValue('Custom circle');
  await expect(field(panel, 'Diameter')).toHaveValue('6"');
  await expect(field(panel, 'Width')).toHaveCount(0);
  // Centered on the wall and on the 58" centerline (72" × 58"): by its edges, 3" less each way.
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('69"');
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue('55"');
  await panel.getByRole('radio', { name: 'Center, from left wall' }).click();
  await panel.getByRole('radio', { name: 'Center, from floor' }).click();
  await expect(field(panel, 'Center, from left wall')).toHaveValue('72"');
  await expect(field(panel, 'Center, from floor')).toHaveValue('58"');

  await type(field(panel, 'Diameter'), '10');
  await expect(circle.locator('circle')).toHaveAttribute('r', String(5 * SX_PER_INCH));
  // Resizing keeps the center where it was.
  await expect(field(panel, 'Center, from left wall')).toHaveValue('72"');
  await expect(field(panel, 'Center, from floor')).toHaveValue('58"');
  await type(field(panel, 'Name'), 'Porthole');
  await expect(layers(page).getByRole('button', { name: 'Porthole' })).toBeVisible();

  // A custom rectangle is a rect.
  await addFromLibrary(page, 'custom-rect');
  await expect(page.locator('svg [data-kind="fixture"][data-shape="rect"] rect[data-part="body"]')).toHaveCount(1);
});

test('dragging a switch moves it in one undo step, and fixtures survive a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  // Fixtures move by dragging in Edit wall (in planning they are locked: see wall-setup.spec.ts).
  await openEditWall(page);
  const panel = selectedRow(page);
  await addFromLibrary(page, 'switch-single');
  const plate = page.locator('svg [data-kind="fixture"][data-type="fixture"] [data-part="body"]');
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue('45 3/4"');

  // Clicking empty wall clears the selection; clicking the switch selects it again.
  const wall = await box(wallRect(page));
  await page.mouse.click(wall.x + 20, wall.y + 20);
  await expect(row(page, 'Single switch')).not.toHaveAttribute('data-selected');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(0);
  await plate.click();
  await expect(row(page, 'Single switch')).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);
  // A click is not a move.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('70 5/8"');

  const before = await box(plate);
  const pxPerInch = wall.width / 144;
  const drag = { x: 20 * pxPerInch, y: -10 * pxPerInch };
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + drag.x / 2, before.y + before.height / 2 + drag.y / 2, { steps: 4 });
  // Mid-drag the switch follows the pointer, but the doc has not changed yet.
  expect((await box(plate)).x).toBeGreaterThan(before.x + drag.x / 4);
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await page.mouse.move(before.x + before.width / 2 + drag.x, before.y + before.height / 2 + drag.y, { steps: 4 });
  await page.mouse.up();

  // 20" right and 10" up, landing on the 1/8" grid.
  const after = await box(plate);
  expect(after.x - before.x).toBeCloseTo(drag.x, 0);
  expect(after.y - before.y).toBeCloseTo(drag.y, 0);
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue(/^9[01]( \d\/[248])?"$/);
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue(/^5[56]( \d\/[248])?"$/);
  const movedTo = [await field(panel, 'Left edge, from left wall').inputValue(), await field(panel, 'Bottom edge, from floor').inputValue()];

  // One undo puts it back; a second would remove the switch, so the drag was exactly one step.
  await undo(page).click();
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('70 5/8"');
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue('45 3/4"');
  await expect(fixtures(page)).toHaveCount(1);
  expect((await box(plate)).x).toBeCloseTo(before.x, 0);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue(movedTo[0] ?? '');

  // A door only slides along the floor.
  await addFromLibrary(page, 'door');
  const opening = page.locator('svg [data-type="door"] [data-part="opening"]');
  const doorBefore = await box(opening);
  await page.mouse.move(doorBefore.x + doorBefore.width / 2, doorBefore.y + doorBefore.height / 2);
  await page.mouse.down();
  await page.mouse.move(doorBefore.x + doorBefore.width / 2 + 60, doorBefore.y + doorBefore.height / 2 - 80, { steps: 5 });
  await page.mouse.up();
  const doorAfter = await box(opening);
  expect(doorAfter.x - doorBefore.x).toBeCloseTo(60, 0);
  expect(doorAfter.y).toBeCloseTo(doorBefore.y, 1);

  // Nothing blocks a fixture: the switch can be dropped on top of the door (A-7).
  const plateNow = await box(plate);
  await page.mouse.move(plateNow.x + plateNow.width / 2, plateNow.y + plateNow.height / 2);
  await page.mouse.down();
  await page.mouse.move(doorAfter.x + doorAfter.width / 2, doorAfter.y + doorAfter.height / 2, { steps: 6 });
  await page.mouse.up();
  const onDoor = await box(plate);
  expect(onDoor.x).toBeGreaterThan(doorAfter.x);
  expect(onDoor.x + onDoor.width).toBeLessThan(doorAfter.x + doorAfter.width);
  await undo(page).click();
  expect((await box(plate)).x).toBeCloseTo(plateNow.x, 0);

  // Reload: both fixtures come back where they were left. (Measured in planning, which is what a reload opens.)
  await closeEditWall(page);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  const saved = { plate: await box(plate), door: await box(opening) };
  await page.reload();
  await expect(fixtures(page)).toHaveCount(2);
  await expect(editWallPanel(page)).toHaveCount(0);
  expect((await box(plate)).x).toBeCloseTo(saved.plate.x, 0);
  expect((await box(plate)).y).toBeCloseTo(saved.plate.y, 0);
  expect((await box(opening)).x).toBeCloseTo(saved.door.x, 0);
  await plate.click();
  await expect(field(inspector(page), 'Left edge, from left wall')).toHaveValue(movedTo[0] ?? '');
  await expect(field(inspector(page), 'Bottom edge, from floor')).toHaveValue(movedTo[1] ?? '');
  expect(errors).toEqual([]);
});

test('no layout zone is drawn, and a frame hangs beside and above a door without a warning', async ({ page }) => {
  await openPlanner(page);
  await expect(zone(page)).toHaveCount(0);

  await addWallFeature(page, 'door');
  // Default spot: casing 4" from the corner, so the opening is at 7 1/2" and the casing ends at 47".
  await expect(field(inspector(page), 'Left edge, from left wall')).toHaveValue('7 1/2"');
  await expect(zone(page)).toHaveCount(0);
  await expect(inspector(page).getByText('Gallery pieces keep clear of this, casing included.')).toBeVisible();
  await expect(page.getByText(/layout zone/i)).toHaveCount(0);

  // A 7" x 5" frame beside the door: 4" from the casing is clear of the 3" clearance.
  const panel = inspector(page);
  const frame = items(page).first();
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:6x8"]').click();
  await expect(items(page)).toHaveCount(1);
  await type(field(panel, 'Left edge, from left wall'), '51');
  await type(field(panel, 'Bottom edge, from floor'), '40');
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(panel.getByRole('list', { name: 'Collisions' })).toHaveCount(0);

  // 2" from the casing is too close (amber); on the casing is an overlap (red).
  await type(field(panel, 'Left edge, from left wall'), '49');
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await expect(panel.getByRole('list', { name: 'Collisions' })).toHaveText('Closer than 3" to Door');
  await type(field(panel, 'Left edge, from left wall'), '44');
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await expect(panel.getByRole('list', { name: 'Collisions' })).toHaveText('Overlaps Door');

  // Above the door: the casing tops out at 83 1/2", so 87" up is clear of it, and 92" is clear of the ceiling margin.
  await type(field(panel, 'Left edge, from left wall'), '20');
  await type(field(panel, 'Bottom edge, from floor'), '87');
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  // Removing the door (in Edit wall, the only place it can be) and putting it back leaves the frame alone.
  await layers(page).getByRole('button', { name: 'Door' }).click();
  await expect(inspector(page).getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await inspector(page).getByRole('button', { name: 'Edit wall' }).click();
  await row(page, 'Door').getByRole('button', { name: 'Remove' }).click();
  await expect(fixtures(page)).toHaveCount(0);
  await closeEditWall(page);
  await expect(inspector(page).getByRole('heading', { name: 'Wall', exact: true })).toBeVisible();
  await expect(layers(page).getByRole('button')).toHaveText(['Frame 1']);
  // The door comes back where it was removed: in Edit wall (G5).
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await openEditWall(page);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(1);
  await expect(items(page)).toHaveCount(1);
});

test('trim and spacing settings redraw the wall', async ({ page }) => {
  await openPlanner(page);
  // Trim and spacing are in Edit wall, with the rest of the wall's settings.
  const panel = await openEditWall(page);

  await panel.getByRole('checkbox', { name: 'Chair rail', exact: true }).check();
  await expect(page.locator('svg [data-trim="chairRail"]')).toHaveAttribute('data-keep-out', 'true');
  await panel.getByRole('radio', { name: 'Wainscot' }).click();
  await expect(page.locator('svg [data-trim="wainscot"]')).toHaveCount(1);
  await expect(field(panel, 'Rail thickness')).toHaveCount(0);

  // Trim that is not a keep-out loses its hatch.
  await panel.getByRole('group', { name: 'Chair rail' }).getByRole('checkbox', { name: 'Counts as keep-out' }).uncheck();
  await expect(page.locator('svg [data-trim="wainscot"]')).toHaveAttribute('data-keep-out', 'false');
  await expect(page.locator('svg [data-part="keep-out-hatch"]')).toHaveCount(0);

  await type(field(panel, 'Edge margin'), '6');
  await type(field(panel, 'Centerline height'), '48');
  await expect(field(panel, 'Edge margin')).toHaveValue('6"');
  // The centerline is drawn 48" up a 96" wall: halfway down the svg.
  await expect(page.locator('svg [data-guide="centerline"]')).toHaveAttribute('y1', String(48 * SX_PER_INCH));
  await expect(zone(page)).toHaveCount(0);
  await type(field(panel, 'Fixture clearance'), '0');
  await expect(field(panel, 'Fixture clearance')).toHaveValue('0"');
});

test('invalid trim and door sizes show an error and commit nothing', async ({ page }) => {
  await openPlanner(page);
  const panel = await openEditWall(page);
  const alert = panel.getByRole('alert');

  await panel.getByRole('checkbox', { name: 'Baseboard', exact: true }).check();
  const baseboard = field(panel, 'Baseboard height');
  await expect(baseboard).toHaveValue('4"');
  const drawn = page.locator('svg [data-trim="baseboard"] rect').first();
  await expect(drawn).toHaveAttribute('height', String(4 * SX_PER_INCH));

  for (const [bad, message] of [
    ['-5', 'Enter a size greater than zero'],
    ['0', 'Enter a size greater than zero'],
    ['tall', /./],
    ['200', 'The baseboard can\'t be taller than the wall (96")'],
  ] as const) {
    await type(baseboard, bad);
    await expect(alert).toHaveText(message);
    await expect(baseboard).toHaveAttribute('aria-invalid', 'true');
    await expect(drawn).toHaveAttribute('height', String(4 * SX_PER_INCH));
  }
  await baseboard.press('Escape');
  await expect(baseboard).toHaveValue('4"');
  await expect(alert).toHaveCount(0);

  await type(field(panel, 'Minimum gap'), '-1');
  await expect(alert).toHaveText('Enter a value that is not negative');
  await field(panel, 'Minimum gap').press('Escape');
  await type(field(panel, 'Centerline height'), '100');
  await expect(alert).toHaveText('The centerline has to be below the ceiling (96")');
  await field(panel, 'Centerline height').press('Escape');

  // A door's size is typed in the same panel, in its row, with the same checks.
  const setupAlert = panel.getByRole('alert');
  await addFromLibrary(page, 'door');
  const setup = selectedRow(page);
  const opening = page.locator('svg [data-type="door"] [data-part="opening"]');
  await type(field(setup, 'Width'), '200');
  await expect(setupAlert).toHaveText('A door can\'t be wider than the wall (144")');
  await expect(opening).toHaveAttribute('width', String(36 * SX_PER_INCH));
  await field(setup, 'Width').press('Escape');
  await type(field(setup, 'Height'), '97');
  await expect(setupAlert).toHaveText('A door can\'t be taller than the wall (96")');
  await expect(opening).toHaveAttribute('height', String(80 * SX_PER_INCH));
  await field(setup, 'Height').press('Escape');
  await type(field(setup, 'Left edge, from left wall'), '-4');
  await expect(setupAlert).toHaveText('Enter a value that is not negative');
  await field(setup, 'Left edge, from left wall').press('Escape');
  await expect(setupAlert).toHaveCount(0);

  // Only the two real edits are on the undo stack: adding the door, and switching the baseboard on.
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(0);
  await undo(page).click();
  await expect(page.locator('svg [data-trim="baseboard"]')).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});
