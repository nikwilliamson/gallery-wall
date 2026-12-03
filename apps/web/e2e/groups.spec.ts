import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSettled, clearSavedWalls, pressAndDrag, seedWall, type ScreenPoint, type SeedFrame, gotoBlankWall, showAnySizes } from './helpers';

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
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const groupOutlines = (page: Page): Locator => page.locator('svg [data-selection-kind="group"]');
const enteredBoundary = (page: Page): Locator => page.locator('svg [data-entered-group]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const groupRows = (page: Page): Locator => layers(page).locator('[data-layer-kind="group"]');
const groupRow = (page: Page, name: string): Locator => groupRows(page).filter({ hasText: name });
const groupPanel = (page: Page): Locator => inspector(page).getByTestId('group-inspector');
const groupLayout = (page: Page, name: string): Locator => groupPanel(page).getByRole('group', { name: 'Group layout' }).getByRole('button', { name, exact: true });
const groupStatus = (page: Page): Locator => groupPanel(page).getByTestId('layout-status');
const wallPanel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const notice = (page: Page): Locator => page.getByTestId('canvas-notice');

interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every frame on the wall by id, in inches from the wall's left corner and the floor (read from the drawn moulding). */
async function placed(page: Page): Promise<Record<string, Placed>> {
  const list = await items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name)) / (sx ?? 1);
        return { id: el.getAttribute('data-id') ?? '', x: n('x'), y: (wallH ?? 0) - (n('y') + n('height')), w: n('width'), h: n('height') };
      }),
    [SX, WALL.h],
  );
  return Object.fromEntries(list.map((p) => [p.id, p]));
}

/** Each piece's left and bottom edge, for comparing where things are. */
const cornersOf = (all: Record<string, Placed>): Record<string, [number, number]> => Object.fromEntries(Object.values(all).map((p) => [p.id, [p.x, p.y]]));

/** How far each of `ids` moved between two readings. */
const movedBy = (before: Record<string, Placed>, after: Record<string, Placed>, ids: readonly string[]): Array<[number, number]> =>
  ids.map((id) => [(after[id]?.x ?? NaN) - (before[id]?.x ?? NaN), (after[id]?.y ?? NaN) - (before[id]?.y ?? NaN)]);

/** The box round `ids`: its center, in inches. */
function centerOf(all: Record<string, Placed>, ids: readonly string[]): [number, number] {
  const boxes = ids.map((id) => all[id]).filter((p): p is Placed => p !== undefined);
  const x0 = Math.min(...boxes.map((p) => p.x));
  const x1 = Math.max(...boxes.map((p) => p.x + p.w));
  const y0 = Math.min(...boxes.map((p) => p.y));
  const y1 = Math.max(...boxes.map((p) => p.y + p.h));
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

/** The middle of the piece `id` on screen, where it is now. */
async function centreOf(page: Page, id: string): Promise<ScreenPoint> {
  const p = (await placed(page))[id];
  if (p === undefined) throw new Error(`no piece ${id}`);
  return wallPoint(page, p.x + p.w / 2, p.y + p.h / 2);
}

async function clickPiece(page: Page, id: string, modifiers: Array<'Shift' | 'Alt'> = []): Promise<void> {
  const at = await centreOf(page, id);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(at.x, at.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

async function doubleClickPiece(page: Page, id: string): Promise<void> {
  const at = await centreOf(page, id);
  await page.mouse.dblclick(at.x, at.y);
}

/** Drags the piece `id` by `dx`, `dy` screen pixels and lets go. */
async function dragPiece(page: Page, id: string, dx: number, dy: number): Promise<void> {
  const from = await centreOf(page, id);
  await pressAndDrag(page, from, { x: from.x + dx, y: from.y + dy });
  await page.mouse.up();
}

/** Clicks a spot of bare wall, top right, well clear of every piece these tests use. */
async function clickEmptyWall(page: Page): Promise<void> {
  const at = await wallPoint(page, 136, 90);
  await page.mouse.click(at.x, at.y);
}

/**
 * A saved 144" x 96" wall with no doors or fixtures, holding exactly `frames` (ids
 * `seed-1`…, labels `Frame 1`…), opened in the planner.
 */
async function openWall(page: Page, frames: readonly SeedFrame[]): Promise<string[]> {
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
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await seedWall(page, frames);
  await page.reload();
  await expect(items(page)).toHaveCount(frames.length);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Five 8" x 10" frames in a row, 14" apart from 20", at 40" up: seed-1 … seed-5. */
const ROW: SeedFrame[] = Array.from({ length: 5 }, (_, i) => ({ x: 20 + i * 14, y: 40, w: 8, h: 10 }));
const FIRST_THREE = ['seed-1', 'seed-2', 'seed-3'];

/** Selects `ids` one after another and groups them with Cmd/Ctrl+G. */
async function group(page: Page, ids: readonly string[]): Promise<void> {
  const [first, ...rest] = ids;
  if (first === undefined) throw new Error('nothing to group');
  await clickPiece(page, first);
  for (const id of rest) await clickPiece(page, id, ['Shift']);
  await expect(outlines(page)).toHaveCount(ids.length);
  const before = await groupRows(page).count();
  await page.keyboard.press('ControlOrMeta+g');
  await expect(groupRows(page)).toHaveCount(before + 1);
}

test('Cmd/Ctrl+G makes Group 1; a click on any member selects the group, and a drag moves all three in one undo step', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  await expect(groupRows(page)).toHaveText(['Group 1']);
  // The members sit under the group's row, indented.
  await expect(layers(page).locator('li[data-depth="1"]')).toHaveCount(3);
  // One dashed outline round all three, and none on the pieces.
  await expect(outlines(page)).toHaveCount(1);
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(groupPanel(page).getByRole('heading', { name: 'Group 1' })).toBeVisible();
  await expect(groupPanel(page).getByTestId('group-members')).toHaveText('3 members');
  await expect(groupPanel(page).getByTestId('group-size')).toHaveText('36" × 10"');

  for (const member of FIRST_THREE) {
    await clickEmptyWall(page);
    await expect(outlines(page)).toHaveCount(0);
    await clickPiece(page, member);
    await expect(groupOutlines(page)).toHaveCount(1);
    await expect(outlines(page)).toHaveCount(1);
  }

  const before = await placed(page);
  await dragPiece(page, 'seed-2', 60, -45);
  const after = await placed(page);
  const moves = movedBy(before, after, FIRST_THREE);
  expect(moves[0]?.[0]).not.toBe(0);
  expect(moves[0]?.[1]).not.toBe(0);
  expect(moves).toEqual([moves[0], moves[0], moves[0]]);
  expect(movedBy(before, after, ['seed-4', 'seed-5'])).toEqual([
    [0, 0],
    [0, 0],
  ]);
  await expect(groupOutlines(page)).toHaveCount(1);

  await undo(page).click();
  expect(cornersOf(await placed(page))).toEqual(cornersOf(before));
  // The group itself is the step before that.
  await expect(groupRows(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a double-click enters the group, where a member moves alone; Escape leaves, and a click selects the group again', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  await clickEmptyWall(page);

  await doubleClickPiece(page, 'seed-2');
  await expect(enteredBoundary(page)).toHaveCount(1);
  await expect(page.getByTestId('entered-group-tag')).toContainText('Group 1');
  await expect(page.locator('svg [data-selection-for="seed-2"]')).toHaveCount(1);
  await expect(groupOutlines(page)).toHaveCount(0);
  // Pieces outside the group are drawn fainter.
  await expect(page.locator('svg [data-kind="item"][data-dimmed="true"]')).toHaveCount(2);
  await expect(layers(page).locator('li[data-entered="true"]')).toHaveCount(1);

  const before = await placed(page);
  await dragPiece(page, 'seed-2', 0, -70);
  const after = await placed(page);
  expect(movedBy(before, after, ['seed-1', 'seed-3'])).toEqual([
    [0, 0],
    [0, 0],
  ]);
  expect(after['seed-2']?.y).toBeGreaterThan(before['seed-2']?.y ?? NaN);
  // Inside the group a click picks another member, alone.
  await clickPiece(page, 'seed-3');
  await expect(page.locator('svg [data-selection-for="seed-3"]')).toHaveCount(1);
  await expect(outlines(page)).toHaveCount(1);

  // Escape: first the selection, then the group.
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
  await expect(enteredBoundary(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(enteredBoundary(page)).toHaveCount(0);
  await expect(page.locator('svg [data-kind="item"][data-dimmed="true"]')).toHaveCount(0);

  await clickPiece(page, 'seed-2');
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(outlines(page)).toHaveCount(1);

  // A click on a piece outside the group leaves it too.
  await doubleClickPiece(page, 'seed-1');
  await expect(enteredBoundary(page)).toHaveCount(1);
  await clickPiece(page, 'seed-5');
  await expect(enteredBoundary(page)).toHaveCount(0);
  await expect(page.locator('svg [data-selection-for="seed-5"]')).toHaveCount(1);
  // And so does a click on empty wall.
  await doubleClickPiece(page, 'seed-1');
  await expect(enteredBoundary(page)).toHaveCount(1);
  await clickEmptyWall(page);
  await expect(enteredBoundary(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a group inside a group works, and a third level is refused with a message', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, ['seed-1', 'seed-2']);
  // The group and a loose frame: a group that holds the group.
  await clickPiece(page, 'seed-3', ['Shift']);
  await expect(outlines(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(groupRows(page)).toHaveText(['Group 2', 'Group 1']);
  await expect(layers(page).locator('li[data-depth="2"]')).toHaveCount(2);
  await expect(groupPanel(page).getByTestId('group-members')).toHaveText('2 members (1 group, 3 pieces in all)');
  await expect(notice(page)).toHaveCount(0);

  // A click on any of the three selects the outermost group.
  await clickEmptyWall(page);
  await clickPiece(page, 'seed-1');
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(groupPanel(page).getByRole('heading', { name: 'Group 2' })).toBeVisible();

  // One more level, from the outside: refused.
  await clickPiece(page, 'seed-4', ['Shift']);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(notice(page)).toHaveText('Groups nest one level deep: a group inside a group can’t hold another group.');
  await expect(groupRows(page)).toHaveCount(2);

  // And from the inside: enter Group 2, then Group 1, and try to group its two pieces.
  await clickEmptyWall(page);
  await expect(notice(page)).toHaveCount(0);
  await doubleClickPiece(page, 'seed-1');
  await expect(page.locator('svg [data-selection-for]')).toHaveAttribute('data-selection-kind', 'group');
  await doubleClickPiece(page, 'seed-1');
  await expect(page.locator('svg [data-selection-for="seed-1"]')).toHaveCount(1);
  await clickPiece(page, 'seed-2', ['Shift']);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(notice(page)).toContainText('Groups nest one level deep');
  await expect(groupRows(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('Shift+Cmd/Ctrl+G ungroups and the pieces stay exactly where they are', async ({ page }) => {
  const errors = await openWall(page, ROW);
  const before = cornersOf(await placed(page));
  await group(page, FIRST_THREE);
  await page.keyboard.press('ControlOrMeta+Shift+g');
  await expect(groupRows(page)).toHaveCount(0);
  await expect(layers(page).locator('li[data-depth="1"]')).toHaveCount(0);
  expect(cornersOf(await placed(page))).toEqual(before);
  // The three pieces are what is selected now, each with its own outline.
  await expect(outlines(page)).toHaveCount(3);
  await expect(groupOutlines(page)).toHaveCount(0);
  // A click on one selects that one alone again.
  await clickEmptyWall(page);
  await clickPiece(page, 'seed-2');
  await expect(page.locator('svg [data-selection-for="seed-2"]')).toHaveCount(1);
  await expect(outlines(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a locked group does not move by drag or nudge, nor do its members when it is entered, but a member’s frame colour changes', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  await page.keyboard.press('ControlOrMeta+l');
  await expect(groupPanel(page).getByRole('checkbox', { name: 'Locked' })).toBeChecked();
  await expect(groupRow(page, 'Group 1').locator('xpath=..')).toHaveAttribute('data-locked', 'true');
  await expect(page.locator('svg [data-lock-for]')).toHaveCount(1);
  const before = cornersOf(await placed(page));

  await dragPiece(page, 'seed-2', 60, -45);
  expect(cornersOf(await placed(page))).toEqual(before);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowUp');
  expect(cornersOf(await placed(page))).toEqual(before);
  // A typed position is refused too: the fields are there to read.
  await expect(groupPanel(page).getByTestId('position-fields').getByRole('textbox').first()).toBeDisabled();

  await doubleClickPiece(page, 'seed-2');
  await expect(enteredBoundary(page)).toHaveCount(1);
  await expect(page.locator('svg [data-selection-for="seed-2"]')).toHaveCount(1);
  await dragPiece(page, 'seed-2', 0, -70);
  await page.keyboard.press('ArrowLeft');
  expect(cornersOf(await placed(page))).toEqual(before);
  await expect(inspector(page).getByTestId('group-locked-note')).toContainText('Group 1');

  const moulding = page.locator('svg [data-id="seed-2"] [data-part="moulding"]');
  const colour = await moulding.getAttribute('fill');
  await inspector(page).getByRole('group', { name: 'Frame colour' }).getByRole('button', { name: 'Walnut' }).click();
  await expect(moulding).not.toHaveAttribute('fill', colour ?? '');
  expect(cornersOf(await placed(page))).toEqual(before);
  expect(errors).toEqual([]);
});

test('a whole-wall Grid run moves a group as one rigid block, with no collision mark', async ({ page }) => {
  // A cluster of three (two side by side, one above) to group, and five more frames.
  const frames: SeedFrame[] = [
    { x: 20, y: 20, w: 8, h: 10 },
    { x: 30, y: 20, w: 8, h: 10 },
    { x: 20, y: 32, w: 11, h: 14 },
    ...Array.from({ length: 5 }, (_, i): SeedFrame => ({ x: 60 + i * 12, y: 70, w: 8, h: 10 })),
  ];
  const errors = await openWall(page, frames);
  await group(page, FIRST_THREE);
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
  const before = await placed(page);

  await wallPanel(page).getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Grid', exact: true }).click();
  // The group is one of the six pieces arranged.
  await expect(wallPanel(page).getByTestId('layout-status')).toContainText('Arranged 6 pieces.');
  const after = await placed(page);
  const moves = movedBy(before, after, FIRST_THREE);
  expect(moves[0]).not.toEqual([0, 0]);
  // The members' places relative to each other are the same to the sixteenth.
  expect(moves).toEqual([moves[0], moves[0], moves[0]]);
  await expect(marks(page)).toHaveCount(0);
  // The run leaves the group selected as a group, with the loose pieces.
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(outlines(page)).toHaveCount(6);

  await undo(page).click();
  expect(cornersOf(await placed(page))).toEqual(cornersOf(before));
  expect(errors).toEqual([]);
});

test('a group’s own Row run lines its members up where the group is, and the group’s mode survives a reload', async ({ page }) => {
  // Three frames scattered over a box 32" wide: a row of them (28") fits inside it.
  const frames: SeedFrame[] = [
    { x: 60, y: 20, w: 8, h: 10 },
    { x: 84, y: 34, w: 8, h: 10 },
    { x: 70, y: 48, w: 8, h: 10 },
    { x: 20, y: 70, w: 8, h: 10 },
  ];
  const errors = await openWall(page, frames);
  await group(page, FIRST_THREE);
  const before = await placed(page);
  const [cx, cy] = centerOf(before, FIRST_THREE);
  await expect(groupPanel(page).getByTestId('group-layout-hint')).toHaveText('No layout yet');

  await groupLayout(page, 'Row').click();
  await expect(groupStatus(page)).toHaveAttribute('data-status', 'done');
  await expect(groupStatus(page)).toContainText('Arranged 3 pieces.');
  const after = await placed(page);
  // One line: every member at the same height, 2" apart.
  expect(new Set(FIRST_THREE.map((id) => after[id]?.y)).size).toBe(1);
  const xs = FIRST_THREE.map((id) => after[id]?.x ?? NaN).sort((a, b) => a - b);
  expect([(xs[1] ?? NaN) - (xs[0] ?? NaN), (xs[2] ?? NaN) - (xs[1] ?? NaN)]).toEqual([10, 10]);
  // The group has not wandered: its center is where it was, to 1/8".
  const [nx, ny] = centerOf(after, FIRST_THREE);
  expect(Math.abs(nx - cx)).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(ny - cy)).toBeLessThanOrEqual(1 / 8);
  // Nothing else moved, nothing collides, and the group is still what is selected.
  expect(after['seed-4']).toEqual(before['seed-4']);
  await expect(marks(page)).toHaveCount(0);
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(groupPanel(page).getByTestId('group-layout-hint')).toHaveText('Arranged as Row');
  await expect(groupLayout(page, 'Row')).toHaveAttribute('data-last', 'true');
  // The wall's own "Arrange automatically" says nothing about a group's run.
  await expect(wallPanel(page).getByTestId('layout-status')).toHaveCount(0);

  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(4);
  await canvasSettled(page);
  expect(cornersOf(await placed(page))).toEqual(cornersOf(after));
  await clickPiece(page, 'seed-1');
  await expect(groupPanel(page).getByTestId('group-layout-hint')).toHaveText('Arranged as Row');
  await expect(groupLayout(page, 'Row')).toHaveAttribute('data-last', 'true');
  await expect(groupLayout(page, 'Grid')).not.toHaveAttribute('data-last', 'true');
  expect(errors).toEqual([]);
});

test('a group box that is too tight says so and offers the whole wall, which works', async ({ page }) => {
  // A tight cluster 18" wide: a row of the three needs 28".
  const frames: SeedFrame[] = [
    { x: 60, y: 30, w: 8, h: 10 },
    { x: 70, y: 30, w: 8, h: 10 },
    { x: 60, y: 42, w: 8, h: 10 },
    { x: 20, y: 70, w: 8, h: 10 },
  ];
  const errors = await openWall(page, frames);
  await group(page, FIRST_THREE);
  const before = await placed(page);
  const [cx, cy] = centerOf(before, FIRST_THREE);

  await groupLayout(page, 'Row').click();
  await expect(groupStatus(page)).toHaveAttribute('data-status', 'failed');
  await expect(groupStatus(page)).toContainText('Nothing was moved.');
  await expect(groupStatus(page)).toContainText('These pieces need 10" more width at a 2" gap than the group’s box has.');
  expect(cornersOf(await placed(page))).toEqual(cornersOf(before));
  await expect(groupPanel(page).getByTestId('group-layout-hint')).toHaveText('No layout yet');
  const within = groupStatus(page).getByRole('button', { name: 'Arrange within the whole wall instead' });
  await expect(within).toBeVisible();

  await within.click();
  await expect(groupStatus(page)).toHaveAttribute('data-status', 'done');
  await expect(groupStatus(page)).toContainText('Arranged 3 pieces.');
  const after = await placed(page);
  expect(new Set(FIRST_THREE.map((id) => after[id]?.y)).size).toBe(1);
  // Given the whole wall it still comes back over where the group was.
  const [nx, ny] = centerOf(after, FIRST_THREE);
  expect(Math.abs(nx - cx)).toBeLessThanOrEqual(1 / 8);
  expect(Math.abs(ny - cy)).toBeLessThanOrEqual(1 / 8);
  await expect(marks(page)).toHaveCount(0);
  await expect(groupPanel(page).getByTestId('group-layout-hint')).toHaveText('Arranged as Row');
  expect(errors).toEqual([]);
});

test('Alt-drag on a group duplicates it as Group 2 with its own members', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  const before = await placed(page);

  const from = await centreOf(page, 'seed-2');
  await page.keyboard.down('Alt');
  await pressAndDrag(page, from, { x: from.x + 20, y: from.y + 170 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await expect(items(page)).toHaveCount(8);
  await expect(groupRows(page)).toHaveText(['Group 2', 'Group 1']);
  await expect(layers(page).locator('li[data-depth="1"]')).toHaveCount(6);
  const after = await placed(page);
  // The originals stayed; the copy is selected, as one group.
  expect(movedBy(before, after, FIRST_THREE)).toEqual([
    [0, 0],
    [0, 0],
    [0, 0],
  ]);
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(outlines(page)).toHaveCount(1);
  await expect(groupPanel(page).getByRole('heading', { name: 'Group 2' })).toBeVisible();
  await expect(groupPanel(page).getByTestId('group-members')).toHaveText('3 members');
  // The copies are below the originals, in the same arrangement.
  const copies = Object.values(after).filter((p) => !Object.hasOwn(before, p.id));
  expect(copies).toHaveLength(3);
  expect(new Set(copies.map((p) => p.y)).size).toBe(1);
  expect(copies[0]?.y).toBeLessThan(before['seed-1']?.y ?? NaN);

  // One undo takes the whole copy away.
  await undo(page).click();
  await expect(items(page)).toHaveCount(5);
  await expect(groupRows(page)).toHaveText(['Group 1']);
  expect(errors).toEqual([]);
});

test('a group is renamed by double-clicking its row in Layers', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  await groupRow(page, 'Group 1').dblclick();
  const field = layers(page).getByRole('textbox', { name: 'Rename Group 1' });
  await expect(field).toBeFocused();
  await field.fill('Sofa cluster');
  await field.press('Enter');
  await expect(groupRows(page)).toHaveText(['Sofa cluster']);
  await expect(groupPanel(page).getByRole('heading', { name: 'Sofa cluster' })).toBeVisible();
  // Escape drops a rename, and does not clear the selection on the way.
  await groupRow(page, 'Sofa cluster').dblclick();
  await layers(page).getByRole('textbox', { name: 'Rename Sofa cluster' }).fill('Nope');
  await page.keyboard.press('Escape');
  await expect(groupRows(page)).toHaveText(['Sofa cluster']);
  // The name in the inspector renames it too, and a new group still takes the lowest free number.
  await groupPanel(page).getByRole('textbox', { name: 'Name' }).fill('Hallway row');
  await groupPanel(page).getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect(groupRows(page)).toHaveText(['Hallway row']);
  await clickEmptyWall(page);
  await group(page, ['seed-4', 'seed-5']);
  await expect(groupRows(page)).toHaveText(['Group 1', 'Hallway row']);
  // Folding a group hides its members' rows.
  await layers(page).getByRole('button', { name: 'Fold Hallway row' }).click();
  await expect(layers(page).locator('li[data-depth="1"]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('Remove on a group removes its members too, in one undo step', async ({ page }) => {
  const errors = await openWall(page, ROW);
  await group(page, FIRST_THREE);
  await groupPanel(page).getByRole('button', { name: 'Remove' }).click();
  await expect(items(page)).toHaveCount(2);
  await expect(groupRows(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(0);

  await undo(page).click();
  await expect(items(page)).toHaveCount(5);
  await expect(groupRows(page)).toHaveText(['Group 1']);
  await expect(layers(page).locator('li[data-depth="1"]')).toHaveCount(3);
  // The Delete key does the same for a selected group.
  await clickPiece(page, 'seed-1');
  await expect(groupOutlines(page)).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(2);
  await expect(groupRows(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Layers tree: a member’s row enters its group, a group drags as one block, and the picture for the docs', async ({ page }) => {
  // Two small clusters and three loose frames.
  const frames: SeedFrame[] = [
    { x: 30, y: 40, w: 11, h: 14 },
    { x: 43, y: 40, w: 8, h: 10 },
    { x: 43, y: 52, w: 8, h: 10 },
    { x: 53, y: 40, w: 16, h: 20 },
    { x: 84, y: 44, w: 8, h: 10 },
    { x: 96, y: 44, w: 8, h: 10 },
    { x: 108, y: 44, w: 8, h: 10 },
  ];
  const errors = await openWall(page, frames);
  // Room for the whole tree and the whole group inspector: the library folded, the window a little taller.
  await showAnySizes(page);
  await library(page).getByRole('button', { name: 'Gallery pieces' }).click();
  await page.setViewportSize({ width: 1280, height: 960 });
  await canvasSettled(page);
  await group(page, ['seed-2', 'seed-3']);
  await clickPiece(page, 'seed-1', ['Shift']);
  await clickPiece(page, 'seed-4', ['Shift']);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(groupRows(page)).toHaveText(['Group 2', 'Group 1']);
  await groupRow(page, 'Group 2').dblclick();
  await layers(page).getByRole('textbox', { name: 'Rename Group 2' }).fill('Sofa cluster');
  await page.keyboard.press('Enter');
  await groupRow(page, 'Group 1').dblclick();
  await layers(page).getByRole('textbox', { name: 'Rename Group 1' }).fill('Small pair');
  await page.keyboard.press('Enter');

  // A member's row selects the member and enters its group.
  await layers(page).locator('[data-layer-for="seed-4"]').click();
  await expect(enteredBoundary(page)).toHaveCount(1);
  await expect(page.locator('svg [data-selection-for="seed-4"]')).toHaveCount(1);
  await expect(layers(page).locator('li[data-entered="true"]')).toContainText('Sofa cluster');
  // The nested group's row selects the nested group, still inside the outer one.
  await groupRow(page, 'Small pair').click();
  await expect(groupOutlines(page)).toHaveCount(1);
  await expect(enteredBoundary(page)).toHaveCount(1);
  await expect(groupPanel(page).getByRole('heading', { name: 'Small pair' })).toBeVisible();
  await expect(page.locator('svg [data-kind="item"][data-dimmed="true"]')).toHaveCount(3);
  await screenshot(page, 'm1.11-groups.png');

  // A top-level row leaves the group.
  await layers(page).locator('[data-layer-for="seed-6"]').click();
  await expect(enteredBoundary(page)).toHaveCount(0);
  await expect(page.locator('svg [data-selection-for="seed-6"]')).toHaveCount(1);

  // Dragging the group's row to the top of the list brings the whole block to the front.
  const order = (): Promise<string[]> => items(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-id') ?? ''));
  expect(await order()).toEqual(['seed-1', 'seed-2', 'seed-3', 'seed-4', 'seed-5', 'seed-6', 'seed-7']);
  const frontRow = await layers(page).locator('[data-layer-for="seed-7"]').boundingBox();
  const groupBox = await groupRow(page, 'Sofa cluster').boundingBox();
  if (frontRow === null || groupBox === null) throw new Error('rows are not drawn');
  await page.mouse.move(groupBox.x + 30, groupBox.y + groupBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(groupBox.x + 30, groupBox.y - 10, { steps: 3 });
  await page.mouse.move(frontRow.x + 30, frontRow.y + frontRow.height / 2, { steps: 3 });
  await expect(layers(page).locator('[data-part="drop-line"]')).toHaveCount(1);
  await page.mouse.up();
  expect(await order()).toEqual(['seed-5', 'seed-6', 'seed-7', 'seed-1', 'seed-2', 'seed-3', 'seed-4']);
  // A member dragged past the end of its group stays in the group: it lands at the group's own end.
  const member = await layers(page).locator('[data-layer-for="seed-4"]').boundingBox();
  const last = await layers(page).locator('[data-layer-for="seed-5"]').boundingBox();
  if (member === null || last === null) throw new Error('rows are not drawn');
  await page.mouse.move(member.x + 30, member.y + member.height / 2);
  await page.mouse.down();
  await page.mouse.move(member.x + 30, member.y + 20, { steps: 3 });
  await page.mouse.move(last.x + 30, last.y + last.height / 2, { steps: 3 });
  await page.mouse.up();
  expect(await order()).toEqual(['seed-5', 'seed-6', 'seed-7', 'seed-4', 'seed-1', 'seed-2', 'seed-3']);
  await expect(groupRows(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});
