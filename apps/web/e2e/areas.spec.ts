/**
 * Layout areas and keep-clear areas: the example room's two layout areas and the split
 * arrange across them, adding, selecting, moving, resizing, renaming, nudging and removing an
 * area, an area's inside that is never a pointer target, arranging one area on its own,
 * keep-clear areas, "Suggest areas", what a PNG export leaves out, persistence and the JSON
 * round trip, and the accessibility of the area inspector and the Layers row.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  areaRects,
  canvasSettled,
  clearSavedWalls,
  fileDownload,
  importJsonFile,
  onboardingPanel,
  openPlanner,
  pieceRects,
  pressAndDrag,
  type AreaRect,
  type PieceRect,
  type ScreenPoint,
  showAnySizes,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

// Menus and dialogs fade; with motion reduced axe never measures a colour halfway through one.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const SX = 16;

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const frames = (page: Page): Locator => page.locator('svg [data-kind="item"][data-type="frame"]');
const areas = (page: Page): Locator => page.locator('svg [data-layer="areas"] [data-kind="area"]');
const areaTab = (page: Page, id: string): Locator => page.locator(`svg [data-kind="area"][data-id="${id}"] [data-part="area-tab"]`);
const areaInspector = (page: Page): Locator => inspector(page).getByTestId('area-inspector');
const handle = (page: Page, name: string): Locator => page.locator(`svg [data-handle="${name}"]`);
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page): Locator => page.getByRole('button', { name: 'Redo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const addLayoutArea = (page: Page): Locator => inspector(page).getByRole('button', { name: 'Add layout area' });
const addKeepClear = (page: Page): Locator => inspector(page).getByRole('button', { name: 'Add keep-clear area' });
const suggestAreas = (page: Page): Locator => inspector(page).getByRole('button', { name: 'Suggest areas' });
const areaRows = (page: Page): Locator => layers(page).locator('li[data-area-kind] button[data-layer-for]');

/** The screen point of a wall position given in inches from the left corner and from the floor. */
async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  const wallH = Number(await wallRect(page).getAttribute('height')) / SX;
  const wallW = Number(await wallRect(page).getAttribute('width')) / SX;
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / wallW;
  return { x: wall.x + xIn * scale, y: wall.y + (wallH - yIn) * scale };
}

async function centreOf(target: Locator): Promise<ScreenPoint> {
  const b = await target.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** The centre of a rect (inches) as a screen point. */
const centreOfRect = (page: Page, r: { x: number; y: number; w: number; h: number }): Promise<ScreenPoint> => wallPoint(page, r.x + r.w / 2, r.y + r.h / 2);

const inside = (piece: PieceRect, area: { x: number; y: number; w: number; h: number }): boolean =>
  piece.x >= area.x - 1e-6 && piece.y >= area.y - 1e-6 && piece.x + piece.w <= area.x + area.w + 1e-6 && piece.y + piece.h <= area.y + area.h + 1e-6;

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Frames only (the example room's TV is a piece too), back to front. */
async function frameRects(page: Page): Promise<PieceRect[]> {
  const ids = await frames(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-id')));
  return (await pieceRects(page)).filter((r) => ids.includes(r.id));
}

/** An 8 × 10 frame added from the library and put at the given left and bottom edges, in inches. */
async function addFrame(page: Page, x: number, y: number): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(before + 1);
  for (const [label, value] of [
    ['Left edge, from left wall', x],
    ['Bottom edge, from floor', y],
  ] as const) {
    const target = field(inspector(page), label);
    await target.fill(String(value));
    await target.press('Enter');
  }
}

/** Lets go of whatever is selected, with the keyboard focus on the canvas. */
async function deselect(page: Page): Promise<void> {
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(outlines(page)).toHaveCount(0);
}

async function collectErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  return errors;
}

/** A new blank wall in planning with page errors collected. */
async function blankPlanner(page: Page): Promise<string[]> {
  const errors = await collectErrors(page);
  await openPlanner(page);
  await expect(areas(page)).toHaveCount(0);
  return errors;
}

/** Adds a layout area (or a keep-clear one) from the Arrange panel; it is selected. Returns its rect. */
async function addArea(page: Page, kind: 'layout' | 'clear' = 'layout'): Promise<AreaRect> {
  const before = (await areaRects(page)).map((a) => a.id);
  // With an area selected the Arrange panel is folded away: let go of it first.
  if (before.length > 0) await deselect(page);
  await (kind === 'layout' ? addLayoutArea(page) : addKeepClear(page)).click();
  await expect(areas(page)).toHaveCount(before.length + 1);
  const added = (await areaRects(page)).find((a) => !before.includes(a.id));
  if (added === undefined) throw new Error('no area was added');
  await expect(areaInspector(page)).toBeVisible();
  await expect(areaInspector(page)).toHaveAttribute('data-inspector-for', added.id);
  return added;
}

/** Runs axe and fails on anything serious or critical. */
async function audit(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  console.log(`axe, ${state}: ${results.passes.length} rules passed, ${blocking.length} serious or critical, ${results.violations.length - blocking.length} lesser`);
  expect(
    blocking.map((v) => ({ rule: v.id, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    `axe on ${state}`,
  ).toEqual([]);
}

test('a new wall arranged from onboarding puts the frames in both default areas, and one undo takes them all back', async ({ page }) => {
  const errors = await collectErrors(page);
  await page.goto('./#/');
  const panel = onboardingPanel(page);
  await expect(panel.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  await canvasSettled(page);

  // The example room ships with two layout areas, drawn but never a "zone".
  await expect.poll(async () => (await areaRects(page)).map((a) => a.name)).toEqual(['Between the doors', 'Right of the door']);
  expect((await areaRects(page)).map((a) => a.kind)).toEqual(['layout', 'layout']);
  await expect(page.locator('svg [data-zone], svg [data-part="zone"]')).toHaveCount(0);
  const [first, second] = await areaRects(page);
  if (first === undefined || second === undefined) throw new Error('two areas expected');

  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(panel.getByRole('heading', { name: 'Choose your frames' })).toBeVisible();
  await panel.getByRole('tab', { name: /^Any size/ }).click();
  const eight = panel.getByRole('group', { name: '8 × 10 frame', exact: true });
  for (let i = 0; i < 6; i++) await eight.getByRole('button', { name: 'More' }).click();
  await expect(eight.getByRole('textbox', { name: 'Quantity' })).toHaveValue('6');
  await expect(panel.getByRole('checkbox', { name: 'Arrange them on the wall for me' })).toBeChecked();
  await panel.getByRole('button', { name: 'Add to wall' }).click();
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(frames(page)).toHaveCount(6);
  await canvasSettled(page);

  // The arrangement is done when the summary is there; it names each area it filled.
  await expect(inspector(page).getByTestId('layout-status')).toContainText('in Between the doors');
  await expect(inspector(page).getByTestId('layout-status')).toContainText('in Right of the door');

  // Every frame lies inside one of the two areas, and both areas have some.
  const rects = await frameRects(page);
  const where = rects.map((r) => [first, second].findIndex((a) => inside(r, a)));
  expect(where.every((i) => i >= 0), `every frame is inside an area: ${JSON.stringify(rects)}`).toBe(true);
  expect(new Set(where)).toEqual(new Set([0, 1]));

  // Pieces and arrangement are one undo step; one redo puts them back.
  await undo(page).click();
  await expect(frames(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await redo(page).click();
  await expect(frames(page)).toHaveCount(6);
  expect(await frameRects(page)).toEqual(rects);
  expect(errors).toEqual([]);
});

test('Shuffle over the example room’s two areas counts and walks their combinations, one undo step each', async ({ page }) => {
  const errors = await collectErrors(page);
  await page.goto('./#/');
  const panel = onboardingPanel(page);
  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await panel.getByRole('tab', { name: /^Any size/ }).click();
  const eight = panel.getByRole('group', { name: '8 × 10 frame', exact: true });
  for (let i = 0; i < 12; i++) await eight.getByRole('button', { name: 'More' }).click();
  await panel.getByRole('button', { name: 'Add to wall' }).click();
  await expect(frames(page)).toHaveCount(12);
  await canvasSettled(page);

  const hint = inspector(page).getByTestId('layout-hint');
  await expect(hint).toHaveText(/^Layout 1 of \d+$/);
  const total = Number(/of (\d+)$/.exec((await hint.textContent()) ?? '')?.[1]);
  expect(total).toBeGreaterThan(1);
  const shuffle = inspector(page).getByRole('button', { name: 'Shuffle' });
  const seen = [JSON.stringify(await frameRects(page))];
  const steps = Math.min(6, total - 1);
  for (let k = 2; k <= steps + 1; k++) {
    await shuffle.click();
    await expect(hint).toHaveText(`Layout ${k} of ${total}`);
    await canvasSettled(page);
    seen.push(JSON.stringify(await frameRects(page)));
  }
  expect(new Set(seen).size).toBe(seen.length);
  // Each Shuffle is one undo step.
  await undo(page).click();
  await expect.poll(async () => JSON.stringify(await frameRects(page))).toBe(seen[seen.length - 2]);
  expect(errors).toEqual([]);
});

test('an area is added from the Arrange panel, selected by its tab, moved, resized, renamed, nudged and removed, each one undo step', async ({ page }) => {
  const errors = await blankPlanner(page);
  const added = await addArea(page);
  expect(added.name).toBe('Area 1');
  expect(added.kind).toBe('layout');
  await expect(layers(page).getByRole('heading', { name: 'Areas' })).toBeVisible();
  await expect(areaRows(page)).toHaveText([/Area 1/]);
  await expect(undo(page)).toBeEnabled();

  // Selected by its name tab, from nothing selected.
  await deselect(page);
  await expect(areaInspector(page)).toHaveCount(0);
  await areaTab(page, added.id).click();
  await expect(areaInspector(page)).toBeVisible();
  await expect(handle(page, 'se')).toBeVisible();

  // Dragged by its name tab: 12" right and 6" up.
  await pressAndDrag(page, await centreOf(areaTab(page, added.id)), {
    x: (await centreOf(areaTab(page, added.id))).x + 12 * (await pxPerInch(page)),
    y: (await centreOf(areaTab(page, added.id))).y - 6 * (await pxPerInch(page)),
  });
  await page.mouse.up();
  const moved = (await areaRects(page))[0];
  expect(moved?.x).toBeCloseTo(added.x + 12, 0);
  expect(moved?.y).toBeCloseTo(added.y + 6, 0);
  expect(moved?.w).toBe(added.w);
  await undo(page).click();
  expect((await areaRects(page))[0]).toMatchObject({ x: added.x, y: added.y });
  await redo(page).click();
  expect((await areaRects(page))[0]).toMatchObject({ x: moved?.x, y: moved?.y });

  // Dragged by its outline: 12" left again, grabbing the left edge half way up.
  const afterTab = (await areaRects(page))[0] as AreaRect;
  const edge = await wallPoint(page, afterTab.x, afterTab.y + afterTab.h / 2);
  await pressAndDrag(page, edge, { x: edge.x - 12 * (await pxPerInch(page)), y: edge.y });
  await page.mouse.up();
  expect((await areaRects(page))[0]?.x).toBeCloseTo(afterTab.x - 12, 0);
  expect((await areaRects(page))[0]?.y).toBeCloseTo(afterTab.y, 0);
  await expect(areaInspector(page)).toBeVisible();

  // Resized by the east handle: 6" wider, the left edge staying.
  const beforeResize = (await areaRects(page))[0] as AreaRect;
  await pressAndDrag(page, await centreOf(handle(page, 'e')), {
    x: (await centreOf(handle(page, 'e'))).x + 6 * (await pxPerInch(page)),
    y: (await centreOf(handle(page, 'e'))).y,
  });
  await page.mouse.up();
  const resized = (await areaRects(page))[0] as AreaRect;
  expect(resized.w).toBeCloseTo(beforeResize.w + 6, 0);
  expect(resized.x).toBeCloseTo(beforeResize.x, 1);
  expect(resized.h).toBe(beforeResize.h);
  await expect(field(areaInspector(page), 'Width')).toHaveValue(new RegExp(`^${Math.floor(resized.w)}`));
  await undo(page).click();
  expect((await areaRects(page))[0]?.w).toBe(beforeResize.w);
  await redo(page).click();
  expect((await areaRects(page))[0]?.w).toBe(resized.w);

  // Renamed in the inspector: the tab, the heading and the Layers row follow, and undo gives the name back.
  await field(areaInspector(page), 'Name').fill('Over the sofa');
  await field(areaInspector(page), 'Name').press('Enter');
  await expect(areaInspector(page).getByRole('heading', { name: 'Over the sofa' })).toBeVisible();
  await expect(areaRows(page)).toHaveText([/Over the sofa/]);
  expect((await areaRects(page))[0]?.name).toBe('Over the sofa');
  await undo(page).click();
  expect((await areaRects(page))[0]?.name).toBe('Area 1');
  await redo(page).click();
  expect((await areaRects(page))[0]?.name).toBe('Over the sofa');

  // Nudged with the arrow keys: 1/8" and, with Shift, 1".
  const rest = (await areaRects(page))[0] as AreaRect;
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await areaRects(page))[0]?.x).toBe(rest.x + 1 / 8);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(async () => (await areaRects(page))[0]?.y).toBe(rest.y + 1);
  await undo(page).click();
  expect((await areaRects(page))[0]?.y).toBe(rest.y);
  await redo(page).click();
  expect((await areaRects(page))[0]?.y).toBe(rest.y + 1);

  // Delete removes it, and undo brings it back where it was, with its name.
  const before = (await areaRects(page))[0] as AreaRect;
  await page.keyboard.press('Delete');
  await expect(areas(page)).toHaveCount(0);
  await expect(areaInspector(page)).toHaveCount(0);
  await expect(areaRows(page)).toHaveCount(0);
  await undo(page).click();
  await expect(areas(page)).toHaveCount(1);
  expect((await areaRects(page))[0]).toEqual(before);
  await redo(page).click();
  await expect(areas(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function pxPerInch(page: Page): Promise<number> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  return wall.width / (Number(await wallRect(page).getAttribute('width')) / SX);
}

test('the inside of an area is not a pointer target: a click selects the frame, a marquee selects pieces, and empty wall selects nothing', async ({ page }) => {
  const errors = await blankPlanner(page);
  const area = await addArea(page);
  const [inA, inB] = [
    { x: area.x + 4, y: area.y + 6 },
    { x: area.x + 24, y: area.y + 6 },
  ];
  await addFrame(page, inA.x, inA.y);
  await addFrame(page, inB.x, inB.y);
  const [a, b] = await frameRects(page);
  if (a === undefined || b === undefined) throw new Error('two frames expected');
  expect(inside(a, area) && inside(b, area)).toBe(true);
  await deselect(page);
  await expect(areaInspector(page)).toHaveCount(0);

  // A click on a frame inside the area selects the frame (one selection outline), not the area.
  await page.mouse.click((await centreOfRect(page, a)).x, (await centreOfRect(page, a)).y);
  await expect(outlines(page)).toHaveCount(1);
  await expect(page.locator(`svg [data-selection-for="${a.id}"]`)).toHaveCount(1);
  await expect(areaInspector(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();

  // A click on empty wall inside the area selects nothing, and certainly not the area.
  const empty = await wallPoint(page, area.x + area.w / 2, area.y + area.h - 4);
  await page.mouse.click(empty.x, empty.y);
  await expect(outlines(page)).toHaveCount(0);
  await expect(areaInspector(page)).toHaveCount(0);
  await expect(areaRows(page).first()).toHaveAttribute('aria-pressed', 'false');

  // A marquee started on empty wall inside the area, over both frames, selects the two frames.
  await pressAndDrag(page, await wallPoint(page, area.x + 2, area.y + area.h - 3), await wallPoint(page, area.x + area.w - 2, area.y + 4));
  await page.mouse.up();
  await expect(outlines(page)).toHaveCount(2);
  await expect(areaInspector(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: '2 pieces selected' })).toBeVisible();
  await expect(areaRows(page).first()).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('arranging one area from its inspector moves only the pieces inside it, in one undo step', async ({ page }) => {
  const errors = await blankPlanner(page);
  const area = await addArea(page);
  // Three frames in the area, set at odd spots so Salon has something to move, and two outside it.
  await addFrame(page, area.x + 2, area.y + 2);
  await addFrame(page, area.x + 30, area.y + 20);
  await addFrame(page, area.x + 14, area.y + 12);
  await addFrame(page, 4, 30);
  await addFrame(page, 120, 60);
  const before = await frameRects(page);
  const inArea = before.filter((r) => inside(r, area));
  const outside = before.filter((r) => !inside(r, area));
  expect(inArea).toHaveLength(3);
  expect(outside).toHaveLength(2);

  // Select the area through its Layers row and run Salon from its own inspector.
  await areaRows(page).first().click();
  await expect(areaInspector(page)).toBeVisible();
  await expect(areaInspector(page).getByTestId('area-pieces')).toHaveText('3 pieces in this area');
  await expect(areaInspector(page).getByTestId('area-layout-hint')).toHaveText('No layout yet');
  await areaInspector(page).getByRole('group', { name: 'Area layout' }).getByRole('button', { name: 'Salon', exact: true }).click();
  await expect(areaInspector(page).getByTestId('layout-status')).toContainText('Arranged 3 pieces');
  await expect(areaInspector(page).getByTestId('area-layout-hint')).not.toHaveText('No layout yet');

  const after = await frameRects(page);
  for (const r of outside) expect(after.find((p) => p.id === r.id)).toEqual(r);
  const movedIn = inArea.map((r) => after.find((p) => p.id === r.id) as PieceRect);
  expect(movedIn.some((p, i) => JSON.stringify(p) !== JSON.stringify(inArea[i]))).toBe(true);
  for (const p of movedIn) expect(inside(p, area), `${p.id} stays inside the area`).toBe(true);
  expect(await areaRects(page)).toEqual([area]);

  // One undo puts all three back, and the area has no layout again.
  await undo(page).click();
  expect(await frameRects(page)).toEqual(before);
  await expect(areaInspector(page).getByTestId('area-layout-hint')).toHaveText('No layout yet');
  // One step: the one before it is the last frame's move, not a piece of the arrangement.
  await undo(page).click();
  expect(await frameRects(page)).not.toEqual(before);
  await redo(page).click();
  await redo(page).click();
  expect(await frameRects(page)).toEqual(after);
  expect(errors).toEqual([]);
});

test('a keep-clear area is avoided by a whole-wall arrange, and a piece dragged into it is marked amber until it is dragged out', async ({ page }) => {
  const errors = await blankPlanner(page);
  const keepClear = await addArea(page, 'clear');
  expect(keepClear.kind).toBe('clear');
  expect(keepClear.name).toBe('Keep clear 1');
  await expect(areaInspector(page).getByTestId('area-keep-clear-note')).toBeVisible();
  await showAnySizes(page);
  for (let i = 0; i < 6; i++) await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(frames(page)).toHaveCount(6);
  await deselect(page);

  // Whole wall, nothing selected: Grid. No piece overlaps the keep-clear area afterwards.
  const arrange = inspector(page).getByTestId('auto-arrange');
  await arrange.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(arrange.getByTestId('layout-status')).toContainText('Arranged 6 pieces');
  const arranged = await frameRects(page);
  expect(arranged).toHaveLength(6);
  for (const r of arranged) expect(overlap(r, keepClear), `${r.id} overlaps the keep-clear area`).toBe(false);
  await expect(page.locator('svg [data-kind="item"][data-collision]')).toHaveCount(0);

  // Dragged into the keep-clear area: amber (it is only a warning). Dragged out: clear.
  const piece = arranged[0] as PieceRect;
  const pieceEl = page.locator(`svg [data-kind="item"][data-id="${piece.id}"]`);
  await pressAndDrag(page, await centreOfRect(page, piece), await centreOfRect(page, keepClear));
  await page.mouse.up();
  await expect(pieceEl).toHaveAttribute('data-collision', 'amber');
  await expect(page.locator('svg [data-kind="item"][data-collision="red"]')).toHaveCount(0);
  const dropped = (await frameRects(page)).find((r) => r.id === piece.id) as PieceRect;
  expect(overlap(dropped, keepClear)).toBe(true);

  await pressAndDrag(page, await centreOfRect(page, dropped), await centreOfRect(page, piece));
  await page.mouse.up();
  const out = (await frameRects(page)).find((r) => r.id === piece.id) as PieceRect;
  expect(overlap(out, keepClear)).toBe(false);
  await expect(pieceEl).not.toHaveAttribute('data-collision');
  expect(errors).toEqual([]);
});

test('a frame dragged into a keep-clear area is marked amber WHILE it is dragged, before the button is released', async ({ page }) => {
  const errors = await blankPlanner(page);
  const keepClear = await addArea(page, 'clear');
  await deselect(page);
  await addFrame(page, 4, 30);
  await deselect(page);
  const piece = (await frameRects(page))[0] as PieceRect;
  expect(overlap(piece, keepClear)).toBe(false);
  const pieceEl = page.locator(`svg [data-kind="item"][data-id="${piece.id}"]`);
  await expect(pieceEl).not.toHaveAttribute('data-collision');

  const from = await centreOfRect(page, piece);
  const inside = await centreOfRect(page, keepClear);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + inside.x) / 2, (from.y + inside.y) / 2, { steps: 4 });
  await page.mouse.move(inside.x, inside.y, { steps: 4 });
  // The button is still down: the preview already says amber, and only amber.
  await expect(pieceEl).toHaveAttribute('data-collision', 'amber');
  await expect(page.locator('svg [data-kind="item"][data-collision="red"]')).toHaveCount(0);
  // Back out of the area, still holding: the mark goes; in again: it comes back.
  await page.mouse.move(from.x, from.y, { steps: 6 });
  await expect(pieceEl).not.toHaveAttribute('data-collision');
  await page.mouse.move(inside.x, inside.y, { steps: 6 });
  await expect(pieceEl).toHaveAttribute('data-collision', 'amber');
  await page.mouse.up();
  await expect(pieceEl).toHaveAttribute('data-collision', 'amber');
  expect(errors).toEqual([]);
});

test('"Follow the whole wall" returns an area that was arranged on its own to following the wall, in one undo step', async ({ page }) => {
  const errors = await blankPlanner(page);
  const area = await addArea(page);
  await addFrame(page, area.x + 2, area.y + 2);
  await addFrame(page, area.x + 30, area.y + 20);
  await addFrame(page, area.x + 14, area.y + 12);
  await areaRows(page).first().click();
  await expect(areaInspector(page)).toBeVisible();
  const follow = areaInspector(page).getByRole('group', { name: 'Area layout' }).getByRole('button', { name: 'Follow the whole wall' });
  const hint = areaInspector(page).getByTestId('area-layout-hint');
  // Following the wall to begin with: that is the active state.
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toHaveText('No layout yet');

  await areaInspector(page).getByRole('group', { name: 'Area layout' }).getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(areaInspector(page).getByTestId('layout-status')).toContainText('Arranged 3 pieces');
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await expect(hint).toHaveText('Arranged as Grid');
  const arranged = await frameRects(page);

  // Back to following the wall: the frames stay where they are, the area has no mode of its own.
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toHaveText('No layout yet');
  expect(await frameRects(page)).toEqual(arranged);
  // One undo step: it gives the area's own mode back and nothing else.
  await undo(page).click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await expect(hint).toHaveText('Arranged as Grid');
  expect(await frameRects(page)).toEqual(arranged);
  await redo(page).click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('"Suggest areas" adds the areas a wall has room for, and is then disabled with the reason', async ({ page }) => {
  const errors = await blankPlanner(page);
  await expect(suggestAreas(page)).toBeEnabled();
  await suggestAreas(page).click();
  expect(await areas(page).count()).toBeGreaterThanOrEqual(1);
  const suggested = await areaRects(page);
  expect(suggested.every((a) => a.kind === 'layout')).toBe(true);
  // Nothing more to suggest now: disabled, and the wrapper says why.
  await expect(suggestAreas(page)).toBeDisabled();
  await expect(inspector(page).locator('span[title^="Nothing to suggest"]')).toHaveCount(1);
  // All of it was one undo step.
  await undo(page).click();
  await expect(areas(page)).toHaveCount(0);
  await expect(suggestAreas(page)).toBeEnabled();
  await redo(page).click();
  expect(await areaRects(page)).toEqual(suggested);
  expect(errors).toEqual([]);
});

test('areas are left out of the PNG export, and the wall around them is as plain as ever', async ({ page }) => {
  const errors = await blankPlanner(page);
  const layout = await addArea(page);
  const clear = await addArea(page, 'clear');
  // A frame far from the areas, as a control that the sampling below reads the picture where it should.
  await addFrame(page, 4, 30);
  const frame = (await frameRects(page))[0] as PieceRect;
  expect(overlap(frame, layout) || overlap(frame, clear)).toBe(false);
  await expect(areas(page)).toHaveCount(2);

  const image = await fileDownload(page, 'Export image (PNG)');
  // 144" wide in 2880 px, inside a 60 px margin: 20 px to the inch, y running down from the top of the wall.
  const px = (inches: number): number => Math.round(60 + 20 * inches);
  const region = { x: px(layout.x - 2), y: px(96 - (layout.y + layout.h) - 6), w: Math.round(20 * (layout.w + 4)), h: Math.round(20 * (layout.h + 8)) };
  const result = await page.evaluate(
    async ({ base64, region, control }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      const data = context.getImageData(region.x, region.y, region.w, region.h).data;
      let different = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] !== 0xf4 || data[i + 1] !== 0xf1 || data[i + 2] !== 0xea || data[i + 3] !== 255) different++;
      return { different, control: [...context.getImageData(control.x, control.y, 1, 1).data] };
    },
    { base64: image.bytes.toString('base64'), region, control: { x: px(frame.x + 0.5), y: px(96 - frame.y - frame.h + 0.5) } },
  );
  // The black moulding where the frame hangs; wall colour (#f4f1ea) over every pixel of the areas, their outlines and their tabs.
  expect(Math.max(...result.control.slice(0, 3))).toBeLessThan(0x40);
  expect(result.different).toBe(0);
  expect(errors).toEqual([]);
});

test('a wall with areas survives a reload, and Export JSON then Import JSON brings them back at schema version 3', async ({ page }) => {
  const errors = await blankPlanner(page);
  const layout = await addArea(page);
  await field(areaInspector(page), 'Name').fill('Over the sofa');
  await field(areaInspector(page), 'Name').press('Enter');
  const clear = await addArea(page, 'clear');
  await field(areaInspector(page), 'Width').fill('30');
  await field(areaInspector(page), 'Width').press('Enter');
  const expected = (await areaRects(page)).map((a) => ({ name: a.name, kind: a.kind, x: a.x, y: a.y, w: a.w, h: a.h }));
  expect(expected.map((a) => a.name)).toEqual(['Over the sofa', clear.name]);
  expect(expected[1]?.w).toBe(30);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await expect(areas(page)).toHaveCount(2);
  await canvasSettled(page);
  expect((await areaRects(page)).map((a) => ({ name: a.name, kind: a.kind, x: a.x, y: a.y, w: a.w, h: a.h }))).toEqual(expected);
  expect((await areaRects(page))[0]?.id).toBe(layout.id);
  await expect(areaRows(page)).toHaveText([/Over the sofa/, new RegExp(clear.name)]);

  const exported = await fileDownload(page, 'Export JSON');
  const json = JSON.parse(exported.bytes.toString('utf8')) as { schemaVersion: number; areaOrder: string[]; areas: Record<string, { name: string; kind: string }> };
  expect(json.schemaVersion).toBe(4);
  expect(json.areaOrder).toHaveLength(2);
  expect(json.areaOrder.map((id) => json.areas[id]?.name)).toEqual(['Over the sofa', clear.name]);
  expect(json.areaOrder.map((id) => json.areas[id]?.kind)).toEqual(['layout', 'clear']);

  // Imported, the copy opens as a wall of its own with the same areas.
  await importJsonFile(page, exported.name, exported.bytes);
  await expect(page.getByRole('textbox', { name: 'Wall name' })).toHaveValue('Untitled wall 2');
  await expect(areas(page)).toHaveCount(2);
  await canvasSettled(page);
  expect((await areaRects(page)).map((a) => ({ name: a.name, kind: a.kind, x: a.x, y: a.y, w: a.w, h: a.h }))).toEqual(expected);
  expect(errors).toEqual([]);
});

test('with an area selected the inspector has no serious accessibility problem, and its Layers row works from the keyboard', async ({ page }) => {
  const errors = await collectErrors(page);
  await openPlanner(page, { wall: 'example' });
  // The example room's two layout areas are in Layers; one is picked from the keyboard alone.
  await expect(areaRows(page)).toHaveCount(2);
  const row = areaRows(page).first();
  const id = (await row.getAttribute('data-layer-for')) as string;

  // Reached by Tab from the top of the page.
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  let reached = false;
  for (let i = 0; i < 80 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate((want) => (document.activeElement as HTMLElement | null)?.dataset.layerFor === want, id);
  }
  expect(reached, 'Tab reaches the area row in Layers').toBe(true);
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(areaInspector(page)).toHaveAttribute('data-inspector-for', id);
  await expect(areaInspector(page).getByRole('heading', { name: 'Between the doors' })).toBeVisible();
  await expect(areaTab(page, id)).toBeVisible();
  // Space picks the next row, reached by Tab (an arrow key would nudge the selected area).
  await page.keyboard.press('Tab');
  const other = areaRows(page).nth(1);
  await expect(other).toBeFocused();
  await page.keyboard.press('Space');
  await expect(other).toHaveAttribute('aria-pressed', 'true');
  await expect(areaInspector(page).getByRole('heading', { name: 'Right of the door' })).toBeVisible();

  await audit(page, 'a selected layout area and its inspector');
  expect(errors).toEqual([]);
});
