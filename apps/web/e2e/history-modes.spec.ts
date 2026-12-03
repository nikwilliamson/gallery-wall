import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, closeEditWall, gotoBlankWall, openEditWall, setWallField, skipSetup, showAnySizes } from './helpers';

/**
 * G5: undo history is partitioned by mode. In planning, Undo and Redo step through the
 * edits to the pieces and stop at an edit to the wall; while the wall is open for editing
 * it is the other way round. Undo is never a way around the wall lock.
 */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const wallSize = (page: Page): Locator => page.getByTestId('wall-size');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page): Locator => page.getByRole('button', { name: 'Redo' });
const notice = (page: Page): Locator => page.getByTestId('canvas-notice');
const tooltip = (page: Page): Locator => page.getByRole('tooltip');

const OPEN_TO_UNDO = 'Open Edit wall to undo changes to the wall.';
const CLOSE_TO_UNDO = 'Close Edit wall to undo changes to your pieces.';
const OPEN_TO_REDO = 'Open Edit wall to redo changes to the wall.';
const CLOSE_TO_REDO = 'Close Edit wall to redo changes to your pieces.';

/** A button that is refused: disabled to assistive tech, still hoverable, and it says why. */
async function expectRefused(page: Page, button: Locator, why: string): Promise<void> {
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await expect(button).toBeDisabled();
  // Off it first: a tooltip a click dismissed does not come back until the pointer has left.
  await leaveTooltip(page);
  await button.hover();
  await expect(tooltip(page)).toHaveText(why);
  await leaveTooltip(page);
}

/**
 * Moves the pointer off a button whose tooltip is showing and waits for the tooltip to go.
 * The tooltip follows the pointer after it has left the button (so it can be moved onto),
 * which takes a second move to notice.
 */
async function leaveTooltip(page: Page): Promise<void> {
  const canvas = await page.getByTestId('canvas').boundingBox();
  if (canvas === null) throw new Error('no canvas');
  await page.mouse.move(canvas.x + 20, canvas.y + canvas.height - 60);
  await page.mouse.move(canvas.x + 30, canvas.y + canvas.height - 70, { steps: 3 });
  await expect(tooltip(page)).toHaveCount(0);
}

/**
 * A wall set up with features: 120" wide, a 4" baseboard, a door and a switch (four wall
 * edits, made on onboarding's room step), then planning, with one frame added (a planning
 * edit).
 */
async function setUpWallThenAddFrame(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  const panel = await gotoBlankWall(page);
  await setWallField(panel, 'Width', '120');
  await expect(wallSize(page)).toHaveText('120" × 96"');
  for (const feature of ['door', 'switch-single']) await library(page).locator(`[data-feature="${feature}"]`).click();
  await expect(fixtures(page)).toHaveCount(2);
  await skipSetup(page);
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  return errors;
}

/** Everything about the wall that undo must not reach from planning. */
async function wallState(page: Page): Promise<unknown> {
  return {
    size: await wallSize(page).textContent(),
    fixtures: await fixtures(page).evaluateAll((els) =>
      els.map((el) => [el.getAttribute('data-id'), el.getAttribute('data-type'), el.querySelector('[data-part="body"], rect')?.getAttribute('x') ?? null]),
    ),
  };
}

test('in planning, Undo takes back the frame and then stops: the wall and its features are untouched, and the button says why', async ({ page }) => {
  const errors = await setUpWallThenAddFrame(page);
  const before = await wallState(page);
  await page.getByTestId('canvas').focus();

  // The first Cmd/Ctrl+Z removes the frame.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(items(page)).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);

  // The rest do nothing but say why.
  for (let i = 0; i < 6; i++) await page.keyboard.press('ControlOrMeta+z');
  await expect(notice(page)).toHaveText(OPEN_TO_UNDO);
  await expect(fixtures(page)).toHaveCount(2);
  expect(await wallState(page)).toEqual(before);
  await expectRefused(page, undo(page), OPEN_TO_UNDO);
  // A click that gets through to it does nothing either.
  await undo(page).click({ force: true });
  expect(await wallState(page)).toEqual(before);

  // Redo is the frame's, and is allowed.
  await expect(redo(page)).toBeEnabled();
  await redo(page).hover();
  await expect(tooltip(page)).toContainText('Redo: Add');
  await redo(page).click();
  await leaveTooltip(page);
  await expect(items(page)).toHaveCount(1);
  await expect(undo(page)).toBeEnabled();
  await expect(undo(page)).not.toHaveAttribute('aria-disabled', 'true');

  // The same after a reload? No: history is per visit. But the wall is as it was left.
  expect(await wallState(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('in Edit wall, Undo stops at an edit to the pieces, and steps through the wall’s own edits once that is out of the way', async ({ page }) => {
  const errors = await setUpWallThenAddFrame(page);

  // The frame's add is the newest step: with the wall open it cannot be skipped over.
  const panel = await openEditWall(page);
  await expectRefused(page, undo(page), CLOSE_TO_UNDO);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notice(page)).toHaveText(CLOSE_TO_UNDO);
  await expect(items(page)).toHaveCount(1);
  await expect(fixtures(page)).toHaveCount(2);

  // Undone from planning, it is out of the way.
  await closeEditWall(page);
  await undo(page).click();
  await expect(items(page)).toHaveCount(0);
  await expectRefused(page, undo(page), OPEN_TO_UNDO);

  // Now Edit wall can undo its own: the switch, the door, then the width.
  await openEditWall(page);
  await expect(undo(page)).toBeEnabled();
  await expect(undo(page)).not.toHaveAttribute('aria-disabled', 'true');
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(1);
  await undo(page).click();
  await expect(fixtures(page)).toHaveCount(0);
  await undo(page).click();
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await canvasSettled(page);
  // Nothing left: plainly disabled, with no reason to give.
  await expect(undo(page)).toBeDisabled();
  await expect(undo(page)).not.toHaveAttribute('aria-disabled', 'true');

  // Redo, mirrored. In planning the wall's steps are refused…
  await closeEditWall(page);
  await expectRefused(page, redo(page), OPEN_TO_REDO);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(notice(page)).toHaveText(OPEN_TO_REDO);
  await expect(wallSize(page)).toHaveText('144" × 96"');
  await expect(fixtures(page)).toHaveCount(0);

  // …in Edit wall they go back on, and it stops at the frame…
  await openEditWall(page);
  await redo(page).click();
  await expect(wallSize(page)).toHaveText('120" × 96"');
  await redo(page).click();
  await redo(page).click();
  await expect(fixtures(page)).toHaveCount(2);
  await expectRefused(page, redo(page), CLOSE_TO_REDO);
  await expect(items(page)).toHaveCount(0);

  // …which planning redoes.
  await closeEditWall(page);
  await redo(page).click();
  await expect(items(page)).toHaveCount(1);
  await expect(redo(page)).toBeDisabled();
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an edit made in Edit wall after planning is undone there, and the pieces under it wait for planning', async ({ page }) => {
  const errors = await setUpWallThenAddFrame(page);
  const panel = await openEditWall(page);
  await setWallField(panel, 'Width', '130');
  await expect(wallSize(page)).toHaveText('130" × 96"');
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(wallSize(page)).toHaveText('120" × 96"');
  // Next is the frame's add.
  await expectRefused(page, undo(page), CLOSE_TO_UNDO);
  await expect(items(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});
