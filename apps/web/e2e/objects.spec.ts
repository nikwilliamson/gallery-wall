import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall, showAnySizes } from './helpers';

/** Each test starts with no saved walls. */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const SX = 16;
const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const objects = (page: Page): Locator => page.locator('svg [data-type="object"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const shapeSelect = (page: Page): Locator => inspector(page).getByRole('combobox', { name: 'Shape' });
const body = (page: Page): Locator => objects(page).locator('[data-part="body"]');
/** The Layers row button of the piece called `name`, by its text (a collision dot's tooltip is part of its accessible name). */
const row = (page: Page, name: string): Locator => layers(page).locator('button[data-layer-for]').filter({ hasText: new RegExp(`^${name}$`) });

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

async function addObject(page: Page, shape: string): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator(`[data-piece="object:${shape}"]`).click();
  await expect(items(page)).toHaveCount(before + 1);
}

/** How many vertices the drawn polygon has. */
const vertexCount = async (polygon: Locator): Promise<number> => ((await polygon.getAttribute('points')) ?? '').trim().split(/\s+/).length;

/** Drags a resize handle by the given inches (right and up are positive), and lets go. */
async function dragHandle(page: Page, name: string, dxIn: number, dyIn: number): Promise<void> {
  const handle = await page.locator(`svg [data-handle="${name}"]`).boundingBox();
  const wall = await wallRect(page).boundingBox();
  if (handle === null || wall === null) throw new Error('nothing to drag');
  const pxPerInch = wall.width / WALL.w;
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const to = { x: from.x + dxIn * pxPerInch, y: from.y - dyIn * pxPerInch };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('the library lists the five object shapes, and each one is drawn as its own SVG shape', async ({ page }) => {
  const errors = await openPlanner(page);
  await showAnySizes(page);
  const entries = library(page).getByRole('list', { name: 'Objects', exact: true }).getByRole('button');
  await expect(entries).toHaveCount(5);
  await expect(entries.locator('span:first-child')).toHaveText(['Rectangle', 'Circle', 'Ellipse', 'Rounded rectangle', 'Polygon']);
  await expect(entries.locator('[data-part="size"]')).toHaveText(['12" × 12"', '12" dia.', '16" × 10"', '12" × 16"', '12" × 12"']);

  const expected: Array<[shape: string, tag: string]> = [
    ['rect', 'rect'],
    ['circle', 'circle'],
    ['ellipse', 'ellipse'],
    ['roundedRect', 'rect'],
    ['polygon', 'polygon'],
  ];
  for (const [i, [shape, tag]] of expected.entries()) {
    await addObject(page, shape);
    const drawn = page.locator(`svg [data-type="object"][data-shape="${shape}"]`);
    await expect(drawn).toHaveCount(1);
    await expect(drawn.locator(`${tag}[data-part="body"]`)).toHaveCount(1);
    await expect(inspector(page).getByRole('heading', { name: `Object ${i + 1}` })).toBeVisible();
    await expect(shapeSelect(page)).toHaveValue(shape);
    await expect(row(page, `Object ${i + 1}`)).toHaveAttribute('aria-pressed', 'true');
  }
  const byShape = (shape: string): Locator => page.locator(`svg [data-shape="${shape}"] [data-part="body"]`);
  // The circle is 12" across; the ellipse fills its 16" x 10" box; the rounded rectangle has 1" corners; the polygon is a hexagon.
  await expect(byShape('circle')).toHaveAttribute('r', String(6 * SX));
  await expect(byShape('ellipse')).toHaveAttribute('rx', String(8 * SX));
  await expect(byShape('ellipse')).toHaveAttribute('ry', String(5 * SX));
  await expect(byShape('roundedRect')).toHaveAttribute('rx', String(SX));
  await expect(byShape('rect')).not.toHaveAttribute('rx');
  expect(await vertexCount(byShape('polygon'))).toBe(6);
  // The fill is the same neutral on all of them, and not a frame's.
  const fills = await body(page).evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute('fill')))]);
  expect(fills).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a circle stays as wide as it is tall: one Diameter field, and every handle scales it whole', async ({ page }) => {
  const errors = await openPlanner(page);
  await addObject(page, 'circle');
  const panel = inspector(page);
  await expect(field(panel, 'Diameter')).toHaveValue('12"');
  await expect(field(panel, 'Width')).toHaveCount(0);

  // A side handle, which on a free piece would change one side only.
  await dragHandle(page, 'e', 4, 0);
  const r = Number(await body(page).getAttribute('r'));
  expect(r).toBeGreaterThan(6 * SX);
  const diameter = (await field(panel, 'Diameter').inputValue()).replace('"', '');
  const [whole, fraction] = diameter.split(' ');
  const inches = Number(whole) + (fraction === undefined ? 0 : Number(fraction.split('/')[0]) / Number(fraction.split('/')[1]));
  expect(inches * SX).toBe(2 * r);
  // The selection outline is square.
  const outline = await page.locator('svg [data-selection-for]').boundingBox();
  expect(Math.abs((outline?.width ?? 0) - (outline?.height ?? 1))).toBeLessThan(0.5);

  await type(field(panel, 'Diameter'), '9');
  await expect(body(page)).toHaveAttribute('r', String(4.5 * SX));

  // An ellipse turned into a circle takes its shorter side.
  await addObject(page, 'ellipse');
  await expect(field(panel, 'Width')).toHaveValue('16"');
  await shapeSelect(page).selectOption('circle');
  await expect(field(panel, 'Diameter')).toHaveValue('10"');
  // And back to a rectangle it is free again.
  await shapeSelect(page).selectOption('rect');
  await expect(field(panel, 'Width')).toHaveValue('10"');
  await type(field(panel, 'Width'), '14');
  await expect(field(panel, 'Height')).toHaveValue('10"');
  expect(errors).toEqual([]);
});

test('a polygon’s Sides field draws it afresh with that many, from 3 to 12; rotating turns its points', async ({ page }) => {
  const errors = await openPlanner(page);
  await addObject(page, 'polygon');
  const panel = inspector(page);
  const sides = field(panel, 'Sides');
  await expect(sides).toHaveValue('6');
  expect(await vertexCount(body(page))).toBe(6);

  await type(sides, '8');
  expect(await vertexCount(body(page))).toBe(8);
  await type(sides, '3');
  expect(await vertexCount(body(page))).toBe(3);

  for (const bad of ['2', '13', '4.5', 'six']) {
    await sides.fill(bad);
    await sides.press('Enter');
    await expect(panel.getByRole('alert')).toBeVisible();
    expect(await vertexCount(body(page))).toBe(3);
  }
  await sides.fill('2');
  await sides.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText('A polygon has 3 to 12 sides');
  await sides.press('Escape');
  await expect(sides).toHaveValue('3');

  // A triangle points up; turned a quarter turn it points right, and is still a triangle.
  await type(field(panel, 'Width'), '10');
  const up = await body(page).getAttribute('points');
  await panel.getByRole('button', { name: 'Rotate 90°' }).click();
  await expect(objects(page)).toHaveAttribute('data-rotation', '90');
  const right = await body(page).getAttribute('points');
  expect(right).not.toBe(up);
  expect(await vertexCount(body(page))).toBe(3);
  await expect(field(panel, 'Width')).toHaveValue('12"');
  await expect(field(panel, 'Height')).toHaveValue('10"');
  // New sides are drawn the way up the piece is now, and turning back restores the first shape.
  await panel.getByRole('button', { name: 'Rotate 90°' }).click();
  await expect(body(page)).toHaveAttribute('points', up ?? '');
  // The other shapes have no Sides field.
  await shapeSelect(page).selectOption('ellipse');
  await expect(sides).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a rounded rectangle’s corner radius is at most half its shorter side', async ({ page }) => {
  const errors = await openPlanner(page);
  await addObject(page, 'roundedRect');
  const panel = inspector(page);
  const radius = field(panel, 'Corner radius');
  await expect(radius).toHaveValue('1"');

  await type(radius, '3');
  await expect(body(page)).toHaveAttribute('rx', String(3 * SX));
  // 12" x 16": six inches is the most.
  await radius.fill('6 1/16');
  await radius.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText('The radius can\'t be more than half the shorter side (6")');
  await expect(body(page)).toHaveAttribute('rx', String(3 * SX));
  await radius.press('Escape');
  await type(radius, '6');
  await expect(body(page)).toHaveAttribute('rx', String(6 * SX));
  await type(radius, '0');
  await expect(body(page)).toHaveAttribute('rx', '0');
  // Only a rounded rectangle has the field.
  await shapeSelect(page).selectOption('rect');
  await expect(radius).toHaveCount(0);
  await shapeSelect(page).selectOption('roundedRect');
  await expect(radius).toHaveValue('0"');
  expect(errors).toEqual([]);
});

test('an object’s depth is kept across a reload, and several objects share one depth field', async ({ page }) => {
  const errors = await openPlanner(page);
  await addObject(page, 'polygon');
  const panel = inspector(page);
  const depth = field(panel, 'Projection from wall');
  await expect(depth).toHaveValue('0"');
  await type(depth, '4 1/2');
  await expect(depth).toHaveValue('4 1/2"');
  await type(field(panel, 'Sides'), '5');
  await addObject(page, 'circle');
  await expect(depth).toHaveValue('0"');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await expect(items(page)).toHaveCount(2);
  await canvasSettled(page);
  await row(page, 'Object 1').click();
  await expect(depth).toHaveValue('4 1/2"');
  await expect(shapeSelect(page)).toHaveValue('polygon');
  await expect(field(panel, 'Sides')).toHaveValue('5');
  expect(await vertexCount(page.locator('svg [data-shape="polygon"] [data-part="body"]'))).toBe(5);

  // Both selected: the one field they share is the depth, mixed until it is set.
  await row(page, 'Object 2').click({ modifiers: ['Shift'] });
  await expect(panel.getByRole('heading', { name: 'Objects' })).toBeVisible();
  await expect(depth).toHaveAttribute('data-mixed', 'true');
  await type(depth, '3');
  await row(page, 'Object 2').click();
  await expect(depth).toHaveValue('3"');
  await row(page, 'Object 1').click();
  await expect(depth).toHaveValue('3"');
  // An object and a frame have nothing type-specific in common.
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:6x8"]').click();
  await row(page, 'Object 1').click({ modifiers: ['Shift'] });
  await expect(panel.getByRole('heading', { name: 'Objects' })).toHaveCount(0);
  await expect(depth).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an object can be dragged out of the library and set down on a shelf', async ({ page }) => {
  const errors = await openPlanner(page);
  await showAnySizes(page);
  await library(page).locator('[data-piece="shelf:36"]').click();
  const panel = inspector(page);
  await type(field(panel, 'Left edge, from left wall'), '50');
  await type(field(panel, 'Bottom edge, from floor'), '39.25');
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('no wall');
  const scale = wall.width / WALL.w;
  // The 12" circle is held by its middle: 6" above its bottom edge, a little above the shelf's top at 40".
  const to = { x: wall.x + 68 * scale, y: wall.y + (WALL.h - 46.3) * scale };
  const entry = await library(page).locator('[data-piece="object:circle"]').boundingBox();
  if (entry === null) throw new Error('no entry');
  await page.mouse.move(entry.x + entry.width / 2, entry.y + entry.height / 2);
  await page.mouse.down();
  await page.mouse.move((entry.x + to.x) / 2, (entry.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect(objects(page)).toHaveCount(1);
  await expect(field(panel, 'Bottom edge, from floor')).toHaveValue('40"');
  const shelfId = await page.locator('svg [data-type="shelf"]').getAttribute('data-id');
  await expect(objects(page)).toHaveAttribute('data-parent', shelfId ?? '');
  await expect(layers(page).locator('li[data-on-shelf]')).toHaveCount(1);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
