import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, pressAndDrag, type ScreenPoint, gotoBlankWall, showAnySizes } from './helpers';

/** Each test starts with no saved walls. */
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
/** A shelf's board is 3/4" thick. */
const BOARD = 0.75;

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const notice = (page: Page): Locator => page.getByTestId('canvas-notice');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const fromLeft = (page: Page): Locator => field(inspector(page), 'Left edge, from left wall');
const fromFloor = (page: Page): Locator => field(inspector(page), 'Bottom edge, from floor');
const warnings = (page: Page): Locator => inspector(page).getByRole('list', { name: 'Collisions' });
/** The Layers row button of the piece called `name`. Found by its text: a collision dot's tooltip is part of its accessible name. */
const row = (page: Page, name: string): Locator => layers(page).locator('button[data-layer-for]').filter({ hasText: new RegExp(`^${name}$`) });
/** The Layers row (the list item) of the piece called `name`. */
const rowItem = (page: Page, name: string): Locator => layers(page).locator('li').filter({ has: page.locator('button[data-layer-for]', { hasText: new RegExp(`^${name}$`) }) });
const arrangeAlong = (page: Page): Locator => inspector(page).getByRole('button', { name: 'Arrange pieces along the shelf' });
const shelfStatus = (page: Page): Locator => inspector(page).getByTestId('shelf-arrange-status');
const wallPanel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

interface Placed {
  name: string;
  id: string;
  type: string;
  /** The shelf this piece is on, by id, or null. */
  parent: string | null;
  /** Inches from the wall's left corner and from the floor. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every frame and shelf on the wall by name, read from what is drawn (a frame's moulding, a shelf's board). */
async function placed(page: Page): Promise<Record<string, Placed>> {
  const list = await items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.flatMap((el) => {
        const part = el.querySelector('[data-part="moulding"], [data-part="board"]');
        if (part === null) return [];
        const n = (name: string): number => Number(part.getAttribute(name)) / (sx ?? 1);
        return [
          {
            name: el.querySelector('title')?.textContent ?? '',
            id: el.getAttribute('data-id') ?? '',
            type: el.getAttribute('data-type') ?? '',
            parent: el.getAttribute('data-parent'),
            x: n('x'),
            y: (wallH ?? 0) - (n('y') + n('height')),
            w: n('width'),
            h: n('height'),
          },
        ];
      }),
    [SX, WALL.h],
  );
  return Object.fromEntries(list.map((p) => [p.name, p]));
}

const at = async (page: Page, name: string): Promise<Placed> => {
  const p = (await placed(page))[name];
  if (p === undefined) throw new Error(`no piece called ${name}`);
  return p;
};

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

/**
 * Where to take hold of the piece called `name`: its middle, or for a shelf a quarter of
 * the way along the board, clear of the resize handles a selected shelf has at its middle
 * (the board is thinner than a handle).
 */
async function centreOf(page: Page, name: string): Promise<ScreenPoint> {
  const p = await at(page, name);
  return wallPoint(page, p.x + p.w / (p.type === 'shelf' ? 4 : 2), p.y + p.h / 2);
}

/** Drags the piece called `name` so the point it is held by (`centreOf`) ends at the given inches, and lets go. */
async function dragPieceTo(page: Page, name: string, xIn: number, yIn: number): Promise<void> {
  await pressAndDrag(page, await centreOf(page, name), await wallPoint(page, xIn, yIn));
  await page.mouse.up();
}

/** Drags the piece called `name` by a number of inches (right and up are positive), and lets go. */
async function dragPieceBy(page: Page, name: string, dxIn: number, dyIn: number): Promise<void> {
  const p = await at(page, name);
  await dragPieceTo(page, name, p.x + p.w / (p.type === 'shelf' ? 4 : 2) + dxIn, p.y + p.h / 2 + dyIn);
}

async function clickEmptyWall(page: Page): Promise<void> {
  const spot = await wallPoint(page, 136, 90);
  await page.mouse.click(spot.x, spot.y);
}

/** A new blank wall with onboarding skipped: the plain planner, 144" x 96". */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Auto-distribute')) errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Adds a library piece and types its left and bottom edges, in inches. It ends up selected. */
async function addPiece(page: Page, pieceId: string, xIn: number, yIn: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator(`[data-piece="${pieceId}"]`).click();
  await expect(items(page)).toHaveCount(before + 1);
  await type(fromLeft(page), String(xIn));
  await type(fromFloor(page), String(yIn));
}

/** A 36" shelf with its left end at 50" and its TOP at 40": "Shelf 1". */
async function addShelf(page: Page, xIn = 50, topIn = 40, length: 24 | 36 | 48 = 36): Promise<void> {
  await addPiece(page, `shelf:${length}`, xIn, topIn - BOARD);
}

/** A 5 x 7 frame with its left edge at `xIn` and its bottom at `yIn`. Frames are numbered as they are added. */
const addFrame = (page: Page, xIn: number, yIn: number): Promise<void> => addPiece(page, 'frame:5x7', xIn, yIn);

/** The names of the pieces listed under the shelf called `shelf` in the Layers panel, in order. */
async function listedOn(page: Page, shelf: string): Promise<string[]> {
  const { id } = await at(page, shelf);
  return layers(page).locator(`li[data-on-shelf="${id}"] [data-layer-for]`).allInnerTexts();
}

test('the library offers three shelves; a 36" one is a slim board with its brackets, depth and gap', async ({ page }) => {
  const errors = await openPlanner(page);
  await showAnySizes(page);
  const entries = library(page).getByRole('list', { name: 'Shelves' }).getByRole('button');
  await expect(entries).toHaveCount(3);
  await expect(library(page).locator('[data-piece="shelf:36"] [data-part="size"]')).toHaveText('36" × 3/4"');

  await library(page).locator('[data-piece="shelf:36"]').click();
  const shelf = page.locator('svg [data-type="shelf"]');
  await expect(shelf).toHaveCount(1);
  await expect(shelf.locator('[data-part="board"]')).toHaveAttribute('width', String(36 * SX));
  await expect(shelf.locator('[data-part="board"]')).toHaveAttribute('height', '12');
  await expect(shelf.locator('[data-part="bracket"]')).toHaveCount(2);

  const panel = inspector(page);
  await expect(panel.getByRole('heading', { name: 'Shelf 1' })).toBeVisible();
  await expect(field(panel, 'Length')).toHaveValue('36"');
  await expect(field(panel, 'Thickness')).toHaveValue('3/4"');
  await expect(field(panel, 'Depth')).toHaveValue('5 1/2"');
  await expect(panel.getByRole('combobox', { name: 'Brackets' })).toHaveValue('2');
  await expect(field(panel, 'End inset')).toHaveValue('4"');
  await expect(field(panel, 'Gap between pieces on the shelf')).toHaveValue('2"');
  await expect(panel.getByTestId('shelf-empty')).toBeVisible();
  await expect(arrangeAlong(page)).toBeDisabled();
  // A shelf hangs one way: there is nothing to rotate.
  await expect(panel.getByRole('button', { name: 'Rotate 90°' })).toHaveCount(0);

  // Three brackets, further in: the marks follow.
  await panel.getByRole('combobox', { name: 'Brackets' }).selectOption('3');
  await expect(shelf.locator('[data-part="bracket"]')).toHaveCount(3);
  await type(field(panel, 'End inset'), '6');
  const board = Number(await shelf.locator('[data-part="board"]').getAttribute('x'));
  const xs = await shelf.locator('[data-part="bracket"]').evaluateAll((els) => els.map((el) => Number(el.getAttribute('x')) + Number(el.getAttribute('width')) / 2));
  expect(xs.map((x) => (x - board) / SX)).toEqual([6, 18, 30]);
  // An inset that would make the brackets meet is refused.
  await field(panel, 'End inset').fill('18');
  await field(panel, 'End inset').press('Enter');
  await expect(panel.getByRole('alert')).toContainText('The brackets would meet');
  await field(panel, 'End inset').press('Escape');

  // Twice as long: the brackets keep their proportion along it.
  await type(field(panel, 'Length'), '72');
  await expect(field(panel, 'End inset')).toHaveValue('12"');
  // A 48" shelf starts with three.
  await showAnySizes(page);
  await library(page).locator('[data-piece="shelf:48"]').click();
  await expect(page.locator('svg [data-type="shelf"]')).toHaveCount(2);
  await expect(panel.getByRole('combobox', { name: 'Brackets' })).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('(a) a frame dragged near a shelf’s top snaps onto it, becomes its child and carries no collision mark', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 20, 60);
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-depth', '0');

  // Dropped with its bottom about 3/8" above the shelf's top, somewhere along the shelf.
  await dragPieceTo(page, 'Frame 1', 68, 40 + 3.5 + 0.375);
  const frame = await at(page, 'Frame 1');
  const shelf = await at(page, 'Shelf 1');
  // It stands exactly on the top edge.
  expect(frame.y).toBe(shelf.y + shelf.h);
  expect(frame.y).toBe(40);
  expect(frame.parent).toBe(shelf.id);
  // Indented under the shelf in the Layers panel.
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-depth', '1');
  await expect(rowItem(page, 'Shelf 1')).toHaveAttribute('data-depth', '0');
  await expect(marks(page)).toHaveCount(0);
  await expect(inspector(page).getByTestId('on-shelf-note')).toContainText('On Shelf 1');
  // One drag, one undo step: undo puts it back on the wall, off the shelf.
  await undo(page).click();
  expect((await at(page, 'Frame 1')).parent).toBeNull();
  expect(await listedOn(page, 'Shelf 1')).toEqual([]);
  expect(errors).toEqual([]);
});

test('(b) dragging the shelf moves the frame on it by the same amount, and one undo restores both', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  // Well along the shelf, clear of where the shelf is taken hold of.
  await addFrame(page, 72, 40);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  const before = await placed(page);

  await dragPieceBy(page, 'Shelf 1', -20, 22);
  const after = await placed(page);
  const moved = (name: string): [number, number] => [(after[name]?.x ?? NaN) - (before[name]?.x ?? NaN), (after[name]?.y ?? NaN) - (before[name]?.y ?? NaN)];
  expect(moved('Shelf 1')[0]).toBeLessThan(-10);
  expect(moved('Shelf 1')[1]).toBeGreaterThan(10);
  expect(moved('Frame 1')).toEqual(moved('Shelf 1'));
  expect(after['Frame 1']?.parent).toBe(after['Shelf 1']?.id);
  await expect(marks(page)).toHaveCount(0);

  await undo(page).click();
  const back = await placed(page);
  expect([back['Shelf 1']?.x, back['Shelf 1']?.y]).toEqual([before['Shelf 1']?.x, before['Shelf 1']?.y]);
  expect([back['Frame 1']?.x, back['Frame 1']?.y]).toEqual([72, 40]);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  expect(errors).toEqual([]);
});

test('(c) dragging the frame off the shelf releases it; dragging it along keeps it', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 60, 40);
  await addFrame(page, 74, 40);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1', 'Frame 2']);

  // Along the shelf, past the other one: still a child, and the list is left to right. Cmd/Ctrl holds it to the grid, level.
  const from = await centreOf(page, 'Frame 1');
  const to = { x: (await wallPoint(page, 83.5, 0)).x, y: from.y };
  // The key goes down after the press: held at the press, it would add to the selection.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');
  expect((await at(page, 'Frame 1')).y).toBe(40);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 2', 'Frame 1']);

  // Up and away: released, in the same step.
  await dragPieceBy(page, 'Frame 1', -30, 25);
  expect((await at(page, 'Frame 1')).parent).toBeNull();
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 2']);
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-depth', '0');
  await expect(inspector(page).getByTestId('on-shelf-note')).toHaveCount(0);
  await undo(page).click();
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 2', 'Frame 1']);
  expect(errors).toEqual([]);
});

test('(d) children closer than the shelf’s gap are amber; arranging along the shelf spaces them at exactly that gap', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 52, 40);
  // 1" from the first: under the shelf's 2".
  await addFrame(page, 58, 40);
  await addFrame(page, 74, 40);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1', 'Frame 2', 'Frame 3']);
  await expect(marks(page)).toHaveCount(2);
  for (const name of ['Frame 1', 'Frame 2']) {
    await expect(page.locator(`svg [data-collision-for="${(await at(page, name)).id}"]`)).toHaveAttribute('data-severity', 'amber');
  }
  await row(page, 'Frame 2').click();
  await expect(warnings(page)).toContainText('Closer than 2" to Frame 1');

  await row(page, 'Shelf 1').click();
  await expect(inspector(page).locator('[data-shelf-child]')).toHaveText(['Frame 1', 'Frame 2', 'Frame 3']);
  await arrangeAlong(page).click();
  await expect(shelfStatus(page)).toHaveText('Arranged 3 pieces along the shelf.');
  const after = await placed(page);
  // 5 + 2 + 5 + 2 + 5 = 19" centered on the 36" shelf from 50".
  expect(['Frame 1', 'Frame 2', 'Frame 3'].map((name) => after[name]?.x)).toEqual([58.5, 65.5, 72.5]);
  expect(['Frame 1', 'Frame 2', 'Frame 3'].map((name) => after[name]?.y)).toEqual([40, 40, 40]);
  expect([after['Shelf 1']?.x, after['Shelf 1']?.y]).toEqual([50, 40 - BOARD]);
  await expect(marks(page)).toHaveCount(0);
  // The wall's own "Arrange automatically" says nothing about it, and the shelf is still what is selected.
  await expect(inspector(page).getByRole('heading', { name: 'Shelf 1' })).toBeVisible();

  // One undo step.
  await undo(page).click();
  expect((await at(page, 'Frame 2')).x).toBe(58);
  expect((await at(page, 'Frame 3')).x).toBe(74);
  await expect(marks(page)).toHaveCount(2);

  // A wider gap that cannot fit says by how much, and offers the gap that does: taking it is one step.
  await type(field(inspector(page), 'Gap between pieces on the shelf'), '11');
  await arrangeAlong(page).click();
  await expect(shelfStatus(page)).toHaveAttribute('data-status', 'failed');
  await expect(shelfStatus(page)).toContainText('These pieces need 1" more length than the shelf has at a 11" gap.');
  await shelfStatus(page).getByRole('button', { name: 'Use a 10 1/2" gap' }).click();
  await expect(shelfStatus(page)).toHaveText('Arranged 3 pieces along the shelf.');
  await expect(field(inspector(page), 'Gap between pieces on the shelf')).toHaveValue('10 1/2"');
  const wide = await placed(page);
  expect(['Frame 1', 'Frame 2', 'Frame 3'].map((name) => wide[name]?.x)).toEqual([50, 65.5, 81]);
  await expect(marks(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('(e) a child that overhangs the end of the shelf is amber, and the inspector says which shelf', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  // 83" to 88" on a shelf that ends at 86": 3" of its 5" are on, so it is held, 2" past the end.
  await addFrame(page, 83, 40);
  const frame = await at(page, 'Frame 1');
  expect(frame.parent).toBe((await at(page, 'Shelf 1')).id);
  await expect(marks(page)).toHaveCount(1);
  await expect(page.locator(`svg [data-collision-for="${frame.id}"]`)).toHaveAttribute('data-severity', 'amber');
  await expect(warnings(page).getByRole('listitem')).toHaveText(['Overhangs Shelf 1']);
  await expect(rowItem(page, 'Frame 1').locator('[data-collision="amber"]')).toBeVisible();

  // Half an inch further and under half of it is on: it is no longer the shelf's.
  await type(fromLeft(page), '83.75');
  expect((await at(page, 'Frame 1')).parent).toBeNull();
  await expect(warnings(page)).not.toContainText('Overhangs');

  // Back on, then the shelf made shorter: at 30" it ends at 80" and lets go of the frame.
  await type(fromLeft(page), '80');
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  await expect(marks(page)).toHaveCount(0);
  await row(page, 'Shelf 1').click();
  await type(field(inspector(page), 'Length'), '33');
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  await expect(marks(page)).toHaveCount(1);
  await type(field(inspector(page), 'Length'), '30');
  expect(await listedOn(page, 'Shelf 1')).toEqual([]);
  expect((await at(page, 'Frame 1')).x).toBe(80);
  expect(errors).toEqual([]);
});

test('(f) a locked shelf does not move, and neither do the pieces on it', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 60, 40);
  await row(page, 'Shelf 1').click();
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  const before = await placed(page);

  await dragPieceBy(page, 'Shelf 1', 20, 20);
  await dragPieceBy(page, 'Frame 1', -25, 25);
  await row(page, 'Frame 1').click();
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  const after = await placed(page);
  for (const name of ['Shelf 1', 'Frame 1']) expect([after[name]?.x, after[name]?.y]).toEqual([before[name]?.x, before[name]?.y]);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1']);
  // The frame's own inspector says what holds it, and its position cannot be typed.
  await expect(inspector(page).getByTestId('on-shelf-note')).toContainText('The shelf is locked');
  await expect(fromLeft(page)).toBeDisabled();
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-locked', 'true');
  // And the shelf's pieces cannot be arranged along it.
  await row(page, 'Shelf 1').click();
  await expect(arrangeAlong(page)).toBeDisabled();

  // Unlocked, they move again, together.
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).uncheck();
  await dragPieceBy(page, 'Shelf 1', 20, 20);
  const moved = await placed(page);
  expect(moved['Shelf 1']?.x).toBeGreaterThan(60);
  expect((moved['Frame 1']?.x ?? 0) - (moved['Shelf 1']?.x ?? 0)).toBe(10);
  expect(errors).toEqual([]);
});

test('a shelf held by a locked piece on it says which piece holds it (G8)', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 60, 40);
  // Lock the frame that stands on the shelf, not the shelf.
  await row(page, 'Frame 1').click();
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  await row(page, 'Shelf 1').click();
  await expect(inspector(page).getByRole('checkbox', { name: 'Locked' })).not.toBeChecked();
  await expect(fromLeft(page)).toBeDisabled();
  await expect(inspector(page).getByTestId('held-by-child-note')).toHaveText('Held in place by a locked piece on it: Frame 1. Unlock that piece to move the shelf.');

  // Unlock the frame and the shelf is free again, with no note.
  await row(page, 'Frame 1').click();
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).uncheck();
  await row(page, 'Shelf 1').click();
  await expect(fromLeft(page)).toBeEnabled();
  await expect(inspector(page).getByTestId('held-by-child-note')).toHaveCount(0);
  // A shelf that is locked itself says so the usual way, not this way.
  await inspector(page).getByRole('checkbox', { name: 'Locked' }).check();
  await expect(inspector(page).getByTestId('held-by-child-note')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('(g) a whole-wall Grid moves the shelf and its pieces as one block, with nothing colliding', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page, 10, 20);
  await addFrame(page, 12, 20);
  await addFrame(page, 22, 20);
  await addPiece(page, 'frame:8x10', 100, 70);
  await addPiece(page, 'frame:8x10', 104, 72);
  await addPiece(page, 'frame:8x10', 108, 74);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1', 'Frame 2']);
  const before = await placed(page);
  const offsets = (all: Record<string, Placed>): number[][] => ['Frame 1', 'Frame 2'].map((name) => [(all[name]?.x ?? NaN) - (all['Shelf 1']?.x ?? NaN), (all[name]?.y ?? NaN) - (all['Shelf 1']?.y ?? NaN)]);

  await clickEmptyWall(page);
  await wallPanel(page).getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Grid', exact: true }).click();
  // The shelf with what is on it counts once: four pieces.
  await expect(wallPanel(page).getByTestId('layout-status')).toContainText('Arranged 4 pieces.');
  const after = await placed(page);
  expect(offsets(after)).toEqual(offsets(before));
  expect([after['Shelf 1']?.x, after['Shelf 1']?.y]).not.toEqual([before['Shelf 1']?.x, before['Shelf 1']?.y]);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1', 'Frame 2']);
  await expect(marks(page)).toHaveCount(0);

  // One undo step for the lot.
  await undo(page).click();
  const back = await placed(page);
  for (const name of Object.keys(before)) expect([back[name]?.x, back[name]?.y]).toEqual([before[name]?.x, before[name]?.y]);
  expect(errors).toEqual([]);
});

test('(h) duplicating a shelf duplicates what is on it; deleting a shelf leaves its pieces on the wall', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page, 20, 30);
  await addFrame(page, 22, 30);
  await addFrame(page, 34, 30);
  await row(page, 'Shelf 1').click();
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(items(page)).toHaveCount(6);
  await expect(page.locator('svg [data-type="shelf"]')).toHaveCount(2);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 1', 'Frame 2']);
  expect(await listedOn(page, 'Shelf 2')).toEqual(['Frame 3', 'Frame 4']);
  // The copies stand on the copy exactly as the originals stand on theirs.
  const all = await placed(page);
  expect((all['Frame 3']?.x ?? 0) - (all['Shelf 2']?.x ?? 0)).toBe(2);
  expect((all['Frame 4']?.x ?? 0) - (all['Shelf 2']?.x ?? 0)).toBe(14);
  expect(all['Frame 3']?.y).toBe((all['Shelf 2']?.y ?? 0) + BOARD);
  await expect(inspector(page).getByRole('heading', { name: 'Shelf 2' })).toBeVisible();
  // One step.
  await undo(page).click();
  await expect(items(page)).toHaveCount(3);

  await row(page, 'Shelf 1').click();
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('svg [data-type="shelf"]')).toHaveCount(0);
  await expect(items(page)).toHaveCount(2);
  const left = await placed(page);
  expect([left['Frame 1']?.x, left['Frame 1']?.y, left['Frame 1']?.parent]).toEqual([22, 30, null]);
  expect([left['Frame 2']?.x, left['Frame 2']?.y, left['Frame 2']?.parent]).toEqual([34, 30, null]);
  await expect(layers(page).locator('li[data-on-shelf]')).toHaveCount(0);
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-depth', '0');
  expect(errors).toEqual([]);
});

test('(i) grouping a piece that is on a shelf is refused with a notice; the shelf itself can be grouped', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 60, 40);
  await addFrame(page, 20, 70);
  await row(page, 'Frame 1').click();
  await row(page, 'Frame 2').click({ modifiers: ['Shift'] });
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ControlOrMeta+g');
  await expect(notice(page)).toContainText('A piece on a shelf can’t be grouped.');
  await expect(layers(page).locator('[data-layer-kind="group"]')).toHaveCount(0);
  await expect(undo(page)).toBeEnabled();

  // The shelf and the loose frame: a group, and the piece on the shelf follows the shelf.
  await row(page, 'Shelf 1').click();
  await row(page, 'Frame 2').click({ modifiers: ['Shift'] });
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ControlOrMeta+g');
  await expect(layers(page).locator('[data-layer-kind="group"]')).toHaveCount(1);
  await expect(notice(page)).toHaveCount(0);
  // One level further in: the group, the shelf in it, the frame on the shelf.
  await expect(rowItem(page, 'Shelf 1')).toHaveAttribute('data-depth', '1');
  await expect(rowItem(page, 'Frame 1')).toHaveAttribute('data-depth', '2');
  const before = await placed(page);
  await page.keyboard.press('Shift+ArrowRight');
  const after = await placed(page);
  for (const name of ['Shelf 1', 'Frame 1', 'Frame 2']) expect((after[name]?.x ?? 0) - (before[name]?.x ?? 0)).toBe(1);
  expect(errors).toEqual([]);
});

test('(j) a reload keeps the shelf’s pieces on it', async ({ page }) => {
  const errors = await openPlanner(page);
  await addShelf(page);
  await addFrame(page, 70, 40);
  await addFrame(page, 54, 40);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 2', 'Frame 1']);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await expect(items(page)).toHaveCount(3);
  await canvasSettled(page);
  expect(await listedOn(page, 'Shelf 1')).toEqual(['Frame 2', 'Frame 1']);
  const shelf = await at(page, 'Shelf 1');
  expect((await at(page, 'Frame 1')).parent).toBe(shelf.id);
  expect((await at(page, 'Frame 2')).parent).toBe(shelf.id);
  await expect(page.locator('svg [data-type="shelf"] [data-part="bracket"]')).toHaveCount(2);
  await expect(marks(page)).toHaveCount(0);
  // And it still carries them.
  await dragPieceBy(page, 'Shelf 1', 0, 20);
  expect((await at(page, 'Frame 1')).y).toBe((await at(page, 'Shelf 1')).y + BOARD);
  expect(errors).toEqual([]);
});

test('screenshot: a shelf with three pieces on it, one overhanging, and two objects on the wall', async ({ page }) => {
  const errors = await openPlanner(page);
  // Tall enough for the whole of the shelf's inspector: its brackets, gap, pieces and the arrange button.
  await page.setViewportSize({ width: 1280, height: 1120 });
  await canvasSettled(page);
  await addShelf(page, 46, 44);
  await addPiece(page, 'frame:8x10', 49, 44);
  await addPiece(page, 'frame:5x7', 60, 44);
  // 79" to 84" on a shelf that ends at 82".
  await addPiece(page, 'frame:5x7', 79, 44);
  await addPiece(page, 'object:polygon', 96, 58);
  await addPiece(page, 'object:circle', 22, 60);
  await row(page, 'Shelf 1').click();
  await expect(inspector(page).locator('[data-shelf-child]')).toHaveCount(3);
  await expect(marks(page)).toHaveCount(1);
  await expect(page.locator('svg [data-shape="polygon"] polygon')).toHaveCount(1);
  await expect(page.locator('svg [data-shape="circle"] circle')).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await screenshot(page, 'm1.12-shelf.png');
  expect(errors).toEqual([]);
});
