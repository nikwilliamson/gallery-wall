/**
 * The Library's "Real frames" tab: the retailers' frames, searched, filtered and listed by
 * product, each size a chip that adds that product by a click, a drag or the keyboard.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearSavedWalls, openPlanner } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };
const ABEL_8X10 = 'cb2|abel black picture frame|black|8x10';

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const ghost = (page: Page): Locator => page.locator('svg [data-part="placing-ghost"]');
const field = (name: string) => (page: Page): Locator => inspector(page).getByRole('textbox', { name, exact: true });
const width = field('Width');
const height = field('Height');
const fromLeft = field('Left edge, from left wall');
const fromFloor = field('Bottom edge, from floor');
const search = (page: Page): Locator => library(page).getByRole('searchbox', { name: 'Search frames' });
const tiles = (page: Page): Locator => library(page).getByTestId('product-tile');
const list = (page: Page): Locator => library(page).locator('[data-part="product-list"]');
const count = (page: Page): Locator => library(page).getByText(/: \d+ products?$/);
const filtersButton = (page: Page): Locator => library(page).getByRole('button', { name: /^Filters/ });
const chip = (page: Page, id: string): Locator => library(page).locator(`[data-product-size="${id}"]`);

/** Inches from a length the inspector shows: `9"`, `95 1/2"`. */
function inchesOf(text: string): number {
  const match = /^(\d+)?(?: ?(\d+)\/(\d+))?"$/.exec(text.trim());
  if (match === null) throw new Error(`not a length in inches: ${text}`);
  return Number(match[1] ?? 0) + (match[2] === undefined ? 0 : Number(match[2]) / Number(match[3]));
}

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<{ x: number; y: number }> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const pxPerInch = wall.width / WALL.w;
  return { x: wall.x + xIn * pxPerInch, y: wall.y + (WALL.h - yIn) * pxPerInch };
}

async function openRealFrames(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await openPlanner(page);
  await expect(tiles(page).first()).toBeVisible();
  return errors;
}

test('Real frames opens first and lists products; the search narrows them', async ({ page }) => {
  const errors = await openRealFrames(page);
  await expect(library(page).getByRole('tablist', { name: 'Frames' })).toBeVisible();
  await expect(library(page).getByRole('tab', { name: 'Real frames' })).toHaveAttribute('aria-selected', 'true');
  await expect(library(page).getByRole('tab', { name: 'Any size' })).toHaveAttribute('aria-selected', 'false');
  await expect(count(page)).toHaveText(/^All frames: \d+ products$/);

  await search(page).fill('abel');
  await expect(tiles(page).filter({ hasText: 'Abel Black Picture Frame' }).first()).toBeVisible();
  await expect(count(page)).toHaveText(/: \d+ products?$/);
  await expect(count(page)).toContainText('matching "abel"');
  const abel = tiles(page).filter({ hasText: 'Abel Black Picture Frame' }).first();
  await expect(abel).toContainText('CB2');
  await expect(abel.locator('[data-part="price"]')).toHaveText(/^\$[\d.,]+(-\$[\d.,]+)?$|^No price$/);
  await expect(chip(page, ABEL_8X10)).toHaveAccessibleName(/^Abel Black Picture Frame, 8x10, (\$[\d.,]+|No price)$/);

  // Nothing found: the sentence, and a way back.
  await search(page).fill('zzzz');
  await expect(tiles(page)).toHaveCount(0);
  await expect(library(page).getByText('No frames match. Clear a filter or change the search.')).toBeVisible();
  await library(page).getByRole('button', { name: 'Clear search' }).last().click();
  await expect(search(page)).toHaveValue('');
  await expect(count(page)).toHaveText(/^All frames: /);

  // The generic sizes are a tab away.
  await library(page).getByRole('tab', { name: 'Any size' }).click();
  await expect(library(page).getByRole('list', { name: 'Frame sizes' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('filters are labelled and narrow the list; Clear filters brings it back', async ({ page }) => {
  const errors = await openRealFrames(page);
  const all = await count(page).textContent();
  await filtersButton(page).click();
  await expect(filtersButton(page)).toHaveAttribute('aria-expanded', 'true');
  const finish = library(page).getByRole('group', { name: 'Finish' });
  await expect(library(page).getByRole('group', { name: 'Retailer' })).toBeVisible();
  await expect(library(page).getByRole('toolbar', { name: 'Size' })).toBeVisible();
  await expect(library(page).getByRole('combobox', { name: 'Art size' })).toBeVisible();
  await expect(library(page).getByRole('combobox', { name: 'Shape' })).toBeVisible();
  await expect(library(page).getByRole('spinbutton', { name: 'Min $' })).toBeVisible();
  await expect(library(page).getByRole('spinbutton', { name: 'Max $' })).toBeVisible();
  await expect(library(page).getByRole('checkbox', { name: 'On sale' })).toBeVisible();

  await finish.getByRole('checkbox', { name: 'Black' }).check();
  await expect(filtersButton(page)).toHaveAccessibleName(/1 on/);
  await expect(count(page)).toHaveText(/^black: \d+ products$/);
  const shown = tiles(page);
  await expect(shown.first()).toBeVisible();
  for (const tile of await shown.all()) {
    await expect(tile).toHaveAttribute('data-family', 'black');
    const named = tile.locator('[data-part="finish"]');
    if ((await named.count()) > 0) await expect(named).toHaveText(/black|graphite/i);
  }

  // Two more: a size and a price limit.
  await library(page).getByRole('button', { name: 'Large' }).click();
  await library(page).getByRole('spinbutton', { name: 'Max $' }).fill('100');
  await expect(filtersButton(page)).toHaveAccessibleName('Filters, 3 on');
  await expect(count(page)).toHaveText(/^black, large, under \$100: \d+ products?$/);

  await library(page).getByRole('button', { name: 'Clear filters' }).click();
  await expect(count(page)).toHaveText(all ?? '');
  await expect(filtersButton(page)).toHaveAccessibleName('Filters');
  await expect(finish.getByRole('checkbox', { name: 'Black' })).not.toBeChecked();
  await expect(library(page).getByRole('spinbutton', { name: 'Max $' })).toHaveValue('');
  expect(errors).toEqual([]);
});

test('clicking a size adds that product; dragging one drops it where it lands', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await chip(page, ABEL_8X10).click();
  await expect(items(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  // The Abel 8 × 10 is 9" × 11" outside.
  await expect(width(page)).toHaveValue('9"');
  await expect(height(page)).toHaveValue('11"');

  // Another of its sizes, dragged onto the wall: the ghost follows, and it lands centred on the drop.
  const other = tiles(page).filter({ hasText: 'Abel Black Picture Frame' }).first().locator('[data-product-size]').nth(1);
  await expect(other).toBeVisible();
  const from = await other.boundingBox();
  if (from === null) throw new Error('the chip is not drawn');
  const target = await wallPoint(page, 110, 30);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y, { steps: 4 });
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await expect(ghost(page)).toHaveCount(1);
  await expect(items(page)).toHaveCount(1);
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(2);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 2' })).toBeVisible();
  const w = inchesOf(await width(page).inputValue());
  const h = inchesOf(await height(page).inputValue());
  const left = inchesOf(await fromLeft(page).inputValue());
  const bottom = inchesOf(await fromFloor(page).inputValue());
  expect(Math.abs(left + w / 2 - 110)).toBeLessThanOrEqual(0.25);
  expect(Math.abs(bottom + h / 2 - 30)).toBeLessThanOrEqual(0.25);

  // One undo step takes it away again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(items(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('only the tiles on screen are rendered, and the last product can be reached', async ({ page }) => {
  const errors = await openRealFrames(page);
  const total = Number((await tiles(page).first().getAttribute('aria-setsize')) ?? 0);
  expect(total).toBeGreaterThan(100);
  expect(await tiles(page).count()).toBeLessThan(40);
  await list(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  const last = tiles(page).and(page.locator(`[aria-posinset="${total}"]`));
  await expect(last).toBeVisible();
  await expect(last).toBeInViewport();
  expect(await tiles(page).count()).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test('keyboard: Tab reaches the search, the filters and the chips; Enter on a chip adds it', async ({ page }) => {
  const errors = await openRealFrames(page);
  const focusedTile = (): Promise<number> =>
    page.evaluate(() => Number(document.activeElement?.closest('[data-testid="product-tile"]')?.getAttribute('aria-posinset') ?? 0));

  // From the tabs: the search, the Filters button, then the first chip.
  await library(page).getByRole('tab', { name: 'Real frames' }).focus();
  await page.keyboard.press('Tab');
  await expect(search(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(filtersButton(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('data-product-size', /\|/);
  expect(await focusedTile()).toBe(1);

  // Tab walks on down the list, past the tiles that were rendered at first.
  let deepest = 1;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    deepest = Math.max(deepest, await focusedTile());
  }
  expect(deepest).toBeGreaterThan(12);
  await expect(page.locator(':focus')).toBeInViewport();

  // Enter adds the size in focus.
  await page.keyboard.press('Enter');
  await expect(items(page)).toHaveCount(1);

  // The filters open from the keyboard, and a finish ticks with Space.
  await filtersButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(filtersButton(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(library(page).getByRole('checkbox', { name: 'Black' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(filtersButton(page)).toHaveAccessibleName('Filters, 1 on');
  expect(errors).toEqual([]);
});
