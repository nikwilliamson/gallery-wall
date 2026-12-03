import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, type ScreenPoint, gotoBlankWall, openEditWall, closeEditWall, showAnySizes } from './helpers';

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
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const keyOutline = (page: Page): Locator => page.locator('svg [data-key-object="true"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const action = (page: Page, name: string): Locator => inspector(page).getByRole('button', { name, exact: true });
const choice = (page: Page, group: string, name: string): Locator =>
  inspector(page).getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true });
const palette = (page: Page, name: string): Locator => inspector(page).getByRole('group', { name, exact: true });

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** The screen point of a wall position given in inches from the left corner and from the floor. */
async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

/** A new blank wall with onboarding skipped: the plain planner, 144" x 96", margins 3". */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

type FrameSize = '6x8' | '8x10' | '11x14' | '16x20';

/** Adds a frame of the given library size with its left/bottom corner at the given inches. It ends up selected. */
async function addFrame(page: Page, xIn: number, yIn: number, size: FrameSize = '8x10'): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator(`[data-piece="frame:${size}"]`).click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
  await expect(fromFloor(page)).toHaveValue(`${yIn}"`);
}

interface Placed {
  id: string;
  /** Inches: the left and bottom edges from the wall's corner, then the size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every frame on the wall, back to front, where the doc has it (read from the drawn moulding). */
async function placed(page: Page): Promise<Placed[]> {
  return items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name)) / (sx ?? 1);
        return { id: el.getAttribute('data-id') ?? '', x: n('x'), y: (wallH ?? 0) - (n('y') + n('height')), w: n('width'), h: n('height') };
      }),
    [SX, WALL.h],
  );
}

const xs = async (page: Page): Promise<number[]> => (await placed(page)).map((p) => p.x);
const ys = async (page: Page): Promise<number[]> => (await placed(page)).map((p) => p.y);

/** Each frame's opening in inches, back to front (read from the drawn opening). */
async function openings(page: Page): Promise<Array<{ w: number; h: number }>> {
  return items(page).evaluateAll(
    (els, sx) =>
      els.map((el) => {
        const o = el.querySelector('[data-part="opening"]');
        return { w: Number(o?.getAttribute('width')) / sx, h: Number(o?.getAttribute('height')) / sx };
      }),
    SX,
  );
}

/** Each frame's mat colour as drawn, back to front. */
/** Each piece's frame colour as drawn, back to front: a frame's moulding or a mirror's frame. */
const frameFills = (page: Page): Promise<Array<string | null>> =>
  items(page).evaluateAll((els) => els.map((el) => el.querySelector('[data-part="moulding"], [data-part="frame"]')?.getAttribute('fill') ?? null));

const matFills = (page: Page): Promise<Array<string | null>> =>
  items(page).evaluateAll((els) => els.map((el) => el.querySelector('[data-part="mat"]')?.getAttribute('fill') ?? null));

async function clickAt(page: Page, at: ScreenPoint, modifiers: Array<'Shift' | 'ControlOrMeta'> = []): Promise<void> {
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(at.x, at.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

/** Clicks empty wall (which also takes focus out of the inspector's fields), then selects every unlocked piece. */
async function selectAll(page: Page): Promise<void> {
  await clickAt(page, await wallPoint(page, 132, 88));
  await expect(outlines(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
}

/** Selects the pieces whose centres are at the given inches, in that order. */
async function selectAt(page: Page, ...centres: Array<[number, number]>): Promise<void> {
  await clickAt(page, await wallPoint(page, 132, 88));
  await expect(outlines(page)).toHaveCount(0);
  for (const [i, [x, y]] of centres.entries()) await clickAt(page, await wallPoint(page, x, y), i === 0 ? [] : ['Shift']);
  await expect(outlines(page)).toHaveCount(centres.length);
}

test('Align top brings three frames to the highest top edge, in one undo step, and so does the shortcut', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 40, 44); // top edge at 54"
  await addFrame(page, 60, 36);
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(3);
  await expect(inspector(page).getByRole('heading', { name: 'Arrange', exact: true })).toBeVisible();
  await expect(inspector(page).getByTestId('align-reference')).toContainText('the edges of the selection');

  await action(page, 'Align top edges').click();
  expect(await ys(page)).toEqual([44, 44, 44]);
  expect(await xs(page)).toEqual([20, 40, 60]);
  await undo(page).click();
  expect(await ys(page)).toEqual([30, 44, 36]);

  // Alt+Shift+B: bottoms to the lowest bottom edge. One step again.
  await page.keyboard.press('Alt+Shift+B');
  expect(await ys(page)).toEqual([30, 30, 30]);
  await undo(page).click();
  expect(await ys(page)).toEqual([30, 44, 36]);
  expect(errors).toEqual([]);
});

test('with a key object, Align left moves the others to it and it does not move', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 40, 44);
  await addFrame(page, 60, 36);
  await selectAll(page);
  const second = (await placed(page))[1];
  if (second === undefined) throw new Error('no second frame');
  await expect(keyOutline(page)).toHaveCount(0);

  // A click on a piece that is already selected keeps the selection and makes it the key object.
  await clickAt(page, await wallPoint(page, 44, 49));
  await expect(outlines(page)).toHaveCount(3);
  await expect(keyOutline(page)).toHaveCount(1);
  await expect(keyOutline(page)).toHaveAttribute('data-selection-for', second.id);
  await expect(inspector(page).getByTestId('align-reference')).toContainText('Aligns to Frame 2, the key object');

  await action(page, 'Align left edges').click();
  expect(await xs(page)).toEqual([40, 40, 40]);
  expect(await ys(page)).toEqual([30, 44, 36]);
  // Still the key object: the selection did not change.
  await expect(keyOutline(page)).toHaveCount(1);
  await undo(page).click();
  expect(await xs(page)).toEqual([20, 40, 60]);

  // Clicking it once more lets it go, and align is to the bounds again.
  await clickAt(page, await wallPoint(page, 44, 49));
  await expect(keyOutline(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(3);
  await action(page, 'Align left edges').click();
  expect(await xs(page)).toEqual([20, 20, 20]);

  // A new selection has no key object.
  await clickAt(page, await wallPoint(page, 24, 35));
  await clickAt(page, await wallPoint(page, 132, 88));
  await page.keyboard.press('ControlOrMeta+a');
  await expect(outlines(page)).toHaveCount(3);
  await expect(keyOutline(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a single frame aligns to the wall or to the layout area, whichever is chosen', async ({ page }) => {
  const errors = await openPlanner(page);
  // A 4" baseboard: with the 3" margins the layout area is 3"..141" across and 7"..93" up.
  const wall = await openEditWall(page);
  await wall.getByRole('checkbox', { name: 'Baseboard', exact: true }).check();
  await closeEditWall(page);
  await addFrame(page, 20, 30);
  const where = async (): Promise<[number, number]> => {
    const [frame] = await placed(page);
    return [frame?.x ?? NaN, frame?.y ?? NaN];
  };

  // The layout area is the default. Its centre is (72", 50"): the 8 x 10 goes to (68", 45").
  await expect(choice(page, 'Align to', 'Layout area')).toHaveAttribute('aria-checked', 'true');
  await action(page, 'Align centres').click();
  expect(await where()).toEqual([68, 30]);
  await action(page, 'Align middles').click();
  expect(await where()).toEqual([68, 45]);
  await action(page, 'Align left edges').click();
  await action(page, 'Align bottom edges').click();
  expect(await where()).toEqual([3, 7]);
  await action(page, 'Align right edges').click();
  await action(page, 'Align top edges').click();
  expect(await where()).toEqual([133, 83]);

  // The wall's centre is (72", 48"): (68", 43"). Its edges are the corners themselves.
  await choice(page, 'Align to', 'Wall').click();
  await action(page, 'Align middles').click();
  await action(page, 'Align centres').click();
  expect(await where()).toEqual([68, 43]);
  await action(page, 'Align left edges').click();
  await action(page, 'Align bottom edges').click();
  expect(await where()).toEqual([0, 0]);
  await action(page, 'Align right edges').click();
  await action(page, 'Align top edges').click();
  expect(await where()).toEqual([136, 86]);
  // One step each.
  await undo(page).click();
  expect(await where()).toEqual([136, 0]);
  expect(errors).toEqual([]);
});

test('Distribute makes the gaps equal and leaves the outer frames, or spaces the centres when asked', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 10, 30);
  await addFrame(page, 30, 40, '11x14');
  await addFrame(page, 50, 34);
  await addFrame(page, 100, 44);
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(4);
  await expect(choice(page, 'Equal', 'Gaps')).toHaveAttribute('aria-checked', 'true');

  // 82" between the outer two, less 11" and 8", is 63": three gaps of 21".
  await action(page, 'Distribute horizontally').click();
  const byGaps = await placed(page);
  expect(byGaps.map((p) => p.x)).toEqual([10, 39, 71, 100]);
  const gaps = byGaps.slice(1).map((p, i) => p.x - ((byGaps[i]?.x ?? 0) + (byGaps[i]?.w ?? 0)));
  expect(gaps).toEqual([21, 21, 21]);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(0.125);
  expect(await ys(page)).toEqual([30, 40, 34, 44]);
  await undo(page).click();
  expect(await xs(page)).toEqual([10, 30, 50, 100]);

  // By centres: 14" and 104" at the ends, so 44" and 74" between.
  await choice(page, 'Equal', 'Centres').click();
  await action(page, 'Distribute horizontally').click();
  const byCentres = await placed(page);
  expect(byCentres.map((p) => p.x + p.w / 2)).toEqual([14, 44, 74, 104]);
  expect(byCentres.map((p) => p.x)).toEqual([10, 38.5, 70, 100]);
  await undo(page).click();
  expect(await xs(page)).toEqual([10, 30, 50, 100]);

  // Up and down, by gaps. From the bottom: 30..40, 34..44, 40..54 (the 11 x 14) and 44..54.
  // Only 4" separates the outer two and the inner two are 24" high, so the three gaps are
  // negative: -20" shared out on the 1/8" grid as -6 5/8", -6 5/8", -6 3/4". (The pieces
  // are side by side here, so they overlap in height only and nothing collides.)
  await choice(page, 'Equal', 'Gaps').click();
  await action(page, 'Distribute vertically').click();
  expect(await ys(page)).toEqual([30, 36.75, 33.375, 44]);
  expect(await xs(page)).toEqual([10, 30, 50, 100]);
  await undo(page).click();
  expect(await ys(page)).toEqual([30, 40, 34, 44]);
  expect(errors).toEqual([]);
});

test('Distribute is disabled with two pieces, and says why', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 30);
  await addFrame(page, 60, 40);
  // One piece: align works against the wall, distribute does not apply.
  await expect(action(page, 'Distribute horizontally')).toBeDisabled();
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(2);
  for (const name of ['Distribute horizontally', 'Distribute vertically']) {
    await expect(action(page, name)).toBeDisabled();
    await expect(action(page, name)).toHaveAttribute('data-blocked', 'Select three or more pieces');
  }
  await expect(action(page, 'Align left edges')).toBeEnabled();
  // The tooltip gives the reason, and pressing it does nothing.
  await action(page, 'Distribute horizontally').hover();
  await expect(page.getByRole('tooltip')).toContainText('select three or more pieces');
  await action(page, 'Distribute horizontally').click({ force: true });
  expect(await xs(page)).toEqual([20, 60]);

  // A third piece enables it.
  await addFrame(page, 110, 36);
  await selectAll(page);
  await expect(action(page, 'Distribute horizontally')).toBeEnabled();
  await action(page, 'Distribute horizontally').click();
  expect(await xs(page)).toEqual([20, 65, 110]);
  expect(errors).toEqual([]);
});

test('a locked piece is not moved by align or distribute, but the others align to it', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 30);
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  await addFrame(page, 40, 44);
  await addFrame(page, 60, 36);
  // Select-all leaves a locked piece out, so pick all three by hand.
  await selectAt(page, [24, 35], [44, 49], [64, 41]);

  // The locked frame has the lowest bottom: it stays, and the others come down to it.
  await action(page, 'Align bottom edges').click();
  expect(await ys(page)).toEqual([30, 30, 30]);
  expect(await xs(page)).toEqual([20, 40, 60]);
  // Its right edge is not the furthest right, so it is simply left where it is.
  await action(page, 'Align right edges').click();
  expect(await xs(page)).toEqual([20, 60, 60]);
  // Only two unlocked pieces: nothing to distribute.
  await expect(action(page, 'Distribute horizontally')).toBeDisabled();
  await expect(action(page, 'Distribute horizontally')).toHaveAttribute('data-blocked', 'Select three or more unlocked pieces');

  // Locked on its own, it cannot be aligned at all.
  await selectAt(page, [24, 35]);
  await expect(action(page, 'Align left edges')).toBeDisabled();
  await expect(action(page, 'Align left edges')).toHaveAttribute('data-blocked', 'Unlock the piece to move it');
  expect(errors).toEqual([]);
});

test('three frames with two mat colours show Mixed, and choosing a colour sets all three in one undo step', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 10, 30, '16x20');
  await addFrame(page, 40, 30, '16x20');
  await addFrame(page, 70, 30, '16x20');
  // The third gets a black mat and a walnut frame; then it is locked, which style edits ignore.
  await palette(page, 'Mat colour').getByRole('button', { name: 'Black' }).click();
  await palette(page, 'Frame colour').getByRole('button', { name: 'Walnut' }).click();
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  expect(await matFills(page)).toEqual(['#ffffff', '#ffffff', '#1f1f1f']);

  await selectAt(page, [18, 40], [48, 40], [78, 40]);
  await expect(inspector(page).getByRole('heading', { name: '3 pieces selected' })).toBeVisible();
  // The key object, for the picture.
  await clickAt(page, await wallPoint(page, 48, 40));
  await expect(keyOutline(page)).toHaveCount(1);

  // What they share shows; what differs reads Mixed, with no swatch picked.
  await expect(field(inspector(page), 'Moulding')).toHaveValue('1"');
  for (const name of ['Frame colour', 'Mat colour']) {
    await expect(palette(page, name)).toHaveAttribute('data-mixed', 'true');
    await expect(palette(page, name).getByPlaceholder('Mixed')).toBeVisible();
    await expect(palette(page, name).locator('[aria-pressed="true"]')).toHaveCount(0);
  }
  await expect(inspector(page).getByRole('checkbox', { name: 'Use a mat' })).toBeChecked();
  await expect(field(inspector(page), 'Mat sides')).toHaveValue('1 1/2"');
  await inspector(page).getByRole('heading', { name: 'Frames', exact: true }).scrollIntoViewIfNeeded();
  await screenshot(page, 'm1.8-arrange.png');

  // One colour for all three, the locked one included. The frame colour is still mixed.
  await palette(page, 'Mat colour').getByRole('button', { name: 'Off-white' }).click();
  expect(await matFills(page)).toEqual(['#f1ecdf', '#f1ecdf', '#f1ecdf']);
  await expect(palette(page, 'Mat colour')).not.toHaveAttribute('data-mixed', 'true');
  await expect(palette(page, 'Mat colour').getByRole('button', { name: 'Off-white' })).toHaveAttribute('aria-pressed', 'true');
  await expect(palette(page, 'Frame colour')).toHaveAttribute('data-mixed', 'true');
  await expect(items(page).locator('[data-part="moulding"]').nth(2)).toHaveAttribute('fill', '#5c3d2a');

  // One undo puts both original colours back.
  await undo(page).click();
  expect(await matFills(page)).toEqual(['#ffffff', '#ffffff', '#1f1f1f']);
  await expect(palette(page, 'Mat colour').getByPlaceholder('Mixed')).toBeVisible();
  expect(errors).toEqual([]);
});

test('setting the moulding on a selection updates every frame’s opening, in one undo step', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 10, 30, '16x20');
  await addFrame(page, 40, 30, '16x20');
  await addFrame(page, 70, 30, '11x14');
  expect(await openings(page)).toEqual([
    { w: 11, h: 14 },
    { w: 11, h: 14 },
    { w: 8, h: 10 },
  ]);
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(3);

  // 1" → 1/2" of moulding: every opening gains 1" each way.
  await type(field(inspector(page), 'Moulding'), '1/2');
  expect(await openings(page)).toEqual([
    { w: 12, h: 15 },
    { w: 12, h: 15 },
    { w: 9, h: 11 },
  ]);
  await expect(field(inspector(page), 'Moulding')).toHaveValue('1/2"');
  await undo(page).click();
  expect(await openings(page)).toEqual([
    { w: 11, h: 14 },
    { w: 11, h: 14 },
    { w: 8, h: 10 },
  ]);
  await expect(field(inspector(page), 'Moulding')).toHaveValue('1"');
  expect(errors).toEqual([]);
});

test('a bulk mat width that would close one frame’s opening is refused for all, with a message', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 10, 30, '16x20');
  await addFrame(page, 40, 30, '16x20');
  await addFrame(page, 70, 30, '8x10');
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(3);
  const before = await openings(page);
  expect(before).toEqual([
    { w: 11, h: 14 },
    { w: 11, h: 14 },
    { w: 5, h: 7 },
  ]);

  // The mats differ, so each width has its own field. One field for all three reads Mixed.
  await expect(field(inspector(page), 'Mat top')).toHaveAttribute('placeholder', 'Mixed');
  await inspector(page).getByRole('checkbox', { name: 'Same width all round' }).check();
  const matWidth = field(inspector(page), 'Mat width');
  await expect(matWidth).toHaveAttribute('placeholder', 'Mixed');
  await expect(matWidth).toHaveValue('');
  // Showing one field changed nothing.
  expect(await openings(page)).toEqual(before);

  // 4" all round fits the 16 x 20s (6" x 10" left) but not the 8 x 10.
  await type(matWidth, '4');
  await expect(inspector(page).getByRole('alert')).toHaveText('Not applied: 1 of the 3 frames would be left with no opening');
  expect(await openings(page)).toEqual(before);
  await matWidth.press('Escape');
  await expect(inspector(page).getByRole('alert')).toHaveCount(0);
  await expect(matWidth).toHaveAttribute('placeholder', 'Mixed');

  // A width they can all take goes on all three, in one step.
  await type(matWidth, '2');
  expect(await openings(page)).toEqual([
    { w: 10, h: 14 },
    { w: 10, h: 14 },
    { w: 2, h: 4 },
  ]);
  await expect(matWidth).toHaveValue('2"');
  await undo(page).click();
  expect(await openings(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('a mixed selection of frames and a mirror shares the frame colour only', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 10, 30);
  await addFrame(page, 30, 30);
  await showAnySizes(page);
  await library(page).locator('[data-piece="mirror:rect"]').click();
  await expect(items(page)).toHaveCount(3);
  await type(fromLeft(page), '60');
  await selectAll(page);
  await expect(outlines(page)).toHaveCount(3);

  await expect(inspector(page).getByRole('heading', { name: 'Frames and mirrors' })).toBeVisible();
  await expect(field(inspector(page), 'Moulding')).toHaveCount(0);
  await expect(palette(page, 'Mat colour')).toHaveCount(0);
  await palette(page, 'Frame colour').getByRole('button', { name: 'Gold' }).click();
  await expect.poll(() => frameFills(page)).toEqual(['#b9974f', '#b9974f', '#b9974f']);
  await undo(page).click();
  await expect.poll(() => frameFills(page)).toEqual(['#1f1f1f', '#1f1f1f', '#1f1f1f']);
  expect(errors).toEqual([]);
});
