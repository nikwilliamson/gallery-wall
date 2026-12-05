/**
 * The Library's "Real frames" tab: the retailers' frames, searched, filtered (in a popover
 * beside the list) and listed by product in the library's own scroller, each distinct size a
 * chip that adds that product by a click, a drag or the keyboard.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearSavedWalls, closeEditWall, fileDownload, importJsonFile, openEditWall, openPlanner, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const WALL = { w: 144, h: 96 };
const ABEL_8X10 = 'cb2|abel black picture frame|black|8x10';

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const scroller = (page: Page): Locator => library(page).locator('[data-part="real-frames"]');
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
const tileAt = (page: Page, position: number): Locator => library(page).locator(`[data-testid="product-tile"][aria-posinset="${position}"]`);
const count = (page: Page): Locator => library(page).locator('[data-part="count"]');
const filtersButton = (page: Page): Locator => library(page).getByRole('button', { name: /^Filters/ });
/** The Filters button while its popover is open: the popover is modal, so the rest of the page is hidden from the accessibility tree. */
const filtersTrigger = (page: Page): Locator => library(page).locator('[data-slot="popover-trigger"]');
const filters = (page: Page): Locator => page.getByRole('dialog', { name: 'Filters' });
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

/** The chip in focus: its catalogue id, its tile's place in the list, and its place among its tile's chips. */
const focused = (page: Page): Promise<{ id: string | null; tile: number; chip: number }> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const tile = el?.closest('[data-testid="product-tile"]');
    const chips = tile === null || tile === undefined ? [] : [...tile.querySelectorAll('[data-product-size]')];
    return { id: el?.getAttribute('data-product-size') ?? null, tile: Number(tile?.getAttribute('aria-posinset') ?? 0), chip: el === null ? -1 : chips.indexOf(el) };
  });

test('Real frames opens first and lists products; the search narrows them', async ({ page }) => {
  const errors = await openRealFrames(page);
  await expect(library(page).getByRole('tablist', { name: 'Library' })).toBeVisible();
  await expect(library(page).getByRole('tab', { name: 'Real frames' })).toHaveAttribute('aria-selected', 'true');
  await expect(library(page).getByRole('tab', { name: 'Other pieces' })).toHaveAttribute('aria-selected', 'false');
  // Nothing but the frames in this tab: no gallery pieces group, no canvases, no hint.
  await expect(library(page).getByRole('button', { name: 'Gallery pieces' })).toHaveCount(0);
  await expect(library(page).getByText('Click to add, or drag onto the wall.')).toBeHidden();
  // The orientation toggle is in the bar.
  await expect(library(page).getByRole('radio', { name: 'Landscape' })).toBeVisible();
  await expect(count(page)).toHaveText(/^\d+ products$/);

  await search(page).fill('abel');
  await expect(tiles(page).filter({ hasText: 'Abel Black Picture Frame' }).first()).toBeVisible();
  // The count does not repeat the search: it is in its box.
  await expect(count(page)).toHaveText(/^\d+ products?$/);
  const abel = tiles(page).filter({ hasText: 'Abel Black Picture Frame' }).first();
  await expect(abel).toContainText('CB2');
  await expect(abel.locator('[data-part="price"]')).toHaveText(/^(\$[\d.,]+(–\$[\d.,]+)?( was \$[\d.,]+(–\$[\d.,]+)?| Sale)?|No price)$/);
  await expect(chip(page, ABEL_8X10)).toHaveAccessibleName(/^Abel Black Picture Frame, 8 × 10, (\$[\d.,]+|No price)$/);
  await expect(chip(page, ABEL_8X10)).toHaveText('8 × 10');

  // However long the search, the count is one line, the full width of the panel.
  await search(page).fill('black wood wall picture frame with interchangeable mats');
  expect((await count(page).boundingBox())?.height ?? 0).toBeLessThanOrEqual(17);
  expect((await count(page).boundingBox())?.width ?? 0).toBeGreaterThan(200);

  // Nothing found: the sentence, and a way back.
  await search(page).fill('zzzz');
  await expect(tiles(page)).toHaveCount(0);
  await expect(count(page)).toHaveText('No products match');
  await expect(library(page).getByText('No frames match. Clear a filter or change the search.')).toBeVisible();
  await library(page).getByRole('button', { name: 'Clear search' }).last().click();
  await expect(search(page)).toHaveValue('');
  await expect(count(page)).toHaveText(/^\d+ products$/);

  // A search that finds nothing points to the other pieces, a click away.
  await search(page).fill('round mirror');
  await expect(library(page).getByText('No frames match. Clear a filter or change the search.')).toBeVisible();
  await expect(library(page).getByText('Looking for a mirror, canvas or a custom size? See Other pieces.')).toBeVisible();
  await library(page).getByRole('button', { name: 'Other pieces', exact: true }).last().click();
  await expect(library(page).getByRole('tab', { name: 'Other pieces' })).toHaveAttribute('aria-selected', 'true');
  // There: the gallery pieces group as before, the standard sizes headed "Frames, any size", the orientation toggle.
  await expect(library(page).getByRole('button', { name: 'Gallery pieces' })).toHaveAttribute('aria-expanded', 'true');
  await expect(library(page).getByRole('heading', { name: 'Frames, any size' })).toBeVisible();
  await expect(library(page).getByRole('list', { name: 'Frame sizes' })).toBeVisible();
  await expect(library(page).getByRole('list', { name: 'Mirrors' })).toBeVisible();
  await expect(library(page).getByRole('radio', { name: 'Landscape' })).toBeVisible();
  await expect(tiles(page).first()).toBeHidden();
  expect(errors).toEqual([]);
});

test('filters open in a popover beside the list, which changes behind it; Escape or a click outside closes it, focus back on the button', async ({ page }) => {
  const errors = await openRealFrames(page);
  const all = await count(page).textContent();
  await filtersButton(page).click();
  await expect(filtersTrigger(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(filters(page).getByRole('group', { name: 'Colour' })).toBeVisible();
  await expect(filters(page).getByRole('group', { name: 'Retailer' })).toBeVisible();
  await expect(filters(page).getByRole('toolbar', { name: 'Size' })).toBeVisible();
  await expect(filters(page).getByRole('combobox', { name: 'Art size' })).toBeVisible();
  await expect(filters(page).getByRole('combobox', { name: 'Shape' })).toBeVisible();
  await expect(filters(page).getByRole('spinbutton', { name: 'Min $' })).toBeVisible();
  await expect(filters(page).getByRole('spinbutton', { name: 'Max $' })).toBeVisible();
  await expect(filters(page).getByRole('checkbox', { name: 'On sale' })).toBeVisible();
  // Beside the library, over the wall: the list stays in sight.
  const panel = await library(page).boundingBox();
  const pop = await filters(page).boundingBox();
  expect(pop?.x ?? 0).toBeGreaterThanOrEqual((panel?.x ?? 0) + (panel?.width ?? 0) - 1);
  await expect(tiles(page).first()).toBeInViewport();

  await filters(page).getByRole('checkbox', { name: 'Black' }).check();
  await expect(filtersTrigger(page)).toHaveAttribute('aria-label', 'Filters, 1 on');
  await expect(count(page)).toHaveText(/^\d+ products, 1 filter$/);
  await expect(filters(page).locator('[data-part="filter-count"]')).toHaveText(/^\d+ products$/);
  const shown = tiles(page);
  await expect(shown.first()).toBeVisible();
  for (const tile of await shown.all()) {
    await expect(tile).toHaveAttribute('data-family', /(^|,)Black(,|$)/);
    const named = tile.locator('[data-part="finish"]');
    if ((await named.count()) > 0) await expect(named).toHaveText(/black|graphite/i);
  }
  // "Natural Fiber" stays on one line.
  expect((await filters(page).getByText('Natural Fiber').boundingBox())?.height ?? 99).toBeLessThanOrEqual(17);

  await filters(page).getByRole('button', { name: 'Large' }).click();
  await filters(page).getByRole('spinbutton', { name: 'Max $' }).fill('100');
  await expect(filtersTrigger(page)).toHaveAttribute('aria-label', 'Filters, 3 on');
  await expect(count(page)).toHaveText(/^\d+ products?, 3 filters$/);

  // A minimum above the maximum says so, and filters nothing by price; a $0 minimum is no filter.
  const priced = await count(page).textContent();
  await filters(page).getByRole('spinbutton', { name: 'Min $' }).fill('500');
  await expect(filters(page).getByText('Min is above max')).toBeVisible();
  await expect(filtersTrigger(page)).toHaveAttribute('aria-label', 'Filters, 2 on');
  await expect(count(page)).toHaveText(/^\d+ products?, 2 filters$/);
  expect(await count(page).textContent()).not.toBe(priced);
  await filters(page).getByRole('spinbutton', { name: 'Min $' }).fill('0');
  await expect(filters(page).getByText('Min is above max')).toHaveCount(0);
  await expect(count(page)).toHaveText(priced ?? '');

  // Escape closes it, and focus is back on the button.
  await page.keyboard.press('Escape');
  await expect(filters(page)).toHaveCount(0);
  await expect(filtersButton(page)).toBeFocused();

  // A click outside closes it too. The popover starts listening for one a timer tick after it
  // opens; a person is never that quick, a script under load can be, so wait out one tick.
  await filtersButton(page).click();
  await expect(filters(page)).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  // On the Layers heading, which takes no focus itself.
  const layersHeading = await page.locator('section[aria-label="Layers"] h2').boundingBox();
  await page.mouse.click((layersHeading?.x ?? 0) + 20, (layersHeading?.y ?? 0) + 10);
  await expect(filters(page)).toHaveCount(0);
  await expect(filtersButton(page)).toBeFocused();

  await filtersButton(page).click();
  await filters(page).getByRole('button', { name: 'Clear filters' }).click();
  await expect(count(page)).toHaveText(all ?? '');
  await expect(filtersTrigger(page)).not.toHaveAttribute('aria-label');
  await expect(filters(page).getByRole('checkbox', { name: 'Black' })).not.toBeChecked();
  await expect(filters(page).getByRole('spinbutton', { name: 'Max $' })).toHaveValue('');
  expect(errors).toEqual([]);
});

test('while the filters are open the list scrolls and its sizes add; a click on the wall only closes them', async ({ page }) => {
  const errors = await openRealFrames(page);
  await filtersButton(page).click();
  await filters(page).getByRole('checkbox', { name: 'Black' }).check();
  await expect(count(page)).toHaveText(/^\d+ products, 1 filter$/);

  // The wheel over the list scrolls it, the popover still open.
  const list = await library(page).locator('[data-part="product-list"]').boundingBox();
  await page.mouse.move((list?.x ?? 0) + 120, (list?.y ?? 0) + 60);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await expect(filters(page)).toBeVisible();

  // A size clicked behind it is added, and the filters stay open for the next.
  const size = tiles(page).filter({ has: page.locator('[data-product-size]') }).nth(1).locator('[data-product-size]').first();
  await size.click();
  await expect(items(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(filters(page)).toBeVisible();

  // A click on the wall closes them, and does nothing on the wall: Frame 1 stays selected.
  // Clear of the popover, which with its many colours reaches a good way over the wall's top left.
  const canvas = await page.getByTestId('canvas').boundingBox();
  const clearOfFilters = { x: (canvas?.x ?? 0) + (canvas?.width ?? 0) - 40, y: (canvas?.y ?? 0) + 40 };
  await page.mouse.click(clearOfFilters.x, clearOfFilters.y);
  await expect(filters(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  await expect(items(page)).toHaveCount(1);
  // The next click on the wall is the wall's again.
  await page.mouse.click(clearOfFilters.x, clearOfFilters.y);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a product on sale over a range of prices shows a Sale tag when the ranges would read as overlapping', async ({ page }) => {
  await openRealFrames(page);
  await search(page).fill('rödalm red');
  const tile = tiles(page).first();
  await expect(tile.locator('[data-part="sale"]')).toHaveText('Sale');
  await expect(tile.locator('[data-part="price"] s')).toHaveCount(0);
  await expect(tile.locator('[data-part="price"]')).toHaveText(/^(\$[\d.,]+(–\$[\d.,]+)?( was \$[\d.,]+(–\$[\d.,]+)?| Sale)?|No price)$/);
});

/** Pottery Barn's Wood Gallery Frames: one row of the file lists it in five finishes. */
const woodGallery = (page: Page): Locator => tiles(page).filter({ has: page.locator('[data-part="name"]', { hasText: /^Wood Gallery Frames$/ }) }).first();
const moulding = (page: Page, n: number): Locator => items(page).nth(n).locator('[data-part="moulding"]');

test('a product\'s finishes share a tile: the search picks dark walnut, its sizes add dark walnut, and choosing black adds black', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('walnut');
  const tile = woodGallery(page);
  const finishes = tile.getByRole('radiogroup', { name: 'Finish' });
  await expect(finishes.getByRole('radio')).toHaveCount(5);
  await expect(finishes.getByRole('radio', { name: 'dark walnut' })).toHaveAttribute('aria-checked', 'true');
  await expect(finishes.getByRole('radio', { name: 'dark walnut' })).toHaveAttribute('aria-posinset', '5');
  await expect(tile.locator('[data-part="finish"]')).toHaveText('Dark Walnut');
  // The picture is drawn in walnut.
  expect(await tile.locator('.size-8 > span').evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(92, 61, 42)');

  await tile.locator('[data-product-size]').first().click();
  await expect(items(page)).toHaveCount(1);
  await expect(moulding(page, 0)).toHaveAttribute('fill', '#5c3d2a');
  await expect(finishes.getByRole('radio', { name: 'dark walnut, on your wall' })).toBeVisible();

  // Black: its picture, its sizes, and what its chips add.
  await finishes.getByRole('radio', { name: 'black' }).click();
  await expect(finishes.getByRole('radio', { name: 'black' })).toHaveAttribute('aria-checked', 'true');
  await expect(tile.locator('[data-part="finish"]')).toHaveText('Black');
  for (const id of await tile.locator('[data-product-size]').evaluateAll((els) => els.map((e) => e.getAttribute('data-product-size'))))
    expect(id).toContain('|black|');
  await tile.locator('[data-product-size]').first().click();
  await expect(items(page)).toHaveCount(2);
  await expect(moulding(page, 1)).toHaveAttribute('fill', '#1f1f1f');

  // The choice is remembered: the same search shows black now.
  await search(page).fill('');
  await search(page).fill('walnut');
  await expect(woodGallery(page).getByRole('radio', { name: 'black' })).toHaveAttribute('aria-checked', 'true');

  // The wall's frames name their finish.
  const exported = await fileDownload(page, 'Export JSON');
  const json = JSON.parse(exported.bytes.toString('utf8')) as { itemOrder: string[]; items: Record<string, { productRef?: { finish: string; id: string } }> };
  expect(json.itemOrder.map((id) => json.items[id]?.productRef?.finish).filter(Boolean)).toEqual(['Dark Walnut', 'Black']);
  expect(json.itemOrder.map((id) => json.items[id]?.productRef?.id).filter(Boolean)).toEqual([
    'pottery barn|wood gallery frames|dark walnut|9x11',
    'pottery barn|wood gallery frames|black|6x8',
  ]);
  expect(errors).toEqual([]);
});

test('the finish swatches are the first row of the tile for the arrow keys; Enter on one chooses it and adds nothing', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('pottery barn wood gallery frames');
  await expect(woodGallery(page)).toBeVisible();
  await filtersButton(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('role', 'radio');
  await expect(page.locator(':focus')).toHaveAccessibleName('White');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAccessibleName('Gray');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAccessibleName('Natural');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAccessibleName('Black');
  await page.keyboard.press('Enter');
  await expect(woodGallery(page).getByRole('radio', { name: 'black' })).toHaveAttribute('aria-checked', 'true');
  await expect(items(page)).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('data-product-size', /\|black\|/);
  await page.keyboard.press('Enter');
  await expect(items(page)).toHaveCount(1);
  await expect(moulding(page, 0)).toHaveAttribute('fill', '#1f1f1f');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator(':focus')).toHaveAttribute('role', 'radio');
  expect(errors).toEqual([]);
});

test('a ticked finish family keeps the product, in that finish only; the count is of products', async ({ page }) => {
  // Tall enough that the list renders every product the filter keeps, so the tiles can be counted.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openRealFrames(page);
  await search(page).fill('pottery barn wood gallery frames');
  const before = Number((await count(page).textContent())?.match(/^\d+/)?.[0]);
  await filtersButton(page).click();
  await filters(page).getByRole('checkbox', { name: 'Dark Wood' }).check();
  await page.keyboard.press('Escape');
  const tile = woodGallery(page);
  await expect(tile).toHaveAttribute('data-finish', 'Dark Walnut');
  await expect(tile.getByRole('radiogroup', { name: 'Finish' })).toHaveCount(0);
  const after = Number((await count(page).textContent())?.match(/^\d+/)?.[0]);
  expect(after).toBeLessThanOrEqual(before);
  expect(after).toBe(await tiles(page).count());
});

test('clicking a size adds that product and marks it on the wall; dragging one drops it where it lands', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await chip(page, ABEL_8X10).click();
  await expect(items(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 1' })).toBeVisible();
  // The Abel 8 × 10 is 9" × 11" outside.
  await expect(width(page)).toHaveValue('9"');
  await expect(height(page)).toHaveValue('11"');
  await expect(chip(page, ABEL_8X10)).toHaveAccessibleName(/, on your wall$/);
  await expect(chip(page, ABEL_8X10).locator('[data-part="on-wall"]')).toBeVisible();
  await chip(page, ABEL_8X10).click();
  await expect(chip(page, ABEL_8X10)).toHaveAccessibleName(/, 2 on your wall$/);
  await expect(chip(page, ABEL_8X10).locator('[data-part="on-wall"]')).toHaveAttribute('data-count', '2');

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
  await expect(items(page)).toHaveCount(2);
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(3);
  await expect(inspector(page).getByRole('heading', { name: 'Frame 3' })).toBeVisible();
  const w = inchesOf(await width(page).inputValue());
  const h = inchesOf(await height(page).inputValue());
  const left = inchesOf(await fromLeft(page).inputValue());
  const bottom = inchesOf(await fromFloor(page).inputValue());
  expect(Math.abs(left + w / 2 - 110)).toBeLessThanOrEqual(0.25);
  expect(Math.abs(bottom + h / 2 - 30)).toBeLessThanOrEqual(0.25);

  // One undo step takes it away again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(items(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the list scrolls with the library, under a search bar that stays; only the tiles near the view are rendered', async ({ page }) => {
  const errors = await openRealFrames(page);
  // One scroller: the list has no box of its own.
  expect(await library(page).locator('[data-part="product-list"]').evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible');
  const total = Number((await tiles(page).first().getAttribute('aria-setsize')) ?? 0);
  expect(total).toBeGreaterThan(100);
  expect(await tiles(page).count()).toBeLessThan(40);

  // To the end of the list: the last product shows, the search bar and the tabs are still there.
  await scroller(page).evaluate((box) => {
    const list = box.querySelector('[data-part="product-list"]') as HTMLElement;
    const top = list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTop = top + list.offsetHeight - box.clientHeight + 4;
  });
  await expect(tileAt(page, total)).toBeInViewport();
  await expect(search(page)).toBeInViewport({ ratio: 1 });
  await expect(library(page).getByRole('tab', { name: 'Other pieces' })).toBeInViewport({ ratio: 1 });
  expect(await tiles(page).count()).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test('the library takes seven tenths of the column on either tab', async ({ page }) => {
  await openRealFrames(page);
  const pane = await page.getByRole('complementary', { name: 'Library and layers' }).boundingBox();
  const share = async (): Promise<number> => ((await library(page).boundingBox())?.height ?? 0) / (pane?.height ?? 1);
  expect(await share()).toBeCloseTo(0.7, 1);
  await library(page).getByRole('tab', { name: 'Other pieces' }).click();
  // The same split on both tabs: layers never move.
  expect(await share()).toBeCloseTo(0.7, 1);
});

test('Edit wall opens Other pieces, where the wall features are, and closing it goes back to Real frames', async ({ page }) => {
  const errors = await openRealFrames(page);
  const otherTab = library(page).getByRole('tab', { name: 'Other pieces' });
  await openEditWall(page);
  await expect(otherTab).toHaveAttribute('aria-selected', 'true');
  await expect(library(page).getByRole('button', { name: 'Wall features' })).toBeVisible();
  await closeEditWall(page);
  await expect(library(page).getByRole('tab', { name: 'Real frames' })).toHaveAttribute('aria-selected', 'true');
  await expect(tiles(page).first()).toBeVisible();
  // From Other pieces, it comes back to Other pieces.
  await otherTab.click();
  await openEditWall(page);
  await closeEditWall(page);
  await expect(otherTab).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('keyboard: the list is one Tab stop; arrows, Home, End, Page Up and Page Down move between sizes; Enter and Space add', async ({ page }) => {
  const errors = await openRealFrames(page);
  // From the tabs: the search, the Filters button, then the list's one stop, its first chip. (The orientation toggle is by the heading, before the tabs.)
  await library(page).getByRole('tab', { name: 'Real frames' }).focus();
  await page.keyboard.press('Tab');
  await expect(search(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(filtersButton(page)).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });
  // Tab leaves the list, and the Library, for the next control.
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement !== null && document.activeElement.closest('section[aria-label="Library"]') === null)).toBe(true);
  // Shift+Tab comes back to the same chip.
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });

  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 1 });
  await page.keyboard.press('ArrowLeft');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });
  await page.keyboard.press('ArrowLeft');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });
  await page.keyboard.press('ArrowDown');
  expect((await focused(page)).tile).toBe(2);
  await page.keyboard.press('ArrowUp');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });

  await page.keyboard.press('PageDown');
  const down = await focused(page);
  expect(down.tile).toBeGreaterThan(2);
  await expect(page.locator(':focus')).toBeInViewport();
  await page.keyboard.press('PageUp');
  expect((await focused(page)).tile).toBeLessThan(down.tile);

  const total = Number((await tiles(page).first().getAttribute('aria-setsize')) ?? 0);
  await page.keyboard.press('End');
  expect((await focused(page)).tile).toBe(total);
  await expect(page.locator(':focus')).toBeInViewport();
  await page.keyboard.press('Home');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });
  await expect(page.locator(':focus')).toBeInViewport();

  // The arrows move in the list only: the selected piece on the wall stays where it is.
  await page.keyboard.press('Enter');
  await expect(items(page)).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(items(page)).toHaveCount(2);
  const before = await fromLeft(page).inputValue();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  expect(await focused(page)).toMatchObject({ tile: 1, chip: 0 });
  // The second frame is selected; the arrows that moved focus did not move it.
  await expect(inspector(page).getByRole('heading', { name: 'Frame 2' })).toBeVisible();
  await expect(fromLeft(page)).toHaveValue(before);
  expect(errors).toEqual([]);
});

test('focus stays on its size when the library is scrolled away from it, and the arrows carry on from there', async ({ page }) => {
  const errors = await openRealFrames(page);
  await filtersButton(page).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  const start = await focused(page);
  expect(start).toMatchObject({ tile: 1, chip: 1 });

  // A wheel far down the library: the tile with focus is far out of view, but focus stays on it.
  const list = await library(page).locator('[data-part="product-list"]').boundingBox();
  await page.mouse.move((list?.x ?? 0) + 100, (list?.y ?? 0) + 40);
  await page.mouse.wheel(0, 4000);
  await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(2000);
  await expect(tileAt(page, 1)).not.toBeInViewport();
  expect(await focused(page)).toEqual(start);
  expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement?.isConnected)).toBe(true);

  // The next arrow goes on from that chip, and brings it back into view.
  await page.keyboard.press('ArrowDown');
  expect((await focused(page)).tile).toBe(2);
  await expect(page.locator(':focus')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('a chip reads the size the app’s way and turns with landscape; a frame listed both ways up is one chip', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await expect(chip(page, ABEL_8X10)).toHaveText('8 × 10');
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await expect(chip(page, ABEL_8X10)).toHaveText('10 × 8');
  await library(page).getByRole('radio', { name: 'Portrait' }).click();

  // Simply Framed's thin frame is listed as 16x20 and 20x16, 18x24 and 24x18, and so on: four frames, four chips.
  await search(page).fill('simply framed thin frame antique bronze');
  const thin = tiles(page).first();
  await expect(thin).toContainText('Thin Frame');
  await expect(thin.locator('[data-product-size]')).toHaveText(['16 × 20', '18 × 24', '20 × 30', '24 × 30']);
  expect(errors).toEqual([]);
});

test('a size on sale shows its regular price struck through; pointing at or focusing a size shows its outside size', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('west elm metal gallery frames black');
  const tile = tiles(page).first();
  await expect(tile.locator('[data-part="price"] s')).toBeVisible();
  await expect(tile.locator('[data-part="price"]')).toHaveText(/^(\$[\d.,]+(–\$[\d.,]+)?( was \$[\d.,]+(–\$[\d.,]+)?| Sale)?|No price)$/);

  // Pointing at a size: the tile shows its outside size and its own price.
  const first = tile.locator('[data-product-size]').first();
  await first.hover();
  // In the chips' style: glyph fractions, the unit once at the end.
  await expect(tile.locator('[data-part="outside"]')).toHaveText(/^Outside \d+[¼½¾⅛⅜⅝⅞]? × \d+[¼½¾⅛⅜⅝⅞]? in$/);
  await expect(tile.locator('[data-part="price"]')).toHaveText(/^\$[\d.]+( was \$[\d.]+)?$/);
  await page.mouse.move(800, 300);
  await expect(tile.locator('[data-part="outside"]')).toHaveCount(0);
  await expect(tile.locator('[data-part="retailer"]')).toHaveText('West Elm');

  // Focus on a size shows it too (the list's stop is the tile's first finish swatch; a size is the row under it).
  await filtersButton(page).focus();
  await page.keyboard.press('Tab');
  await expect(tile.locator('[data-part="outside"]')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(tile.locator('[data-part="outside"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the list waits to re-sort for a new finish on the wall until the pointer and focus have left it', async ({ page }) => {
  const errors = await openRealFrames(page);
  const name = (position: number): Promise<string | null> => tileAt(page, position).locator('[data-part="name"]').textContent();
  const firstBefore = await name(1);
  const third = await name(3);
  // Adding the third product puts it on the wall: sorted now, it would come first.
  await tileAt(page, 3).locator('[data-product-size]').first().click();
  await expect(items(page)).toHaveCount(1);
  expect(await name(1)).toBe(firstBefore);
  // The pointer leaves, but focus is still on the chip: still held.
  await page.mouse.move(800, 300);
  await page.waitForTimeout(200);
  expect(await name(1)).toBe(firstBefore);
  // Focus leaves too: the list sorts again, the product on the wall first.
  await search(page).focus();
  await expect.poll(() => name(1)).toBe(third);
  expect(errors).toEqual([]);
});

test('switching to Other pieces and back keeps the place in the list', async ({ page }) => {
  const errors = await openRealFrames(page);
  await scroller(page).evaluate((el) => (el.scrollTop = 2000));
  await library(page).getByRole('tab', { name: 'Other pieces' }).click();
  await expect(library(page).locator('[data-piece="frame:8x10"]')).toBeVisible();
  await library(page).getByRole('tab', { name: 'Real frames' }).click();
  await expect(tiles(page).first()).toBeAttached();
  await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBe(2000);
  expect(errors).toEqual([]);
});

test('away on Other pieces while the window changes size, the list comes back with the same tile at the top', async ({ page }) => {
  const errors = await openRealFrames(page);
  await scroller(page).evaluate((el) => (el.scrollTop = 1500));
  const topTile = (): Promise<number> =>
    page.evaluate(() => {
      const box = document.querySelector('[data-part="real-frames"]') as HTMLElement;
      const bar = (document.querySelector('[data-part="product-search"]') as HTMLElement).getBoundingClientRect().bottom;
      const tiles = [...document.querySelectorAll('[data-testid="product-tile"]')] as HTMLElement[];
      const first = tiles.filter((t) => t.getBoundingClientRect().bottom > Math.max(bar, box.getBoundingClientRect().top)).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
      return Number(first?.getAttribute('aria-posinset') ?? 0);
    });
  await expect.poll(topTile).toBeGreaterThan(5);
  const before = await topTile();
  await library(page).getByRole('tab', { name: 'Other pieces' }).click();
  await page.setViewportSize({ width: 1200, height: 640 });
  await library(page).getByRole('tab', { name: 'Real frames' }).click();
  await expect.poll(topTile).toBe(before);
  expect(errors).toEqual([]);
});

test('a frame list that fails to load once loads when Retry is pressed', async ({ page }) => {
  let failed = 0;
  // The chunk the picker imports for the catalogue, which nothing loads until it asks. The browser asks again
  // after a failed import (it does not replay the failure), so Retry needs nothing more than a second import.
  await page.route(/\/assets\/catalogData-[^/]+\.js$/, async (route) => {
    if (failed === 0) {
      failed += 1;
      await route.abort();
    } else await route.continue();
  });
  await openPlanner(page);
  await expect(library(page).getByText('The frame list did not load.')).toBeVisible();
  await library(page).getByRole('button', { name: 'Retry' }).click();
  await expect(tiles(page).first()).toBeVisible();
  expect(failed).toBe(1);
});

test('a product frame shows its product and a link; Other frames this size swaps it, and one undo puts it back', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await chip(page, ABEL_8X10).click();
  await expect(items(page)).toHaveCount(1);
  const product = inspector(page).getByRole('region', { name: 'Product' });
  await expect(product.locator('[data-part="product-name"]')).toHaveText('Abel Black Picture Frame');
  await expect(product.locator('[data-part="product-meta"]')).toHaveText('CB2 · Black');
  // A CB2 size is the art it holds, not the frame's outside.
  await expect(product.locator('[data-part="product-size"]')).toHaveText('Holds an 8 × 10 picture');
  await expect(product.getByTestId('product-edit-note')).toHaveText('Changing the size, moulding, colour or mat makes this your own frame.');
  // The product leads the inspector, above the frame's own fields, and the Standard size says what it is sold as.
  const above = await product.boundingBox();
  const label = await inspector(page).getByRole('textbox', { name: 'Label', exact: true }).boundingBox();
  expect(above?.y ?? 1e9).toBeLessThan(label?.y ?? 0);
  await expect(inspector(page).getByRole('combobox', { name: 'Standard size' }).locator('option:checked')).toHaveText('8 × 10, as sold');
  await expect(product.locator('[data-part="price"]')).toHaveText(/^\$[\d.,]+/);
  const link = product.getByRole('link', { name: /View at CB2/ });
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.cb2\.com\//);
  await expect(link).toHaveAttribute('target', '_blank');
  // The position and size are the frame's own, whatever it is swapped for.
  const place = async (): Promise<string[]> => [await fromLeft(page).inputValue(), await fromFloor(page).inputValue(), await width(page).inputValue(), await height(page).inputValue()];
  const before = await place();

  await product.getByRole('button', { name: /^Other frames this size/ }).click();
  const choices = product.getByRole('list', { name: 'Other frames this size' });
  const current = choices.getByRole('button', { name: /^Abel Black Picture Frame CB2 · Black/ });
  await expect(current).toHaveAttribute('aria-current', 'true');
  await expect(current).toHaveAttribute('aria-disabled', 'true');
  // Every frame of this outside size, once: 28 frames in 14 products, a row for each product.
  await expect(choices.locator('[data-option]')).toHaveCount(28);
  await expect(choices.locator(':scope > li')).toHaveCount(14);
  await expect(moulding(page, 0)).toHaveAttribute('fill', '#1f1f1f');

  await choices.getByRole('button', { name: /^Abel Brass Picture Frame CB2 · Brass/ }).click();
  await expect(product.locator('[data-part="product-meta"]')).toHaveText('CB2 · Brass');
  await expect(product.locator('[data-part="product-name"]')).toHaveText('Abel Brass Picture Frame');
  await expect(choices.getByRole('button', { name: /^Abel Brass Picture Frame CB2 · Brass/ })).toHaveAttribute('aria-current', 'true');
  // The canvas redraws in the new moulding, and nothing else about the frame changes.
  await expect(moulding(page, 0)).not.toHaveAttribute('fill', '#1f1f1f');
  expect(await place()).toEqual(before);
  await expect(items(page)).toHaveCount(1);

  // One undo step.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(product.locator('[data-part="product-name"]')).toHaveText('Abel Black Picture Frame');
  await expect(moulding(page, 0)).toHaveAttribute('fill', '#1f1f1f');
  expect(errors).toEqual([]);
});

test('a product no longer in the list shows its saved details, and still offers frames of its size', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await chip(page, ABEL_8X10).click();
  await expect(items(page)).toHaveCount(1);
  const exported = await fileDownload(page, 'Export JSON');
  const wall = JSON.parse(exported.bytes.toString('utf8')) as { items: Record<string, { productRef?: { id: string } }> };
  for (const item of Object.values(wall.items)) if (item.productRef !== undefined) item.productRef.id = 'gone|gone|gone|8x10';
  await importJsonFile(page, 'gone.json', JSON.stringify(wall));
  await items(page).first().click();
  const product = inspector(page).getByRole('region', { name: 'Product' });
  await expect(product.getByTestId('product-gone-note')).toHaveText('This product is no longer in the frame list.');
  await expect(product.locator('[data-part="product-name"]')).toHaveText('Abel Black Picture Frame');
  await expect(product.getByRole('link', { name: /View at CB2/ })).toBeVisible();
  await product.getByRole('button', { name: /^Other frames this size/ }).click();
  const choices = product.getByRole('list', { name: 'Other frames this size' });
  await expect(choices.locator('[data-option]')).toHaveCount(28);
  await expect(choices.locator('[aria-current]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a finish from a shared listing says so; a frame with no product, or several selected, shows no Product section', async ({ page }) => {
  const errors = await openRealFrames(page);
  // Pottery Barn's Classic Frames: every row lists silver first, then brass and bronze from the same listing.
  await search(page).fill('pottery barn classic frames');
  const tile = library(page).locator('[data-testid="product-tile"]').filter({ hasText: 'Classic Frames' }).first();
  // The tile's price, for a finish whose listing is shared with other finishes, says so (and the row's own finish does not).
  await expect(tile.locator('[data-part="price"]').first()).not.toHaveAttribute('title', /.+/);
  await tile.getByRole('radio', { name: 'brass' }).click();
  await expect(tile.locator('[data-part="price"]').first()).toHaveAttribute('title', 'From the shared listing');
  await expect(tile.locator('[data-part="price"]').first()).toContainText('from the shared listing');
  await tile.locator('[data-product-size]').first().click();
  const product = inspector(page).getByRole('region', { name: 'Product' });
  await expect(product.getByTestId('shared-listing-note')).toHaveText("Listed with other finishes. Choose Brass on the retailer's page; the price may differ.");
  await expect(product.getByRole('link', { name: /View at Pottery Barn/ })).toBeVisible();
  // Silver is the row's own finish: no note.
  await product.getByRole('button', { name: /^Other frames this size/ }).click();
  await expect(product.locator('[data-part="product-meta"]')).toHaveText('Pottery Barn · Brass');
  // A product with several finishes at this size is one row of swatches; choosing one swaps to that finish.
  const finishes = product.getByRole('radiogroup', { name: 'Classic Frames, finish' });
  await expect(finishes.getByRole('radio')).toHaveCount(3);
  await expect(finishes.getByRole('radio', { name: /· Brass ·/ })).toHaveAttribute('aria-checked', 'true');
  await finishes.getByRole('radio', { name: /· Silver ·/ }).click();
  await expect(product.locator('[data-part="product-meta"]')).toHaveText('Pottery Barn · Silver');
  await expect(product.getByTestId('shared-listing-note')).toHaveCount(0);

  // A second, generic frame: no product; both selected: none either.
  await showAnySizes(page);
  await library(page).locator('[data-piece^="frame:"]').first().click();
  await expect(items(page)).toHaveCount(2);
  await expect(product).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  await expect(product).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an edit that makes the frame its own says so where the product was, until another piece is selected; one undo restores it', async ({ page }) => {
  const errors = await openRealFrames(page);
  await search(page).fill('abel black');
  await chip(page, ABEL_8X10).click();
  await showAnySizes(page);
  await library(page).locator('[data-piece^="frame:"]').first().click();
  await expect(items(page)).toHaveCount(2);
  await items(page).first().click();
  const product = inspector(page).getByRole('region', { name: 'Product' });
  await expect(product).toBeVisible();

  // Typing another width makes it a frame of its own.
  const unlinked = inspector(page).getByTestId('unlinked-note');
  await width(page).fill('10');
  await width(page).press('Enter');
  await expect(product).toHaveCount(0);
  await expect(unlinked).toHaveText('No longer linked to Abel Black Picture Frame. Undo to restore.');
  await expect(inspector(page).getByRole('combobox', { name: 'Standard size' })).not.toHaveValue('as-sold');
  // Undo brings the product, and the line goes.
  await page.getByRole('banner').getByRole('button', { name: /^Undo/ }).click();
  await expect(product).toBeVisible();
  await expect(unlinked).toHaveCount(0);
  // Do it again, then select the other frame: the line is not carried over to it, nor back.
  await page.getByRole('banner').getByRole('button', { name: /^Redo/ }).click();
  await expect(unlinked).toBeVisible();
  await items(page).nth(1).click();
  await expect(unlinked).toHaveCount(0);
  await items(page).first().click();
  await expect(unlinked).toHaveCount(0);
  expect(errors).toEqual([]);
});
