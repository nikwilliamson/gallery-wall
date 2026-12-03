import { expect, test, type Locator, type Page } from '@playwright/test';
import { KEYMAP } from '../src/interaction/keymap';
import { clearSavedWalls, fileCommand, closeEditWall, pieceRects, onboardingPanel, gotoBlankWall, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const rows = (page: Page): Locator => layers(page).locator('button[data-layer-for]');
const row = (page: Page, name: string): Locator => layers(page).getByRole('button', { name, exact: true });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const shortcuts = (page: Page): Locator => page.getByRole('dialog', { name: 'Keyboard shortcuts' });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(onboardingPanel(page)).toBeVisible();
  await closeEditWall(page);
  return errors;
}

/** Three frames, set apart so nothing collides, then nothing selected. Layers lists them front to back: Frame 3, 2, 1. */
async function threeFrames(page: Page): Promise<void> {
  const left = page.getByRole('textbox', { name: 'Left edge, from left wall' });
  for (const [i, x] of [20, 60, 100].entries()) {
    await showAnySizes(page);
    await library(page).locator('[data-piece="frame:8x10"]').click();
    await expect(items(page)).toHaveCount(i + 1);
    await left.fill(String(x));
    await left.press('Enter');
  }
  // Escape in the field belongs to the field: leave it first.
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
}

const rectOf = async (page: Page, index: number): Promise<{ x: number; y: number; w: number; h: number }> => {
  const { x, y, w, h } = (await pieceRects(page))[index] ?? { x: NaN, y: NaN, w: NaN, h: NaN };
  return { x, y, w, h };
};

test('a piece is selected, nudged, rotated, locked, duplicated, grouped and deleted from the Layers panel with the keyboard alone', async ({ page }) => {
  const errors = await openPlanner(page);
  await threeFrames(page);
  await expect(rows(page)).toHaveText(['Frame 3', 'Frame 2', 'Frame 1']);

  // Arrow keys walk the rows while none of them is selected; Home and End go to the ends.
  await rows(page).first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Frame 2')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Frame 1')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Frame 1')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(row(page, 'Frame 3')).toBeFocused();
  await page.keyboard.press('End');
  await expect(row(page, 'Frame 1')).toBeFocused();
  // Walking the list moved nothing.
  expect((await pieceRects(page)).map((r) => r.x)).toEqual([20, 60, 100]);

  // Enter selects the row in focus: the piece is outlined on the wall and the row says so.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Frame 2')).toHaveAttribute('aria-pressed', 'true');
  await expect(outlines(page)).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Inspector' }).getByRole('heading', { name: 'Frame 2' })).toBeVisible();

  // Now the arrows move the piece: 1/8" a press, 1" with Shift. Focus stays on its row.
  const before = await rectOf(page, 1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowDown');
  expect(await rectOf(page, 1)).toEqual({ ...before, x: before.x + 1 / 8, y: before.y + 1 / 8 - 1 });
  await expect(row(page, 'Frame 2')).toBeFocused();

  // R rotates it a quarter turn about its centre.
  await page.keyboard.press('r');
  const turned = await rectOf(page, 1);
  expect([turned.w, turned.h]).toEqual([before.h, before.w]);
  await page.keyboard.press('r');

  // Cmd/Ctrl+L locks it: the arrows no longer move it; again unlocks.
  await page.keyboard.press(`${mod}+l`);
  await expect(layers(page).getByRole('switch', { name: 'Lock Frame 2' })).toHaveAttribute('aria-checked', 'true');
  const locked = await rectOf(page, 1);
  await page.keyboard.press('ArrowRight');
  expect(await rectOf(page, 1)).toEqual(locked);
  await page.keyboard.press(`${mod}+l`);
  await expect(layers(page).getByRole('switch', { name: 'Lock Frame 2' })).toHaveAttribute('aria-checked', 'false');

  // Space selects as Enter does. Escape lets go, and the arrows walk the list again.
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
  await expect(row(page, 'Frame 2')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(row(page, 'Frame 3')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(row(page, 'Frame 3')).toHaveAttribute('aria-pressed', 'true');

  // Cmd/Ctrl+D duplicates it; the copy is the selection.
  await page.keyboard.press(`${mod}+d`);
  await expect(items(page)).toHaveCount(4);
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, 'Frame 4')).toHaveAttribute('aria-pressed', 'true');

  // Cmd/Ctrl+A then Cmd/Ctrl+G groups every piece; Shift ungroups.
  await page.keyboard.press(`${mod}+a`);
  await expect(outlines(page)).toHaveCount(4);
  await page.keyboard.press(`${mod}+g`);
  await expect(layers(page).locator('button[data-layer-kind="group"]')).toHaveCount(1);
  await page.keyboard.press(`${mod}+Shift+g`);
  await expect(layers(page).locator('button[data-layer-kind="group"]')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(4);

  // Delete removes the selected piece, and focus stays in the list, on the row that took its place.
  await page.keyboard.press('Escape');
  await row(page, 'Frame 4').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(3);
  await expect(rows(page)).toHaveText(['Frame 3', 'Frame 2', 'Frame 1']);
  await expect(row(page, 'Frame 3')).toBeFocused();
  // Undo from the keyboard brings it back.
  await page.keyboard.press(`${mod}+z`);
  await expect(items(page)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('a collision is in the row\'s accessible name, and is drawn solid for an overlap and dashed for too close', async ({ page }) => {
  const errors = await openPlanner(page);
  const left = page.getByRole('textbox', { name: 'Left edge, from left wall' });
  // Two frames, the second moved half over the first (added by a click it lands beside it, clear: L2).
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(2);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  const under = (await pieceRects(page))[0];
  if (under === undefined) throw new Error('no frame');
  await left.fill(String(under.x + under.w / 2));
  await left.press('Enter');
  await expect(layers(page).getByRole('button', { name: 'Frame 1 overlaps something', exact: true })).toBeVisible();
  await expect(layers(page).getByRole('button', { name: 'Frame 2 overlaps something', exact: true })).toBeVisible();
  const marks = page.locator('svg [data-collision-for]');
  await expect(marks).toHaveCount(2);
  for (const mark of await marks.all()) {
    await expect(mark).toHaveAttribute('data-severity', 'red');
    await expect(mark).not.toHaveAttribute('stroke-dasharray');
  }
  // The dot in the list is solid for an overlap.
  await expect(layers(page).locator('[data-collision="red"]').first()).toHaveClass(/bg-overlap/);

  // An inch apart is closer than the 2" gap: amber, dashed, and a ring in the list.
  const first = (await pieceRects(page))[0];
  if (first === undefined) throw new Error('no frame');
  await left.fill(String(first.x + first.w + 1));
  await left.press('Enter');
  await expect(layers(page).getByRole('button', { name: 'Frame 2 too close to something', exact: true })).toBeVisible();
  for (const mark of await marks.all()) {
    await expect(mark).toHaveAttribute('data-severity', 'amber');
    await expect(mark).toHaveAttribute('stroke-dasharray', /\d/);
  }
  await expect(layers(page).locator('[data-collision="amber"]').first()).toHaveClass(/border-too-close/);
  // The canvas image's name counts them.
  await expect(page.getByRole('img', { name: /2 pieces, 2 with a collision warning$/ })).toBeVisible();

  // Clear of each other, the names are plain again.
  await left.fill(String(first.x + first.w + 6));
  await left.press('Enter');
  await expect(marks).toHaveCount(0);
  await expect(row(page, 'Frame 2')).toBeVisible();
  await expect(page.getByRole('img', { name: /high, 2 pieces$/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('? opens the keyboard shortcuts, listing every binding in the keymap, and Escape gives focus back', async ({ page }) => {
  const errors = await openPlanner(page);
  await threeFrames(page);
  await rows(page).first().focus();
  await page.keyboard.press('Enter');
  const selected = await pieceRects(page);

  await page.keyboard.press('?');
  const dialog = shortcuts(page);
  await expect(dialog).toBeVisible();
  // One key cap per binding that applies on this platform: generated from the table, so none is missing.
  const platform = process.platform === 'darwin' ? 'mac' : 'other';
  const applies = KEYMAP.filter((b) => b.platform === undefined || b.platform === platform);
  await expect(dialog.locator('kbd')).toHaveCount(applies.length);
  for (const heading of ['Edit', 'Move and arrange', 'Align', 'Groups', 'Help', 'In the Layers panel', 'With the mouse']) {
    await expect(dialog.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  }
  // The modifier is this platform's.
  const undo = dialog.locator('[data-shortcut="Undo"] kbd');
  await expect(undo.locator('[aria-hidden]')).toHaveText(platform === 'mac' ? '⌘Z' : 'Ctrl+Z');
  await expect(undo.locator('.sr-only')).toHaveText(platform === 'mac' ? 'Command Z' : 'Control Z');
  await expect(dialog.locator('[data-shortcut=\'Nudge by 1/8"\'] kbd [aria-hidden]')).toHaveText(['←', '→', '↑', '↓']);

  // Focus is inside the dialog and stays there; keys do not reach the wall behind it.
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  expect(await pieceRects(page)).toEqual(selected);

  // Escape closes it, keeps the selection, and puts focus back on the row it came from.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(1);
  await expect(rows(page).first()).toBeFocused();

  // It is in the File menu too; closed from there, focus goes back to File.
  await fileCommand(page, 'Keyboard shortcuts');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('banner').getByRole('button', { name: 'File' })).toBeFocused();

  // Typing a question mark in a field is just a question mark.
  const name = page.getByRole('textbox', { name: 'Wall name' });
  await name.fill('');
  await name.pressSequentially('Why?');
  await expect(dialog).toHaveCount(0);
  await expect(name).toHaveValue('Why?');
  expect(errors).toEqual([]);
});

test('arrow keys on a set of radio buttons change the choice and leave the selected piece where it is', async ({ page }) => {
  const errors = await openPlanner(page);
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(outlines(page)).toHaveCount(1);
  const before = await pieceRects(page);
  const metric = page.getByRole('radiogroup', { name: 'Units' }).getByRole('radio', { name: 'Metric' });
  await page.getByRole('radiogroup', { name: 'Units' }).getByRole('radio', { name: 'Imperial' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(metric).toBeFocused();
  expect(await pieceRects(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('a brand-new wall says what to do next, until there is a piece on it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  const hint = page.getByTestId('empty-hint');
  // Not during onboarding: that panel has its own instructions.
  await expect(onboardingPanel(page)).toBeVisible();
  await expect(hint).toHaveCount(0);
  await closeEditWall(page);
  await expect(hint).toHaveText('Click a size to add a frame, or drag it onto the wall.');
  await expect(layers(page)).toContainText('Nothing is on this wall yet.');

  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(hint).toHaveCount(0);
  // It comes back if the wall is emptied again.
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(0);
  await expect(hint).toBeVisible();
  expect(errors).toEqual([]);
});
