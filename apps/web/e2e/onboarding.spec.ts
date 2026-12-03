/**
 * Onboarding: what a wall made in this visit opens in. Step 1 sets up the room, starting
 * from the example room (or a blank wall); step 2 chooses the frames, and can be skipped.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, editWallPanel, fileCommand, onboardingPanel, screenshot } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const frames = (page: Page): Locator => page.locator('svg [data-kind="item"][data-type="frame"]');
const tv = (page: Page): Locator => page.locator('svg [data-kind="item"][data-type="tv"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page): Locator => page.getByRole('button', { name: 'Redo' });
const wallSize = (page: Page): Locator => page.getByTestId('wall-size');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
/** One row of the frame picker, by the piece as the library lists it: `8 × 10 frame`, `Round mirror`. */
const pick = (page: Page, name: string): Locator => onboardingPanel(page).getByRole('group', { name, exact: true });
const quantity = (page: Page, name: string): Locator => pick(page, name).getByRole('textbox', { name: 'Quantity' });
const total = (page: Page): Locator => onboardingPanel(page).getByTestId('picker-total');
const addToWall = (page: Page): Locator => onboardingPanel(page).getByRole('button', { name: 'Add to wall' });
/** The frames step opens on "Real frames"; the generic sizes (and the custom size, and the other kinds) are under "Any size". */
const anySize = (page: Page): Promise<void> => onboardingPanel(page).getByRole('tab', { name: /^Any size/ }).click();

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** A first visit: no saved walls, so the planner makes one and opens it in onboarding. */
async function firstRun(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./#/');
  await expect(onboardingPanel(page).getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Step 2 with the test's six pieces chosen: 3 × 8×10, 2 × 11×14 landscape and one custom 13" × 19". */
async function chooseSix(page: Page): Promise<void> {
  const panel = onboardingPanel(page);
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(panel.getByRole('heading', { name: 'Choose your frames' })).toBeVisible();
  await expect(total(page)).toHaveText('No pieces yet');
  await anySize(page);
  // Three 8 × 10s by the plus button.
  for (let i = 0; i < 3; i++) await pick(page, '8 × 10 frame').getByRole('button', { name: 'More' }).click();
  await expect(quantity(page, '8 × 10 frame')).toHaveValue('3');
  // Two 11 × 14s, typed, and turned on their side.
  await quantity(page, '11 × 14 frame').fill('2');
  await pick(page, '11 × 14 frame').getByRole('button', { name: 'Landscape' }).click();
  await expect(pick(page, '11 × 14 frame').getByRole('button', { name: 'Landscape' })).toHaveAttribute('aria-pressed', 'true');
  await expect(pick(page, '11 × 14 frame')).toContainText('14 × 11');
  // One frame of a size the library does not list.
  const custom = panel.getByRole('group', { name: 'Add a custom size' });
  await type(field(custom, 'Width'), '13');
  await type(field(custom, 'Height'), '19');
  await panel.getByRole('button', { name: 'Add custom size' }).click();
  await expect(pick(page, '13" × 19" custom frame').getByRole('textbox', { name: 'Quantity' })).toHaveValue('1');
  await expect(total(page)).toHaveText('6 pieces');
}

/** Each frame's outer size as drawn, `w×h` in inches, sorted. */
const frameSizes = (page: Page): Promise<string[]> =>
  frames(page).evaluateAll((els) =>
    els
      .map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        return `${Number(m?.getAttribute('width')) / 16}x${Number(m?.getAttribute('height')) / 16}`;
      })
      .sort(),
  );

/** Where the TV hangs, as its own position fields say (it is selected to read them, then let go). */
async function tvPosition(page: Page): Promise<string[]> {
  await layers(page).getByRole('button', { name: 'TV 1', exact: true }).click();
  const panel = inspector(page);
  await expect(panel.getByRole('heading', { name: 'TV 1' })).toBeVisible();
  const at = [await field(panel, 'Left edge, from left wall').inputValue(), await field(panel, 'Bottom edge, from floor').inputValue()];
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  return at;
}

test('a first run opens "Set up your room" with the example room: 280" × 99", five wall features, a locked TV, centerline 58"', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  // Step 1 of 2, beside the live wall, in the inspector's place.
  await expect(panel.getByText('Step 1 of 2')).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Wall name' })).toHaveValue('Untitled wall');
  await expect(undo(page)).toBeDisabled();
  // One sentence on why wall features matter.
  await expect(panel.getByText('pieces are arranged around them, and flagged when they get too close')).toBeVisible();

  // The example room is the starting point, already applied.
  await expect(panel.getByRole('button', { name: 'Start from the example room' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Start from a blank wall' })).toHaveAttribute('aria-pressed', 'false');
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await page.mouse.move(0, 0);
  await screenshot(page, 'onboarding-room.png');
  // The panel is the Edit wall controls, pre-filled from it.
  await expect(panel.getByRole('heading', { level: 4 })).toHaveCount(0);
  const size = panel.getByRole('region', { name: 'Size' });
  await expect(field(size, 'Width')).toHaveValue('280"');
  await expect(field(size, 'Height')).toHaveValue('99"');
  await expect(panel.getByRole('checkbox', { name: 'Baseboard', exact: true })).toBeChecked();
  await expect(field(panel, 'Baseboard height')).toHaveValue('6"');
  await expect(panel.getByRole('checkbox', { name: 'Crown', exact: true })).not.toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Chair rail', exact: true })).not.toBeChecked();
  const spacing = panel.getByRole('region', { name: 'Spacing' });
  await expect(field(spacing, 'Minimum gap')).toHaveValue('2"');
  await expect(field(spacing, 'Edge margin')).toHaveValue('3"');
  await expect(field(spacing, 'Fixture clearance')).toHaveValue('3"');
  await expect(field(spacing, 'Centerline height')).toHaveValue('58"');
  await expect(page.locator('svg [data-guide="centerline"]')).toHaveAttribute('y1', String((99 - 58) * 16));

  // Five wall features, on the wall and in the panel, editable here.
  await expect(fixtures(page)).toHaveCount(5);
  const rows = panel.getByRole('list', { name: 'On this wall' }).getByRole('group');
  expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual(['Door', 'Single switch', 'Thermostat', 'Folding doors', 'Return vent']);
  await expect(rows.locator('[data-part="kind"]')).toHaveText(['Door', 'Fixture', 'Fixture', 'Folding doors', 'Fixture']);
  await expect(library(page).locator('[data-feature="door"]')).toBeVisible();
  await expect(page.getByTestId('wall-edit-tag')).toHaveText('Editing wall');
  const door = panel.getByRole('group', { name: 'Door', exact: true });
  await door.getByRole('button', { name: 'Door', exact: true }).click();
  await expect(field(door, 'Left edge, from left wall')).toHaveValue('145 1/2"');
  await expect(field(door, 'Width')).toHaveValue('32"');
  await expect(field(door, 'Height')).toHaveValue('80"');
  await expect(field(door, 'Casing')).toHaveValue('2"');
  const folding = panel.getByRole('group', { name: 'Folding doors', exact: true });
  await folding.getByRole('button', { name: 'Folding doors', exact: true }).click();
  await expect(folding.getByRole('combobox', { name: 'Type' })).toHaveValue('double-folding');
  await expect(field(folding, 'Left edge, from left wall')).toHaveValue('20 3/4"');
  await expect(field(folding, 'Width')).toHaveValue('48"');
  const vent = panel.getByRole('group', { name: 'Return vent', exact: true });
  await vent.getByRole('button', { name: 'Return vent', exact: true }).click();
  await expect(field(vent, 'Width')).toHaveValue('20"');
  await expect(field(vent, 'Height')).toHaveValue('20"');
  const thermostat = panel.getByRole('group', { name: 'Thermostat', exact: true });
  await thermostat.getByRole('button', { name: 'Thermostat', exact: true }).click();
  await expect(field(thermostat, 'Width')).toHaveValue('3 3/8"');
  await expect(field(thermostat, 'Height')).toHaveValue('3 3/8"');

  // The TV is the one gallery piece, and it is locked. No frames.
  await expect(items(page)).toHaveCount(1);
  await expect(tv(page)).toHaveCount(1);
  await expect(frames(page)).toHaveCount(0);
  await expect(layers(page).getByRole('switch', { name: 'Lock TV 1' })).toBeChecked();
  // Nothing on it collides to begin with, and none of that reading was an edit.
  await expect(marks(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('"Start from a blank wall" gives 144" × 96" with no features or pieces, and asks first once the wall has been changed', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  const blank = panel.getByRole('button', { name: 'Start from a blank wall' });
  const example = panel.getByRole('button', { name: 'Start from the example room' });
  const confirm = page.getByRole('alertdialog');

  // Nothing changed yet: it just happens.
  await blank.click();
  await expect(confirm).toHaveCount(0);
  await expect(blank).toHaveAttribute('aria-pressed', 'true');
  await expect(example).toHaveAttribute('aria-pressed', 'false');
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await expect(fixtures(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(0);
  await expect(panel.getByText('Nothing added yet.')).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: 'Baseboard', exact: true })).not.toBeChecked();
  // The blank wall has the same 58" centerline.
  await expect(field(panel, 'Centerline height')).toHaveValue('58"');
  // It is the same wall, replaced, not an edit to undo.
  await expect(undo(page)).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Wall name' })).toHaveValue('Untitled wall');
  await expect(panel.getByText('Step 1 of 2')).toBeVisible();

  // And back, still with nothing to lose.
  await example.click();
  await expect(confirm).toHaveCount(0);
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await expect(fixtures(page)).toHaveCount(5);
  await expect(items(page)).toHaveCount(1);

  // Once something has been changed, either button asks first. Cancel keeps the wall.
  await type(field(panel.getByRole('region', { name: 'Size' }), 'Width'), "20'");
  await expect(wallSize(page)).toHaveText('240" × 99"');
  await blank.click();
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('heading')).toHaveText('Start again from a blank wall?');
  await expect(confirm).toContainText('cannot be undone');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(wallSize(page)).toHaveText('240" × 99"');
  await expect(fixtures(page)).toHaveCount(5);
  // The one already applied asks too: it would put the room back as it started.
  await example.click();
  await expect(confirm.getByRole('heading')).toHaveText('Start again from the example room?');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(wallSize(page)).toHaveText('240" × 99"');

  // Confirmed, the wall is replaced and the history goes with it: one confirmation, no second question.
  await blank.click();
  await confirm.getByRole('button', { name: 'Start again' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await expect(fixtures(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();

  // The blank wall is what is saved, and what a reload opens, in planning.
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(inspector(page)).toBeVisible();
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await expect(fixtures(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('"Choose your frames": six pieces added and arranged in one go; none collides, the TV stays put, and one undo takes it all back', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  await chooseSix(page);
  // Wall features cannot be changed on this step: the library is back to gallery pieces.
  await expect(library(page).locator('[data-feature]')).toHaveCount(0);
  await expect(page.getByTestId('wall-edit-tag')).toHaveCount(0);
  // The picker fits the panel: nothing scrolls sideways.
  expect(await panel.locator('[data-step="frames"]').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(panel.getByRole('checkbox', { name: 'Arrange them on the wall for me' })).toBeChecked();
  await page.mouse.move(0, 0);
  await screenshot(page, 'onboarding-frames.png');

  await addToWall(page).click();
  // Onboarding ends in planning, with the result of the arrangement in the panel.
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await expect(inspector(page).getByTestId('layout-status')).toContainText('Arranged 6 pieces.');
  await expect(inspector(page).getByTestId('layout-status')).toContainText('1 locked piece stayed put.');
  await canvasSettled(page);

  // Six frames of the sizes chosen, with the TV: seven pieces, and not one collision mark.
  await expect(frames(page)).toHaveCount(6);
  await expect(items(page)).toHaveCount(7);
  expect(await frameSizes(page)).toEqual(['13x19', '14x11', '14x11', '8x10', '8x10', '8x10']);
  await expect(marks(page)).toHaveCount(0);
  await expect(page.locator('svg [data-kind="item"][data-collision]')).toHaveCount(0);
  // The new pieces are the selection.
  await expect(outlines(page)).toHaveCount(6);
  await expect(inspector(page).getByRole('heading', { name: '6 pieces selected' })).toBeVisible();
  // They were moved off the row the library drops pieces in: arranged, not just added.
  const bottoms = await frames(page).evaluateAll((els) => els.map((el) => Number(el.querySelector('[data-part="moulding"]')?.getAttribute('y')) + Number(el.querySelector('[data-part="moulding"]')?.getAttribute('height'))));
  expect(new Set(bottoms).size).toBeGreaterThan(1);
  // The TV is where the room has it.
  expect(await tvPosition(page)).toEqual(['183 1/2"', '28 7/8"']);

  // ONE undo step: the pieces and their arrangement go together, and nothing is left to undo.
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  await expect(tv(page)).toHaveCount(1);
  await expect(undo(page)).toBeDisabled();
  // One redo puts all six back, arranged as they were.
  await redo(page).click();
  await expect(frames(page)).toHaveCount(6);
  await expect(marks(page)).toHaveCount(0);
  await expect(redo(page)).toBeDisabled();
  expect(await tvPosition(page)).toEqual(['183 1/2"', '28 7/8"']);

  // Saved as arranged; a reload opens planning, not onboarding.
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(7);
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Choose your frames: two real frames and two generic sizes are added and arranged in one go', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  // "Real frames" comes first: the retailers' list, as the library has it, where a size is a click.
  await expect(panel.getByRole('tab', { name: /^Real frames/ })).toHaveAttribute('aria-selected', 'true');
  await panel.getByRole('searchbox', { name: 'Search frames' }).fill('abel black');
  // The list's search is its own: the Library's, beside it, is untouched.
  await expect(library(page).getByRole('searchbox', { name: 'Search frames' })).toHaveValue('');
  const abel = (size: string): Locator => panel.getByRole('button', { name: new RegExp(`^Abel Black Picture Frame, ${size},`) });
  await abel('8 × 10').click();
  await abel('5 × 7').click();
  await abel('5 × 7').click();
  // Two sizes of one product are two rows of the chosen frames, in the order chosen, each with its count; the sizes say so too.
  const chosen = panel.getByRole('region', { name: 'Chosen frames' });
  await expect(chosen.locator('[data-row]')).toHaveCount(2);
  expect(await chosen.locator('[data-row]').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual([
    'Abel Black Picture Frame, Black, 8 × 10',
    'Abel Black Picture Frame, Black, 5 × 7',
  ]);
  await expect(chosen.getByRole('group', { name: /5 × 7/ }).getByRole('textbox', { name: 'Quantity' })).toHaveValue('2');
  await expect(abel('5 × 7')).toHaveAccessibleName(/, 2 chosen$/);
  await expect(total(page)).toHaveText('3 pieces');
  // A real frame comes off with its bin (the minus at one), and keyboard focus moves to the same control of the next row.
  await chosen.getByRole('group', { name: /8 × 10/ }).getByRole('button', { name: 'Remove' }).click();
  await expect(chosen.locator('[data-row]')).toHaveCount(1);
  await expect(chosen.getByRole('group', { name: /5 × 7/ }).getByRole('button', { name: 'Fewer' })).toBeFocused();
  // Past twenty of one frame the chip says so beside the total, and adds nothing.
  await chosen.getByRole('group', { name: /5 × 7/ }).getByRole('textbox', { name: 'Quantity' }).fill('20');
  await abel('5 × 7').click();
  await expect(panel.getByTestId('picker-note')).toHaveText('Up to 20 of one frame.');
  await expect(chosen.getByRole('group', { name: /5 × 7/ }).getByRole('textbox', { name: 'Quantity' })).toHaveValue('20');
  await chosen.getByRole('group', { name: /5 × 7/ }).getByRole('textbox', { name: 'Quantity' }).fill('2');
  await abel('8 × 10').click();
  await chosen.getByRole('group', { name: /8 × 10/ }).getByRole('button', { name: 'Landscape' }).click();
  await expect(chosen.getByRole('group', { name: /10 × 8/ })).toBeVisible();
  // Two generic sizes beside them; the tabs count what is chosen in each.
  await anySize(page);
  await pick(page, '8 × 10 frame').getByRole('button', { name: 'More' }).click();
  await pick(page, '11 × 14 frame').getByRole('button', { name: 'More' }).click();
  await expect(panel.getByRole('tab', { name: /^Real frames\s*, 3 chosen/ })).toBeVisible();
  await expect(panel.getByRole('tab', { name: /^Any size\s*, 2 chosen/ })).toBeVisible();
  await expect(total(page)).toHaveText('5 pieces');
  await pick(page, '11 × 14 frame').getByRole('button', { name: 'Fewer' }).click();
  await expect(total(page)).toHaveText('4 pieces');

  await addToWall(page).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page).getByTestId('layout-status')).toContainText('Arranged 4 pieces.');
  await canvasSettled(page);
  // The real frames are the sizes chosen, one of them on its side, and they carry their product.
  await expect(frames(page)).toHaveCount(4);
  const sizes = await frameSizes(page);
  expect(sizes).toContain('8x10');
  expect(sizes.filter((size) => Number(size.split('x')[0]) > Number(size.split('x')[1]))).toHaveLength(1);
  await expect(marks(page)).toHaveCount(0);
  await layers(page).getByRole('button', { name: 'Frame 1', exact: true }).click();
  await expect(inspector(page).getByRole('region', { name: 'Product' })).toHaveCount(0);
  await layers(page).getByRole('button', { name: 'Frame 3', exact: true }).click();
  await expect(inspector(page).getByRole('region', { name: 'Product' }).locator('[data-part="product-name"]')).toHaveText('Abel Black Picture Frame');
  // One undo takes all four back.
  await undo(page).click();
  await expect(frames(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('with "Arrange them on the wall for me" off, the six pieces are added where the library would put them, selected', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  await chooseSix(page);
  await panel.getByRole('checkbox', { name: 'Arrange them on the wall for me' }).uncheck();
  await addToWall(page).click();

  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await expect(frames(page)).toHaveCount(6);
  await expect(items(page)).toHaveCount(7);
  expect(await frameSizes(page)).toEqual(['13x19', '14x11', '14x11', '8x10', '8x10', '8x10']);
  // Selected, all six, and nothing was arranged.
  await expect(outlines(page)).toHaveCount(6);
  await expect(inspector(page).getByRole('heading', { name: '6 pieces selected' })).toBeVisible();
  await expect(inspector(page).getByTestId('layout-status')).toHaveCount(0);
  // Dropped along the centerline row, side by side from the middle out (L2): no two sit square on each other
  // (the same corner, or the same centre), and none overlaps or crowds another.
  const boxes = await frames(page).evaluateAll((els) =>
    els.map((el) => {
      const m = el.querySelector('[data-part="moulding"]');
      const n = (name: string): number => Number(m?.getAttribute(name));
      return { x: n('x'), y: n('y'), w: n('width'), h: n('height') };
    }),
  );
  expect(new Set(boxes.map((b) => `${b.x},${b.y}`)).size).toBe(6);
  expect(new Set(boxes.map((b) => `${2 * b.x + b.w},${2 * b.y + b.h}`)).size).toBe(6);
  // Each is centred on the 58" centerline of the 99" wall.
  expect(new Set(boxes.map((b) => Math.round(b.y + b.h / 2)))).toEqual(new Set([(99 - 58) * 16]));
  await expect(marks(page)).toHaveCount(0);
  // None of them was dropped on the locked TV.
  await expect(tv(page)).not.toHaveAttribute('data-collision');

  // One undo step.
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Skip at step 2 adds nothing, and Skip setup at step 1 leaves the example room in planning', async ({ page }) => {
  const errors = await firstRun(page);
  await chooseSix(page);
  const panel = onboardingPanel(page);
  // Back keeps what was chosen.
  await panel.getByRole('button', { name: 'Back' }).click();
  await expect(panel.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  await expect(library(page).locator('[data-feature="door"]')).toBeVisible();
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(total(page)).toHaveText('6 pieces');
  // The frames step opens on its first tab again; the sizes are where they were left.
  await expect(panel.getByRole('tab', { name: /^Real frames/ })).toHaveAttribute('aria-selected', 'true');
  await anySize(page);
  await expect(quantity(page, '8 × 10 frame')).toHaveValue('3');

  // Skip: the six chosen are not added.
  await panel.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await expect(items(page)).toHaveCount(1);
  await expect(frames(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await expect(fixtures(page)).toHaveCount(5);

  // A second new wall, skipped at step 1: the example room, in planning, its features locked.
  await fileCommand(page, 'New wall');
  await expect(onboardingPanel(page).getByText('Step 1 of 2')).toBeVisible();
  await onboardingPanel(page).getByRole('button', { name: 'Skip setup' }).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await expect(fixtures(page)).toHaveCount(5);
  await expect(items(page)).toHaveCount(1);
  await expect(tv(page)).toHaveCount(1);
  const summary = page.getByTestId('wall-summary');
  await expect(summary.locator('[data-part="size"]')).toHaveText('280" × 99"');
  await expect(summary.locator('[data-part="centerline"]')).toHaveText('58"');
  await expect(summary.locator('[data-part="features"]')).toHaveText('5');
  await expect(library(page).locator('[data-feature]')).toHaveCount(0);
  await expect(layers(page).locator('[data-part="lock"]')).toHaveCount(5);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('File → New wall starts onboarding again from the example room; a reload during planning does not', async ({ page }) => {
  const errors = await firstRun(page);
  // The first wall: made blank, renamed and skipped.
  await onboardingPanel(page).getByRole('button', { name: 'Start from a blank wall' }).click();
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await onboardingPanel(page).getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  const name = page.getByRole('textbox', { name: 'Wall name' });
  await name.fill('First wall');
  await name.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  // A reload while planning opens planning.
  await page.reload();
  await expect(inspector(page)).toBeVisible();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(name).toHaveValue('First wall');
  await expect(wallSize(page)).toHaveText('144" × 96"');

  // New wall: onboarding again, step 1, on the example room, with an empty picker.
  await fileCommand(page, 'New wall');
  const panel = onboardingPanel(page);
  await expect(panel.getByText('Step 1 of 2')).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Set up your room' })).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Start from the example room' })).toHaveAttribute('aria-pressed', 'true');
  await expect(name).toHaveValue('Untitled wall');
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await expect(fixtures(page)).toHaveCount(5);
  await expect(tv(page)).toHaveCount(1);
  await expect(undo(page)).toBeDisabled();
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(total(page)).toHaveText('No pieces yet');
  await expect(addToWall(page)).toBeDisabled();

  // A reload in the middle of onboarding does not resume it: the new wall opens in planning as it stands.
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(inspector(page)).toBeVisible();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(name).toHaveValue('Untitled wall');
  await expect(wallSize(page)).toHaveText('280" × 99"');
  await expect(fixtures(page)).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('the picker counts from 0 to 20 a row and adds at most 60 pieces at once, saying so when there are more', async ({ page }) => {
  const errors = await firstRun(page);
  const panel = onboardingPanel(page);
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await anySize(page);
  const problem = panel.getByTestId('picker-problem');

  // A row goes from 0 to 20, by the buttons or typed; anything else typed is not taken.
  const row = pick(page, '6 × 8 frame');
  await expect(row.getByRole('button', { name: 'Fewer' })).toBeDisabled();
  await quantity(page, '6 × 8 frame').fill('99');
  await expect(quantity(page, '6 × 8 frame')).toHaveValue('20');
  await expect(row.getByRole('button', { name: 'More' })).toBeDisabled();
  await row.getByRole('button', { name: 'Fewer' }).click();
  await expect(quantity(page, '6 × 8 frame')).toHaveValue('19');
  await quantity(page, '6 × 8 frame').fill('1x');
  await expect(quantity(page, '6 × 8 frame')).toHaveValue('19');
  await quantity(page, '6 × 8 frame').fill('20');
  await expect(total(page)).toHaveText('20 pieces');

  // Sixty is fine.
  await quantity(page, '8 × 10 frame').fill('20');
  await quantity(page, '11 × 14 frame').fill('20');
  await expect(total(page)).toHaveText('60 pieces');
  await expect(problem).toHaveCount(0);
  await expect(addToWall(page)).toBeEnabled();

  // The other kinds are folded under "More pieces", and count towards the same total.
  await expect(pick(page, 'Round mirror')).toHaveCount(0);
  await panel.getByRole('button', { name: 'More pieces' }).click();
  for (const heading of ['Canvases', 'Mirrors', 'TV', 'Shelves', 'Objects']) await expect(panel.getByRole('heading', { name: heading, exact: true, level: 4 })).toBeVisible();
  await pick(page, 'Round mirror').getByRole('button', { name: 'More' }).click();
  await quantity(page, '12 × 16 canvas').fill('3');
  await expect(total(page)).toHaveText('64 pieces');
  await expect(problem).toHaveText('That is 64 pieces. Up to 60 can be added at once: take 4 off, and add the rest from the library afterwards.');
  await expect(addToWall(page)).toBeDisabled();
  // Nothing was added.
  await expect(items(page)).toHaveCount(1);

  // Taking four off clears it.
  await quantity(page, '12 × 16 canvas').fill('0');
  await pick(page, 'Round mirror').getByRole('button', { name: 'Fewer' }).click();
  await expect(total(page)).toHaveText('60 pieces');
  await expect(problem).toHaveCount(0);
  await expect(addToWall(page)).toBeEnabled();
  expect(errors).toEqual([]);
});
