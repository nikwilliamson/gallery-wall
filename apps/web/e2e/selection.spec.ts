import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, pressAndDrag, type ScreenPoint, addWallFeature, openEditWall, closeEditWall, gotoBlankWall, showAnySizes } from './helpers';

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

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const layerRows = (page: Page): Locator => layers(page).getByRole('list', { name: 'Gallery pieces on this wall' }).getByRole('button');
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
/** A small fixture's plate: the part of it a click lands on (its group also holds its label). */
const plate = (page: Page): Locator => fixtures(page).locator('[data-part="body"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const marquee = (page: Page): Locator => page.locator('svg [data-part="marquee"]');
const readout = (page: Page): Locator => page.locator('svg [data-part="move-readout-text"]');
const moveBounds = (page: Page): Locator => page.locator('svg [data-part="move-bounds"]');
const lockBadges = (page: Page): Locator => page.locator('svg [data-lock-for]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const summary = (page: Page): Locator => inspector(page).getByTestId('selection-summary');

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

/** Adds an 8 × 10 frame with its left/bottom corner at the given inches. It ends up selected. */
async function addFrame(page: Page, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
  await expect(fromFloor(page)).toHaveValue(`${yIn}"`);
}

interface Placed {
  id: string;
  /** Inches from the left corner and from the floor, of the left/bottom corner. */
  x: number;
  y: number;
  collision: string | null;
}

/** Every frame on the wall, back to front, with where the doc has it (read from the drawn moulding). */
async function placed(page: Page): Promise<Placed[]> {
  return items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name));
        return {
          id: el.getAttribute('data-id') ?? '',
          x: n('x') / (sx ?? 1),
          y: (wallH ?? 0) - (n('y') + n('height')) / (sx ?? 1),
          collision: el.getAttribute('data-collision'),
        };
      }),
    [SX, WALL.h],
  );
}

const xs = async (page: Page): Promise<number[]> => (await placed(page)).map((p) => p.x);
const ys = async (page: Page): Promise<number[]> => (await placed(page)).map((p) => p.y);

/** The screen centre of an 8 × 10 frame whose corner is at the given inches. */
const frameCentre = (page: Page, xIn: number, yIn: number): Promise<ScreenPoint> => wallPoint(page, xIn + 4, yIn + 5);

async function clickAt(page: Page, at: ScreenPoint, modifiers: Array<'Shift' | 'Alt' | 'ControlOrMeta'> = []): Promise<void> {
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(at.x, at.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

/** Which Layers rows are selected, front to back. */
const pressedRows = (page: Page): Promise<string[]> =>
  layerRows(page).evaluateAll((els) => els.map((el) => el.getAttribute('aria-pressed') ?? ''));

async function selectedIds(page: Page): Promise<string[]> {
  return outlines(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-selection-for') ?? '').sort());
}

test('shift-click builds a selection, dragging one piece moves both by the same amount, and one undo puts both back', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);
  await addFrame(page, 32, 44);
  const [a, b] = await placed(page);
  if (a === undefined || b === undefined) throw new Error('two frames expected');

  // A click selects one; a shift-click adds the other; a second shift-click takes it out again.
  await clickAt(page, await frameCentre(page, 20, 44));
  await expect(outlines(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await clickAt(page, await frameCentre(page, 32, 44), ['Shift']);
  await expect(outlines(page)).toHaveCount(2);
  await expect(summary(page).getByRole('heading')).toHaveText('2 pieces selected');
  expect(await pressedRows(page)).toEqual(['true', 'true']);
  await clickAt(page, await frameCentre(page, 32, 44), ['Shift']);
  await expect(outlines(page)).toHaveCount(1);
  expect(await selectedIds(page)).toEqual([a.id]);
  await clickAt(page, await frameCentre(page, 32, 44), ['ControlOrMeta']);
  await expect(outlines(page)).toHaveCount(2);

  // Drag the first frame 30" right and 12" up: mid-drag nothing is committed.
  await expect(undo(page)).toBeEnabled();
  await pressAndDrag(page, await frameCentre(page, 20, 44), await frameCentre(page, 50, 56));
  await expect(page.locator('svg [data-layer="moving"] [data-kind="item"]')).toHaveCount(2);
  expect(await xs(page)).toEqual([20, 32]);
  await page.mouse.up();
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);

  const moved = await placed(page);
  const dx = (moved[0]?.x ?? NaN) - a.x;
  const dy = (moved[0]?.y ?? NaN) - a.y;
  expect(Math.abs(dx - 30)).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(dy - 12)).toBeLessThanOrEqual(1 / 8);
  // The second frame went exactly as far, and both are on the 1/8" grid.
  expect((moved[1]?.x ?? NaN) - b.x).toBe(dx);
  expect((moved[1]?.y ?? NaN) - b.y).toBe(dy);
  expect(Number.isInteger((moved[0]?.x ?? NaN) * 8) && Number.isInteger((moved[0]?.y ?? NaN) * 8)).toBe(true);
  // Both are still selected, and the inspector's summary agrees with the canvas.
  await expect(outlines(page)).toHaveCount(2);
  await expect(summary(page)).toContainText('20" × 10"');

  // One undo restores both; the next one undoes something older (the last typed position).
  await undo(page).click();
  expect(await xs(page)).toEqual([20, 32]);
  expect(await ys(page)).toEqual([44, 44]);
  await undo(page).click();
  expect(await xs(page)).toEqual([20, 32]);
  expect((await ys(page))[1]).not.toBe(44);
  expect(errors).toEqual([]);
});

test('a marquee over two frames and a switch selects the two frames only, and Shift adds to the selection', async ({ page }) => {
  const errors = await openPlanner(page);
  // The switch plate is 2 3/4" × 4 1/2", centred 72" along and 48" up: between the two frames.
  await addWallFeature(page, 'switch-single');
  await expect(fixtures(page)).toHaveCount(1);
  await addFrame(page, 58, 44);
  await addFrame(page, 78, 44);
  await addFrame(page, 110, 70);
  const [a, b, c] = await placed(page);
  if (a === undefined || b === undefined || c === undefined) throw new Error('three frames expected');

  // From empty wall, round both frames and the switch. It only has to touch a frame, not contain it.
  await pressAndDrag(page, await wallPoint(page, 50, 60), await wallPoint(page, 80, 46));
  await expect(marquee(page)).toBeVisible();
  // Live, before release.
  expect(await selectedIds(page)).toEqual([a.id, b.id].sort());
  await page.mouse.up();
  await expect(marquee(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(2);
  expect(await selectedIds(page)).toEqual([a.id, b.id].sort());
  await expect(summary(page).getByRole('heading')).toHaveText('2 pieces selected');
  // Drawing a marquee is not an edit.
  expect(await xs(page)).toEqual([58, 78, 110]);

  // Shift+marquee over the third frame adds it.
  await page.keyboard.down('Shift');
  await pressAndDrag(page, await wallPoint(page, 104, 86), await wallPoint(page, 124, 64));
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await selectedIds(page)).toEqual([a.id, b.id, c.id].sort());

  // The switch joins only when it is clicked directly, with Shift.
  await plate(page).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(4);
  await expect(summary(page).getByRole('heading')).toHaveText('4 pieces selected');

  // Escape mid-marquee puts the selection back; Escape again clears it.
  await pressAndDrag(page, await wallPoint(page, 104, 86), await wallPoint(page, 124, 64));
  await expect(outlines(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(marquee(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(4);
  await page.mouse.up();
  await expect(outlines(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);

  // A click on empty wall (a marquee under 3 px) clears the selection too.
  await items(page).first().click();
  await expect(outlines(page)).toHaveCount(1);
  const empty = await wallPoint(page, 10, 85);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 2, empty.y);
  await page.mouse.up();
  await expect(outlines(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Shift-click on a wall feature in planning toggles it into the selection and out again, and it never moves with the pieces (G4)', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'switch-single');
  await addFrame(page, 20, 44);
  await addFrame(page, 40, 44);
  const [a, b] = await placed(page);
  if (a === undefined || b === undefined) throw new Error('two frames expected');
  const switchId = (await fixtures(page).first().getAttribute('data-id')) ?? '';
  const switchRow = layers(page).getByRole('list', { name: 'Wall features on this wall' }).getByRole('button');

  // Frame 1 alone, then the switch with Shift: both. Shift again on the switch: Frame 1 alone.
  await clickAt(page, await frameCentre(page, 20, 44));
  expect(await selectedIds(page)).toEqual([a.id]);
  await plate(page).click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([a.id, switchId].sort());
  await expect(summary(page).getByRole('heading')).toHaveText('2 pieces selected');
  await expect(switchRow).toHaveAttribute('aria-pressed', 'true');
  await plate(page).click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([a.id]);

  // The same with Cmd/Ctrl, and from the feature's Layers row.
  await plate(page).click({ modifiers: ['ControlOrMeta'] });
  expect(await selectedIds(page)).toEqual([a.id, switchId].sort());
  await switchRow.click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([a.id]);
  await switchRow.click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([a.id, switchId].sort());

  // Dragging the frame takes the frame and leaves the switch where it is.
  const plateBefore = await plate(page).boundingBox();
  await pressAndDrag(page, await frameCentre(page, 20, 44), await frameCentre(page, 20, 64));
  await page.mouse.up();
  expect((await placed(page))[0]).toMatchObject({ x: 20, y: 64 });
  expect(await plate(page).boundingBox()).toEqual(plateBefore);
  expect(await selectedIds(page)).toEqual([a.id, switchId].sort());

  // Inside a group: a member picked, then the switch with Shift. The member stays selected and the group stays entered.
  await page.keyboard.press('Escape');
  await clickAt(page, await frameCentre(page, 20, 64));
  await clickAt(page, await frameCentre(page, 40, 44), ['Shift']);
  await page.keyboard.press('ControlOrMeta+g');
  const inFrame = await frameCentre(page, 40, 44);
  await page.mouse.dblclick(inFrame.x, inFrame.y);
  await expect(page.getByTestId('entered-group-tag')).toBeVisible();
  expect(await selectedIds(page)).toEqual([b.id]);
  await plate(page).click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([b.id, switchId].sort());
  await expect(page.getByTestId('entered-group-tag')).toBeVisible();
  await switchRow.click({ modifiers: ['Shift'] });
  expect(await selectedIds(page)).toEqual([b.id]);
  await expect(page.getByTestId('entered-group-tag')).toBeVisible();
  // Without Shift the feature is picked alone, and the group is left, as before.
  await plate(page).click();
  expect(await selectedIds(page)).toEqual([switchId]);
  await expect(page.getByTestId('entered-group-tag')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Cmd/Ctrl+A selects the unlocked pieces only, and never a fixture', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'outlet');
  await addFrame(page, 20, 44);
  await addFrame(page, 40, 44);
  await addFrame(page, 60, 44);
  const [a, b, c] = await placed(page);
  if (a === undefined || b === undefined || c === undefined) throw new Error('three frames expected');

  // Lock the middle one from its Layers row (rows are front to back: Frame 3, 2, 1).
  const lockSwitch = layers(page).getByRole('switch', { name: 'Lock Frame 2' });
  await expect(lockSwitch).toHaveAttribute('aria-checked', 'false');
  await lockSwitch.click();
  await expect(lockSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(items(page).nth(1)).toHaveAttribute('data-locked', 'true');

  const empty = await wallPoint(page, 10, 85);
  await page.mouse.click(empty.x, empty.y);
  await expect(outlines(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  expect(await selectedIds(page)).toEqual([a.id, c.id].sort());
  await expect(summary(page).getByRole('heading')).toHaveText('2 pieces selected');
  expect(await pressedRows(page)).toEqual(['true', 'false', 'true']);

  // In a text field the same keys select the field's text and leave the selection alone.
  await page.keyboard.press('Escape');
  await items(page).first().click();
  await fromLeft(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(outlines(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();

  // Cmd/Ctrl+L locks the selection and unlocks it again.
  await items(page).first().click();
  await page.keyboard.press('ControlOrMeta+l');
  await expect(inspector(page).getByRole('checkbox', { name: 'Locked' })).toBeChecked();
  await expect(layers(page).getByRole('switch', { name: 'Lock Frame 1' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ControlOrMeta+l');
  await expect(inspector(page).getByRole('checkbox', { name: 'Locked' })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('a locked frame can be selected but not dragged or retyped, and its colour can still be changed', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 30, 44);
  await addFrame(page, 60, 44);
  const panel = inspector(page);

  // Lock the first from the inspector.
  await clickAt(page, await frameCentre(page, 30, 44));
  await expect(panel.getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(panel.getByTestId('locked-note')).toHaveCount(0);
  await panel.getByRole('checkbox', { name: 'Locked' }).check();
  await expect(panel.getByTestId('locked-note')).toBeVisible();
  for (const name of ['Left edge, from left wall', 'Bottom edge, from floor', 'Width', 'Height']) {
    await expect(field(panel, name)).toBeDisabled();
  }
  await expect(panel.getByRole('combobox', { name: 'Standard size' })).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Rotate 90°' })).toBeDisabled();
  await expect(field(panel, 'Label')).toBeEnabled();
  await expect(field(panel, 'Moulding')).toBeEnabled();
  // The lock shows on its Layers row, and on the canvas while it is selected.
  await expect(layers(page).getByRole('switch', { name: 'Lock Frame 1' })).toHaveAttribute('aria-checked', 'true');
  await expect(lockBadges(page)).toHaveCount(1);

  // Deselected, the badge goes; hovering brings it back; a click still selects the piece.
  const empty = await wallPoint(page, 10, 85);
  await page.mouse.click(empty.x, empty.y);
  await expect(lockBadges(page)).toHaveCount(0);
  const centre = await frameCentre(page, 30, 44);
  await page.mouse.move(centre.x, centre.y);
  await expect(lockBadges(page)).toHaveCount(1);
  await page.mouse.click(centre.x, centre.y);
  await expect(outlines(page)).toHaveCount(1);
  await expect(panel.getByRole('heading', { name: 'Frame 1' })).toBeVisible();

  // A drag leaves it where it is, and commits nothing.
  await pressAndDrag(page, centre, await frameCentre(page, 50, 60));
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);
  await page.mouse.up();
  expect(await xs(page)).toEqual([30, 60]);
  expect(await ys(page)).toEqual([44, 44]);
  await expect(fromLeft(page)).toHaveValue('30"');

  // Nor does a nudge, or a drag of a selection it is part of: the other frame moves alone.
  await page.keyboard.press('Shift+ArrowRight');
  expect(await xs(page)).toEqual([30, 60]);
  await clickAt(page, await frameCentre(page, 60, 44), ['Shift']);
  await expect(outlines(page)).toHaveCount(2);
  await pressAndDrag(page, await frameCentre(page, 60, 44), await frameCentre(page, 80, 44));
  await page.mouse.up();
  const after = await xs(page);
  expect(after[0]).toBe(30);
  expect(Math.abs((after[1] ?? NaN) - 80)).toBeLessThanOrEqual(1 / 8);
  await undo(page).click();
  expect(await xs(page)).toEqual([30, 60]);

  // Style still changes while locked.
  await page.mouse.click(empty.x, empty.y);
  await page.mouse.click(centre.x, centre.y);
  await panel.getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Walnut' }).click();
  await expect(panel.getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Walnut' })).toHaveAttribute('aria-pressed', 'true');
  const fill = await items(page).first().locator('[data-part="moulding"]').getAttribute('fill');
  await undo(page).click();
  await expect(items(page).first().locator('[data-part="moulding"]')).not.toHaveAttribute('fill', fill ?? '');
  await type(field(panel, 'Label'), 'Hall print');
  await expect(layers(page).getByRole('button', { name: 'Hall print' })).toBeVisible();

  // "Already on the wall" locks when ticked, and leaves the lock alone when cleared.
  await clickAt(page, await frameCentre(page, 60, 44));
  await expect(panel.getByRole('heading', { name: 'Frame 2' })).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: 'Locked' })).not.toBeChecked();
  await panel.getByRole('checkbox', { name: 'Already on the wall' }).check();
  await expect(panel.getByRole('checkbox', { name: 'Locked' })).toBeChecked();
  await expect(fromLeft(page)).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'Already on the wall' }).uncheck();
  await expect(panel.getByRole('checkbox', { name: 'Locked' })).toBeChecked();
  await panel.getByRole('checkbox', { name: 'Locked' }).uncheck();
  await expect(fromLeft(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Escape cancels an Alt-drag of a piece that was already selected: no copy is made (G3)', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 60);
  const start = await frameCentre(page, 20, 60);
  // Click it first: it is the selection before the copy drag starts.
  await page.mouse.click(start.x, start.y);
  await expect(outlines(page)).toHaveCount(1);
  await expect(undo(page)).toBeEnabled();

  // Alt stays down through the Escape, as it does in the hand.
  await page.keyboard.down('Alt');
  await pressAndDrag(page, start, await frameCentre(page, 40, 50));
  await expect(page.locator('svg [data-layer="moving"] [data-kind="item"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);
  await page.mouse.move(start.x + 200, start.y);
  await page.mouse.up();
  await page.keyboard.up('Alt');

  // One frame, where it was, still selected.
  await expect(items(page)).toHaveCount(1);
  expect(await placed(page)).toMatchObject([{ x: 20, y: 60 }]);
  await expect(outlines(page)).toHaveCount(1);
  // The same for a piece the press selected, and for a plain drag with Shift held.
  const empty = await wallPoint(page, 120, 20);
  await page.mouse.click(empty.x, empty.y);
  await expect(outlines(page)).toHaveCount(0);
  await page.keyboard.down('Alt');
  await pressAndDrag(page, start, await frameCentre(page, 40, 50));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(items(page)).toHaveCount(1);
  expect(await placed(page)).toMatchObject([{ x: 20, y: 60 }]);
  expect(errors).toEqual([]);
});

test('Alt-drag copies, and Cmd/Ctrl+D three times steps on by the same offset: evenly spaced pieces', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 60);
  await type(field(inspector(page), 'Label'), 'Original');
  const start = await frameCentre(page, 20, 60);

  // Alt held as the drag starts: the original stays and a copy goes 14" right and 3" down.
  await page.keyboard.down('Alt');
  await pressAndDrag(page, start, await frameCentre(page, 34, 57));
  // Mid-drag the original is still in place, with the copy over the pointer.
  await expect(items(page)).toHaveCount(2);
  await expect(page.locator('svg [data-layer="moving"] [data-kind="item"]')).toHaveCount(1);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);
  await expect(items(page)).toHaveCount(2);

  // The copy is the selection, with a fresh numbered label; the original has not moved.
  await expect(outlines(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  const afterDrag = await placed(page);
  expect(afterDrag[0]).toMatchObject({ x: 20, y: 60 });
  const step = { x: (afterDrag[1]?.x ?? NaN) - 20, y: (afterDrag[1]?.y ?? NaN) - 60 };
  expect(Math.abs(step.x - 14)).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(step.y + 3)).toBeLessThanOrEqual(1 / 8);

  for (let n = 0; n < 3; n++) await page.keyboard.press('ControlOrMeta+d');
  await expect(items(page)).toHaveCount(5);
  // Each copy sits directly above the one it was made from, and every step is the same.
  const row = await placed(page);
  expect(row.map((p) => p.x)).toEqual([0, 1, 2, 3, 4].map((n) => 20 + n * step.x));
  expect(row.map((p) => p.y)).toEqual([0, 1, 2, 3, 4].map((n) => 60 + n * step.y));
  await expect(layerRows(page)).toHaveText(['Frame 4', 'Frame 3', 'Frame 2', 'Frame 1', 'OriginalFrame']);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 4' })).toBeVisible();

  // One undo step per duplicate.
  await undo(page).click();
  await expect(items(page)).toHaveCount(4);
  await undo(page).click();
  await undo(page).click();
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  expect(await xs(page)).toEqual([20]);
  expect(errors).toEqual([]);
});

test('the first Cmd/Ctrl+D puts the copy one width plus the gap to the right', async ({ page }) => {
  await openPlanner(page);
  await addFrame(page, 20, 44);
  await clickAt(page, await frameCentre(page, 20, 44));
  await page.keyboard.press('ControlOrMeta+d');
  await expect(items(page)).toHaveCount(2);
  // 8" wide plus the 2" minimum gap.
  expect(await xs(page)).toEqual([20, 30]);
  await page.keyboard.press('ControlOrMeta+d');
  expect(await xs(page)).toEqual([20, 30, 40]);
  await expect(items(page).nth(2)).not.toHaveAttribute('data-collision');
});

test('an arrow nudges 1/8", Shift+arrow 1", and five quick presses undo in one step', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 30, 44);
  await clickAt(page, await frameCentre(page, 30, 44));

  await page.keyboard.press('ArrowRight');
  await expect(fromLeft(page)).toHaveValue('30 1/8"');
  await page.keyboard.press('ArrowUp');
  await expect(fromFloor(page)).toHaveValue('44 1/8"');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(fromLeft(page)).toHaveValue('29 1/8"');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(fromFloor(page)).toHaveValue('43 1/8"');

  // In a field the arrows move the caret, not the frame.
  await fromLeft(page).click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  await expect(fromLeft(page)).toHaveValue('29 1/8"');
  await expect(fromFloor(page)).toHaveValue('43 1/8"');

  // A typed position is its own undo step, so the nudges after it start a fresh one.
  await type(fromLeft(page), '50');
  await clickAt(page, await frameCentre(page, 50, 43.125));
  for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowRight');
  await expect(fromLeft(page)).toHaveValue('50 5/8"');
  await undo(page).click();
  await expect(fromLeft(page)).toHaveValue('50"');
  await undo(page).click();
  await expect(fromLeft(page)).toHaveValue('29 1/8"');
  expect(errors).toEqual([]);
});

test('dragging a selection onto the switch turns the overlapping piece red while still dragging', async ({ page }) => {
  const errors = await openPlanner(page);
  // The switch plate is centred 72" along and 48" up.
  await addWallFeature(page, 'switch-single');
  await addFrame(page, 20, 44);
  await addFrame(page, 36, 44);
  await clickAt(page, await frameCentre(page, 20, 44));
  await clickAt(page, await frameCentre(page, 36, 44), ['Shift']);
  await expect(outlines(page)).toHaveCount(2);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  // 34" right: the second frame lands on the plate, the first stays clear of it.
  await pressAndDrag(page, await frameCentre(page, 20, 44), await frameCentre(page, 54, 44));
  const moving = page.locator('svg [data-layer="moving"] [data-kind="item"]');
  await expect(moving).toHaveCount(2);
  await expect(moving.nth(1)).toHaveAttribute('data-collision', 'red');
  await expect(moving.nth(0)).not.toHaveAttribute('data-collision');
  await expect(page.locator('svg [data-layer="moving"] [data-collision-for]')).toHaveAttribute('stroke', '#dc2626');
  // The doc has not changed yet.
  expect(await xs(page)).toEqual([20, 36]);

  // Further along, clear of the switch again: the mark goes, still mid-drag.
  await page.mouse.move((await frameCentre(page, 90, 44)).x, (await frameCentre(page, 90, 44)).y, { steps: 4 });
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await page.mouse.move((await frameCentre(page, 54, 44)).x, (await frameCentre(page, 54, 44)).y, { steps: 4 });
  await expect(moving.nth(1)).toHaveAttribute('data-collision', 'red');

  // Escape cancels the drag: nothing moved, nothing is marked, nothing was committed.
  await page.keyboard.press('Escape');
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(0);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await page.mouse.up();
  expect(await xs(page)).toEqual([20, 36]);

  // Dropped there, it is red at rest too.
  await pressAndDrag(page, await frameCentre(page, 20, 44), await frameCentre(page, 54, 44));
  await page.mouse.up();
  await expect(items(page).nth(1)).toHaveAttribute('data-collision', 'red');
  await expect(items(page).nth(0)).not.toHaveAttribute('data-collision');
  expect(errors).toEqual([]);
});

test('Delete removes the selection but leaves a locked piece and, while planning, a wall feature, in one undo step', async ({ page }) => {
  const errors = await openPlanner(page);
  await addWallFeature(page, 'outlet');
  await addFrame(page, 20, 44);
  await addFrame(page, 40, 44);
  await addFrame(page, 60, 44);
  await layers(page).getByRole('switch', { name: 'Lock Frame 2' }).click();

  // All three frames, by marquee, plus the outlet by shift-click.
  await pressAndDrag(page, await wallPoint(page, 15, 60), await wallPoint(page, 70, 40));
  await page.mouse.up();
  await expect(outlines(page)).toHaveCount(3);
  await plate(page).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(4);

  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(1);
  // The outlet is part of the wall: while planning, Delete leaves it.
  await expect(fixtures(page)).toHaveCount(1);
  // What is left is the locked frame and the outlet, both still selected, the frame still locked.
  await expect(outlines(page)).toHaveCount(2);
  await expect(summary(page).getByRole('heading')).toHaveText('2 pieces selected');
  await expect(summary(page).getByTestId('wall-feature-note')).toHaveText('1 wall feature is part of the wall and stays put.');
  await expect(layers(page).getByRole('switch', { name: 'Lock Frame 2' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(items(page)).toHaveCount(1);
  await expect(fixtures(page)).toHaveCount(1);

  // One undo brings both frames back.
  await undo(page).click();
  await expect(items(page)).toHaveCount(3);
  await expect(fixtures(page)).toHaveCount(1);
  expect(await xs(page)).toEqual([20, 40, 60]);

  // In Edit wall the same Delete takes the outlet with the frames, still as one step.
  await openEditWall(page);
  await pressAndDrag(page, await wallPoint(page, 15, 60), await wallPoint(page, 70, 40));
  await page.mouse.up();
  await plate(page).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(4);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(1);
  await expect(fixtures(page)).toHaveCount(0);
  await undo(page).click();
  await expect(items(page)).toHaveCount(3);
  await expect(fixtures(page)).toHaveCount(1);
  expect(await xs(page)).toEqual([20, 40, 60]);
  await closeEditWall(page);

  // The inspector's Remove button does remove a locked piece.
  await clickAt(page, await frameCentre(page, 40, 44));
  await expect(inspector(page).getByRole('heading', { name: 'Frame 2' })).toBeVisible();
  await inspector(page).getByRole('button', { name: 'Remove' }).click();
  await expect(items(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('a multi-selection shows its bounding box and a live readout while it is dragged, and not after', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);
  await addFrame(page, 32, 50);
  await addFrame(page, 60, 70);
  await expect(readout(page)).toHaveCount(0);

  // A single piece has no readout.
  await pressAndDrag(page, await frameCentre(page, 60, 70), await frameCentre(page, 70, 70));
  await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(1);
  await expect(readout(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await clickAt(page, await frameCentre(page, 20, 44));
  await clickAt(page, await frameCentre(page, 32, 50), ['Shift']);
  await expect(readout(page)).toHaveCount(0);

  // The two span 20" × 16". Dragged 40" right and 10" up, the box's corner is at 60", 54".
  await pressAndDrag(page, await frameCentre(page, 20, 44), await frameCentre(page, 60, 54));
  await expect(readout(page)).toBeVisible();
  await expect(moveBounds(page)).toBeVisible();
  await expect(readout(page)).toHaveText(/^20" × 16" · left edge (59 7\/8|60|60 1\/8)" · bottom edge (53 7\/8|54|54 1\/8)"$/);
  // It follows the pointer.
  const before = await readout(page).textContent();
  const further = await frameCentre(page, 80, 54);
  await page.mouse.move(further.x, further.y, { steps: 4 });
  await expect(readout(page)).toHaveText(/^20" × 16" · left edge (79 7\/8|80|80 1\/8)" · /);
  expect(await readout(page).textContent()).not.toBe(before);
  // The box hugs the two frames where they are drawn, a few pixels outside their own outlines.
  const bounds = await moveBounds(page).boundingBox();
  const first = await page.locator('svg [data-layer="moving"] [data-kind="item"]').first().boundingBox();
  expect(Math.abs((bounds?.x ?? NaN) - (first?.x ?? NaN))).toBeLessThanOrEqual(9);

  await page.mouse.up();
  await expect(readout(page)).toHaveCount(0);
  await expect(moveBounds(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(2);

  // In metric the readout is in millimetres.
  await page.getByRole('radio', { name: 'Metric' }).click();
  const [a] = await placed(page);
  await pressAndDrag(page, await frameCentre(page, a?.x ?? 0, a?.y ?? 0), await frameCentre(page, (a?.x ?? 0) - 10, a?.y ?? 0));
  await expect(readout(page)).toHaveText(/^508 mm × 406 mm · left edge \d+ mm · bottom edge \d+ mm$/);
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('dragging a Layers row changes the z-order in one undo step, and ] and [ bring to front and send to back', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);
  await addFrame(page, 40, 44);
  await addFrame(page, 60, 44);
  const ids = (await placed(page)).map((p) => p.id);
  const order = async (): Promise<string[]> => (await placed(page)).map((p) => p.id);
  await expect(layerRows(page)).toHaveText(['Frame 3', 'Frame 2', 'Frame 1']);

  // Drag the front row (Frame 3) down to the bottom row: it goes to the back.
  const top = await layerRows(page).nth(0).boundingBox();
  const bottom = await layerRows(page).nth(2).boundingBox();
  if (top === null || bottom === null) throw new Error('layer rows are not drawn');
  await page.mouse.move(top.x + 40, top.y + top.height / 2);
  await page.mouse.down();
  await page.mouse.move(top.x + 40, bottom.y + bottom.height / 2, { steps: 6 });
  await expect(layers(page).locator('[data-part="drop-line"]')).toHaveCount(1);
  expect(await order()).toEqual(ids);
  await page.mouse.up();
  await expect(layers(page).locator('[data-part="drop-line"]')).toHaveCount(0);
  await expect(layerRows(page)).toHaveText(['Frame 2', 'Frame 1', 'Frame 3']);
  expect(await order()).toEqual([ids[2], ids[0], ids[1]]);
  // The drag did not also count as a click on the row.
  await expect(layerRows(page).nth(2)).toHaveAttribute('aria-pressed', 'true');

  await undo(page).click();
  await expect(layerRows(page)).toHaveText(['Frame 3', 'Frame 2', 'Frame 1']);

  // A click on a row selects; Shift-click toggles, as on the canvas.
  await layerRows(page).nth(2).click();
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await layerRows(page).nth(0).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(2);
  await layerRows(page).nth(0).click({ modifiers: ['Shift'] });
  await expect(outlines(page)).toHaveCount(1);

  // ] brings Frame 1 to the front, [ sends it to the back.
  await page.keyboard.press(']');
  await expect(layerRows(page)).toHaveText(['Frame 1', 'Frame 3', 'Frame 2']);
  await page.keyboard.press('[');
  await expect(layerRows(page)).toHaveText(['Frame 3', 'Frame 2', 'Frame 1']);
  await undo(page).click();
  await expect(layerRows(page)).toHaveText(['Frame 1', 'Frame 3', 'Frame 2']);
  expect(errors).toEqual([]);
});

test('a one-finger drag moves a piece, and on empty wall draws the marquee', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await clearSavedWalls(page);
  await openPlanner(page);
  await addFrame(page, 30, 44);
  await addFrame(page, 50, 44);

  /** One finger down at `from`, dragged to `to`; lifted unless `hold`. */
  const touchDrag = async (from: ScreenPoint, to: ScreenPoint, hold = false): Promise<void> => {
    const canvas = page.getByTestId('canvas');
    const fire = (type: string, at: ScreenPoint): Promise<void> =>
      canvas.evaluate(
        (el, [kind, x, y]) => {
          const target = document.elementFromPoint(Number(x), Number(y)) ?? el;
          target.dispatchEvent(
            new PointerEvent(String(kind), {
              pointerId: 7,
              pointerType: 'touch',
              isPrimary: true,
              button: 0,
              buttons: kind === 'pointerup' ? 0 : 1,
              clientX: Number(x),
              clientY: Number(y),
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        [type, at.x, at.y] as const,
      );
    await fire('pointerdown', from);
    for (let step = 1; step <= 4; step++) {
      await fire('pointermove', { x: from.x + ((to.x - from.x) * step) / 4, y: from.y + ((to.y - from.y) * step) / 4 });
    }
    if (!hold) await fire('pointerup', to);
  };

  // On a piece: it moves.
  await touchDrag(await frameCentre(page, 30, 44), await frameCentre(page, 30, 64));
  const moved = await placed(page);
  expect(moved[0]?.x).toBe(30);
  expect(Math.abs((moved[0]?.y ?? NaN) - 64)).toBeLessThanOrEqual(1 / 8);

  // On empty wall: the marquee, which selects what it touches.
  await touchDrag(await wallPoint(page, 20, 80), await wallPoint(page, 60, 40), true);
  await expect(marquee(page)).toBeVisible();
  await expect(outlines(page)).toHaveCount(2);
  const end = await wallPoint(page, 60, 40);
  await page.getByTestId('canvas').evaluate(
    (el, [x, y]) => el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true })),
    [end.x, end.y] as const,
  );
  await expect(marquee(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(2);
  // The canvas takes the gesture itself: the browser does not scroll or zoom on it.
  await expect(page.getByTestId('canvas')).toHaveCSS('touch-action', 'none');
  await context.close();
});

test('at a 720 px high window the library has gallery pieces while planning and both groups in Edit wall, each folds away, and layers keep their share', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPlanner(page);
  const lib = library(page);
  const pieces = lib.getByRole('button', { name: 'Gallery pieces' });
  const features = lib.getByRole('button', { name: 'Wall features' });
  const pane = page.getByRole('complementary', { name: 'Library and layers' });
  /** Layers get at least a third of the pane (three tenths while "Real frames" is open). */
  const layersShare = async (): Promise<number> => ((await layers(page).boundingBox())?.height ?? 0) / ((await pane.boundingBox())?.height ?? 1);

  // Planning, on the tab a page opens on, "Real frames": a whole product and one of its sizes show.
  const tile = lib.getByTestId('product-tile').first();
  await expect(tile).toBeInViewport({ ratio: 1 });
  await expect(tile.locator('[data-product-size]').first()).toBeInViewport({ ratio: 1 });
  expect(await layersShare()).toBeGreaterThanOrEqual(0.28);
  // "Other pieces": the gallery pieces only, the standard sizes, and layers back to a third.
  await showAnySizes(page);
  await expect(pieces).toBeInViewport({ ratio: 1 });
  await expect(features).toHaveCount(0);
  await expect(lib.locator('[data-piece="frame:5x7"]')).toBeInViewport({ ratio: 1 });
  expect(await layersShare()).toBeGreaterThanOrEqual(0.33);

  // Edit wall: the wall features come first and have the room; the gallery pieces are folded under them.
  await openEditWall(page);
  await expect(features).toBeInViewport({ ratio: 1 });
  await expect(pieces).toBeInViewport({ ratio: 1 });
  await expect(pieces).toHaveAttribute('aria-expanded', 'false');
  await expect(lib.locator('[data-piece="frame:5x7"]')).toHaveCount(0);
  await expect(lib.getByRole('radio', { name: 'Landscape' })).toHaveCount(0);
  await expect(lib.locator('[data-feature="door"]')).toBeInViewport({ ratio: 1 });
  await expect(lib.locator('[data-feature="outlet"]')).toBeInViewport({ ratio: 1 });
  expect(await layersShare()).toBeGreaterThanOrEqual(0.33);
  const featureList = lib.locator('[data-library-group="Wall features"]');
  const alone = (await featureList.boundingBox())?.height ?? 0;

  // Unfolded, the two share the room: some of each group's contents show, and both headings stay.
  await pieces.click();
  await expect(pieces).toHaveAttribute('aria-expanded', 'true');
  await expect(features).toBeInViewport({ ratio: 1 });
  await expect(pieces).toBeInViewport({ ratio: 1 });
  await showAnySizes(page);
  await expect(lib.locator('[data-piece="frame:5x7"]')).toBeInViewport({ ratio: 1 });
  await expect(lib.locator('[data-feature="door"]')).toBeInViewport({ ratio: 1 });
  expect((await featureList.boundingBox())?.height ?? 0).toBeLessThan(alone - 60);
  expect(await layersShare()).toBeGreaterThanOrEqual(0.33);

  // Either folds away and comes back.
  await features.click();
  await expect(lib.locator('[data-feature="door"]')).toHaveCount(0);
  await features.click();
  await expect(lib.locator('[data-feature="door"]')).toBeInViewport({ ratio: 1 });

  // Back in planning the wall features are gone and the gallery pieces are unfolded again.
  await closeEditWall(page);
  await expect(features).toHaveCount(0);
  await expect(pieces).toHaveAttribute('aria-expanded', 'true');
  await showAnySizes(page);
  await expect(lib.locator('[data-piece="frame:5x7"]')).toBeInViewport({ ratio: 1 });
});

test('screenshot: a three-piece selection mid-drag beside a locked piece', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const errors = await openPlanner(page);
  await addWallFeature(page, 'switch-single');
  await addFrame(page, 22, 52);
  await addFrame(page, 34, 52);
  await addFrame(page, 28, 38);
  await addFrame(page, 100, 46);
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();

  // The three on the left, by marquee; then the locked one joins by shift-click and stays put.
  await pressAndDrag(page, await wallPoint(page, 16, 70), await wallPoint(page, 48, 34));
  await page.mouse.up();
  await expect(outlines(page)).toHaveCount(3);
  await clickAt(page, await frameCentre(page, 100, 46), ['Shift']);
  await expect(outlines(page)).toHaveCount(4);

  await pressAndDrag(page, await frameCentre(page, 22, 52), await frameCentre(page, 52, 56));
  await expect(page.locator('svg [data-layer="moving"] [data-kind="item"]')).toHaveCount(3);
  await expect(readout(page)).toBeVisible();
  await expect(lockBadges(page)).toHaveCount(1);
  await screenshot(page, 'm1.4-selection.png');
  await page.mouse.up();
  expect((await xs(page))[3]).toBe(100);
  expect(errors).toEqual([]);
});
