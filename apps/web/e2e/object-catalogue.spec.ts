import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall, showAnySizes } from './helpers';

/** Each test starts with no saved walls. */
test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const objects = (page: Page): Locator => page.locator('svg [data-type="object"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const catalogue = (page: Page): Locator => library(page).getByRole('list', { name: 'Object catalogue', exact: true });
const entries = (page: Page): Locator => catalogue(page).getByRole('button');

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
  await showAnySizes(page);
  return errors;
}

test('the catalogue lists every piece, and category and search narrow it', async ({ page }) => {
  const errors = await openPlanner(page);
  await expect(entries(page)).toHaveCount(117);
  await library(page).getByRole('combobox', { name: 'Object category' }).selectOption({ label: 'Mirrors (16)' });
  await expect(entries(page)).toHaveCount(16);
  await library(page).getByRole('searchbox', { name: 'Search the object catalogue' }).fill('sunburst');
  const narrowed = await entries(page).count();
  expect(narrowed).toBeGreaterThan(0);
  expect(narrowed).toBeLessThan(16);
  await library(page).getByRole('searchbox', { name: 'Search the object catalogue' }).fill('zzzzqx');
  await expect(entries(page)).toHaveCount(0);
  await expect(library(page).getByText('No pieces match.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('clicking a sunburst mirror adds a radial object drawn as its own picture, selected', async ({ page }) => {
  const errors = await openPlanner(page);
  await library(page).locator('[data-piece="catalogue:mirror-sunburst-brass-30"]').click();
  const drawn = page.locator('svg [data-type="object"][data-shape="radial"]');
  await expect(drawn).toHaveCount(1);
  // The catalogue drawing takes over from the plain sunburst once it has loaded.
  await expect(drawn.locator('[data-part="art"]')).toHaveCount(1);
  await expect(drawn.locator('[data-part="core"]')).toHaveCount(0);
  await expect(layers(page).locator('button[data-layer-for][aria-pressed="true"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a shelf object dragged from the catalogue sits on a shelf', async ({ page }) => {
  const errors = await openPlanner(page);
  await library(page).locator('[data-piece="shelf:36"]').click();
  const panel = inspector(page);
  await type(field(panel, 'Left edge, from left wall'), '50');
  await type(field(panel, 'Bottom edge, from floor'), '39.25');
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('no wall');
  const scale = wall.width / WALL.w;
  // The 4" x 6" bookends are held by their middle: 3" above their bottom edge, just above the shelf's top at 40".
  const to = { x: wall.x + 68 * scale, y: wall.y + (WALL.h - 43.3) * scale };
  const piece = library(page).locator('[data-piece="catalogue:surface-bookends-marble"]');
  await piece.scrollIntoViewIfNeeded();
  const entry = await piece.boundingBox();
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
  expect(errors).toEqual([]);
});

test('a catalogue piece shows its name in the inspector and heads its shopping line', async ({ page }) => {
  const errors = await openPlanner(page);
  await library(page).locator('[data-piece="catalogue:mirror-sunburst-brass-30"]').click();
  const panel = inspector(page);
  await expect(panel.getByTestId('catalogue-piece')).toContainText('Mirror');
  const shape = panel.getByRole('combobox', { name: 'Shape' });
  await expect(shape).toHaveValue('radial');
  await shape.selectOption('ellipse');
  await expect(shape).toHaveValue('ellipse');
  await shape.selectOption('radial');
  await expect(shape).toHaveValue('radial');
  const name = (await panel.getByTestId('catalogue-piece').innerText()).split(' · ')[0] ?? '';
  expect(name).not.toBe('');
  await page.getByRole('banner').getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu', { name: 'File' }).getByRole('menuitem', { name: 'Shopping list…', exact: true }).click();
  const line = page.getByRole('dialog', { name: 'Shopping list' }).getByTestId('shopping-line');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(name);
  expect(errors).toEqual([]);
});
