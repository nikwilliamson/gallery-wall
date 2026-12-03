import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, pressAndDrag, type ScreenPoint, gotoBlankWall, showAnySizes } from './helpers';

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
const ghost = (page: Page): Locator => page.locator('svg [data-part="placing-ghost"]');
/** The smart guides showing. (The wall's own centerline is drawn in another layer.) */
const guides = (page: Page, kind?: string): Locator =>
  page.locator(`svg [data-layer="guides"] ${kind === undefined ? '[data-guide]' : `[data-guide="${kind}"]`}`);
const readout = (page: Page, side: 'left' | 'right' | 'top' | 'bottom'): Locator => page.locator(`svg [data-readout="${side}"]`);
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const height = (page: Page): Locator => field(inspector(page), 'Height');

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

/** A new blank wall with onboarding skipped: the plain planner, 144" x 96", gap 2", centerline 58". */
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

/** Adds a frame of the given library size with its left/bottom corner at the given inches. It ends up selected. */
async function addFrame(page: Page, xIn: number, yIn: number, size: '8x10' | '11x14' = '8x10'): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator(`[data-piece="frame:${size}"]`).click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
  await expect(fromFloor(page)).toHaveValue(`${yIn}"`);
}

/** Every frame's left/bottom corner in inches, back to front (read from the drawn moulding). */
async function placed(page: Page): Promise<Array<{ x: number; y: number }>> {
  return items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name));
        return { x: n('x') / (sx ?? 1), y: (wallH ?? 0) - (n('y') + n('height')) / (sx ?? 1) };
      }),
    [SX, WALL.h],
  );
}

/** The screen centre of a `w` x `h` inch piece whose corner is at the given inches. */
const centreOf = (page: Page, xIn: number, yIn: number, w = 8, h = 10): Promise<ScreenPoint> => wallPoint(page, xIn + w / 2, yIn + h / 2);

async function clickPiece(page: Page, xIn: number, yIn: number): Promise<void> {
  const at = await centreOf(page, xIn, yIn);
  await page.mouse.click(at.x, at.y);
}

test('a frame dragged to within a few pixels of a neighbor’s top edge lands exactly level with it, with a guide while dragging', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 60); // top edge at 70"
  await addFrame(page, 40, 20, '11x14');

  // Level with the neighbor's top, the 11 x 14 has its corner at 56". Aim half an inch high.
  await pressAndDrag(page, await centreOf(page, 40, 20, 11, 14), await centreOf(page, 60, 56.5, 11, 14));
  await expect(guides(page, 'edge')).toHaveCount(1);
  await expect(guides(page, 'edge')).toHaveAttribute('data-axis', 'y');
  await expect(guides(page, 'edge')).toHaveAttribute('y1', String((WALL.h - 70) * SX));
  await page.mouse.up();
  await expect(guides(page)).toHaveCount(0);

  // From floor + height is 70" for both.
  await expect(fromFloor(page)).toHaveValue('56"');
  await expect(height(page)).toHaveValue('14"');
  await clickPiece(page, 20, 60);
  await expect(fromFloor(page)).toHaveValue('60"');
  await expect(height(page)).toHaveValue('10"');
  expect(errors).toEqual([]);
});

test('a frame dragged near the standard gap from a neighbor lands exactly 2" away, and the gap readout says so', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44); // right edge at 28"
  await addFrame(page, 60, 20);

  // 2" right of the neighbor is 30". Aim 0.4" further right, and 3" higher than the neighbor so nothing lines up across.
  await pressAndDrag(page, await centreOf(page, 60, 20), await centreOf(page, 30.4, 47));
  const gap = guides(page, 'gap');
  await expect(gap).toHaveCount(1);
  await expect(gap).toHaveAttribute('data-side', 'left');
  await expect(gap.locator('text')).toHaveText('2"');
  // The gap guide is the left readout while it shows; the other three sides have their own.
  await expect(readout(page, 'left')).toHaveCount(0);
  await expect(readout(page, 'right')).toHaveCount(1);
  await page.mouse.up();

  await expect(fromLeft(page)).toHaveValue('30"');
  expect((await placed(page))[1]).toEqual({ x: 30, y: 47 });
  // At rest the readout to the neighbor reads 2" and is marked as the standard gap.
  await expect(readout(page, 'left').locator('text')).toHaveText('2"');
  await expect(readout(page, 'left')).toHaveAttribute('data-state', 'exact');

  // Nudged 1/8" closer it is under the gap: amber. Nudging does not snap back.
  await page.keyboard.press('ArrowLeft');
  await expect(fromLeft(page)).toHaveValue('29 7/8"');
  await expect(readout(page, 'left').locator('text')).toHaveText('1 7/8"');
  await expect(readout(page, 'left')).toHaveAttribute('data-state', 'under');
  expect(errors).toEqual([]);
});

test('holding Cmd/Ctrl while dragging turns snapping off, live, and the frame lands where it was put', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);
  await addFrame(page, 60, 20);

  await pressAndDrag(page, await centreOf(page, 60, 20), await centreOf(page, 30.5, 47));
  await expect(guides(page, 'gap')).toHaveCount(1);
  // The key goes down with the pointer still: the guide goes and the frame is back under the pointer.
  await page.keyboard.down('ControlOrMeta');
  await expect(guides(page)).toHaveCount(0);
  await page.keyboard.up('ControlOrMeta');
  await expect(guides(page, 'gap')).toHaveCount(1);
  await page.keyboard.down('ControlOrMeta');
  await expect(guides(page)).toHaveCount(0);
  const nudge = await centreOf(page, 30.5, 47);
  await page.mouse.move(nudge.x + 1, nudge.y);
  await expect(guides(page)).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');

  // On the 1/8" grid, within a pixel or two of where it was dropped, and not at the 2" gap.
  const dropped = (await placed(page))[1];
  expect(dropped).toBeDefined();
  expect(dropped?.x).not.toBe(30);
  expect(Math.abs((dropped?.x ?? 0) - 30.5)).toBeLessThanOrEqual(0.5);
  expect(((dropped?.x ?? 0) * 8) % 1).toBe(0);
  await expect(readout(page, 'left')).toHaveAttribute('data-state', 'plain');
  expect(errors).toEqual([]);
});

test('a frame’s center snaps to the 58" centerline', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 40, 20);

  // Centered on 58" the 8 x 10 has its corner at 53". Aim 0.4" high, well away from the wall's center.
  await pressAndDrag(page, await centreOf(page, 40, 20), await centreOf(page, 100, 53.4));
  await expect(guides(page, 'centerline')).toHaveCount(1);
  await page.mouse.up();
  await expect(fromFloor(page)).toHaveValue('53"');
  expect(errors).toEqual([]);
});

test('a frame dragged in from the library near a neighbor’s left edge lands level with it', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);

  await showAnySizes(page);
  const source = await library(page).locator('[data-piece="frame:8x10"]').boundingBox();
  if (source === null) throw new Error('the library entry is not drawn');
  // Above the neighbor, 0.4" right of its left edge.
  await pressAndDrag(page, { x: source.x + source.width / 2, y: source.y + source.height / 2 }, await centreOf(page, 20.4, 70));
  await expect(ghost(page)).toHaveCount(1);
  await expect(guides(page, 'edge').first()).toHaveAttribute('data-axis', 'x');
  await expect(guides(page, 'edge').first()).toHaveAttribute('x1', String(20 * SX));
  await expect(items(page)).toHaveCount(1);
  await page.mouse.up();

  await expect(items(page)).toHaveCount(2);
  await expect(guides(page)).toHaveCount(0);
  await expect(fromLeft(page)).toHaveValue('20"');
  expect((await placed(page))[1]?.x).toBe(20);
  expect(errors).toEqual([]);
});

test('a selected frame at rest shows the gap on all four sides', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 20, 44);
  await addFrame(page, 40, 44);
  await addFrame(page, 42, 70);

  // The frame at 40", 44" (8 x 10): 12" from the first frame's right edge (28"), 96" to the
  // right wall edge (144 - 48), 16" up to the third frame's bottom (70 - 54), 44" to the floor.
  await clickPiece(page, 40, 44);
  await expect(readout(page, 'left').locator('text')).toHaveText('12"');
  await expect(readout(page, 'right').locator('text')).toHaveText('96"');
  await expect(readout(page, 'top').locator('text')).toHaveText('16"');
  await expect(readout(page, 'bottom').locator('text')).toHaveText('44"');
  await expect(readout(page, 'right')).toHaveAttribute('data-to', 'wall');
  await expect(readout(page, 'bottom')).toHaveAttribute('data-to', 'wall');
  for (const side of ['left', 'right', 'top', 'bottom'] as const) await expect(readout(page, side)).toHaveAttribute('data-state', 'plain');

  // Two pieces selected: no readouts. Nothing selected: none either.
  await page.keyboard.down('Shift');
  await clickPiece(page, 20, 44);
  await page.keyboard.up('Shift');
  await expect(page.locator('svg [data-readout]')).toHaveCount(0);
  const empty = await wallPoint(page, 110, 20);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator('svg [data-readout]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('screenshot: a frame mid-drag with an alignment guide, a gap tick and its readouts', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrame(page, 44, 46, '11x14'); // right edge 55", top edge 60"
  await addFrame(page, 76, 53, '11x14');
  await addFrame(page, 58, 66);
  await addFrame(page, 100, 24);

  // 2" right of the first frame and level with its top: corner at 57", 50".
  await pressAndDrag(page, await centreOf(page, 100, 24), await centreOf(page, 57.3, 50.3));
  await expect(guides(page, 'gap')).toHaveCount(1);
  await expect(guides(page, 'edge')).toHaveCount(1);
  await expect(page.locator('svg [data-readout]')).toHaveCount(3);
  await screenshot(page, 'm1.6-snapping.png');
  await page.mouse.up();
  expect((await placed(page))[3]).toEqual({ x: 57, y: 50 });
  expect(errors).toEqual([]);
});
