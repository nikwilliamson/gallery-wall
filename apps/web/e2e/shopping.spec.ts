/**
 * "I already have this" and the shopping list (File → Shopping list…).
 *
 * Every helper is local to this file and uses only what a person can see and press: the
 * library, the Layers rows, the inspector's fields and the File menu. Nothing here reaches
 * into the stores or IndexedDB (beyond wiping it before each test).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openPlanner as openSharedPlanner, showAnySizes } from './helpers';
import { fileURLToPath } from 'node:url';

// Menus and dialogs fade in. With motion reduced they are at full strength at once, so nothing is measured mid-fade.
test.use({ contextOptions: { reducedMotion: 'reduce' }, permissions: ['clipboard-read', 'clipboard-write'] });

/** Each test starts with no saved walls. The debug route never opens IndexedDB, so nothing blocks the delete. */
test.beforeEach(async ({ page }) => {
  await page.goto('./#/debug');
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        ({ name }) =>
          new Promise<void>((resolve, reject) => {
            if (name === undefined) return resolve();
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
            request.onblocked = () => reject(new Error(`deleteDatabase("${name}") is blocked`));
          }),
      ),
    );
  });
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const saved = (page: Page): Locator => page.getByTestId('save-status');
const dialog = (page: Page): Locator => page.getByRole('dialog', { name: 'Shopping list' });
const lines = (page: Page): Locator => dialog(page).getByTestId('shopping-line');
const totals = (page: Page): Locator => dialog(page).getByTestId('shopping-totals');
const check = (page: Page, name: string): Locator => inspector(page).getByRole('checkbox', { name, exact: true });
const haveThis = (page: Page): Locator => check(page, 'I already have this');
const haveThese = (page: Page): Locator => check(page, 'I already have these');
const onTheWall = (page: Page): Locator => check(page, 'Already on the wall');

/**
 * A brand-new wall, ready to plan on, with page errors collected. A new wall opens in wall
 * onboarding; the shared helper leaves it on a blank wall.
 */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  // Starts from onboarding's own blank 12' x 8' wall, as the other specs do.
  await openSharedPlanner(page);
  await expect(inspector(page)).toBeVisible();
  return errors;
}

/** Clicks library pieces by id (`frame:11x14`, `mirror:round`, `tv:55`…), in order. The last one added ends up selected. */
async function addPieces(page: Page, ...ids: string[]): Promise<void> {
  for (const id of ids) {
    const before = await items(page).count();
    await showAnySizes(page);
    await library(page).locator(`[data-piece="${id}"]`).click();
    await expect(items(page)).toHaveCount(before + 1);
  }
}

/** The Layers row of the piece with this label. */
const layerRow = (page: Page, label: string): Locator =>
  layers(page)
    .locator('button[data-layer-for]')
    .filter({ has: page.getByText(label, { exact: true }) });

/** Selects pieces by label through their Layers rows: the first alone, the rest added with Shift. */
async function select(page: Page, ...labels: string[]): Promise<void> {
  for (const [i, label] of labels.entries()) {
    await layerRow(page, label).click(i === 0 ? {} : { modifiers: ['Shift'] });
    await expect(layerRow(page, label)).toHaveAttribute('aria-pressed', 'true');
  }
}

/** The labels of the selected pieces, read off Layers, in name order. */
async function selectedLabels(page: Page): Promise<string[]> {
  const labels = await layers(page).locator('button[data-layer-for][aria-pressed="true"] span.truncate').allTextContents();
  return labels.sort();
}

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

/** Moves the selected piece: its left edge from the left wall and its bottom edge from the floor, in inches. */
async function moveTo(page: Page, left: number, bottom: number): Promise<void> {
  await type(inspector(page).getByRole('textbox', { name: 'Left edge, from left wall', exact: true }), String(left));
  await type(inspector(page).getByRole('textbox', { name: 'Bottom edge, from floor', exact: true }), String(bottom));
}

const fileButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: 'File', exact: true });

async function openFileMenu(page: Page): Promise<Locator> {
  // A menu that was just used takes a moment to go, and a press on File meanwhile is taken as closing it.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await fileButton(page).click();
  const menu = page.getByRole('menu', { name: 'File' });
  await expect(menu).toBeVisible();
  return menu;
}

/** File → Shopping list…, and the dialog it opens. */
async function openList(page: Page): Promise<Locator> {
  const menu = await openFileMenu(page);
  await menu.getByRole('menuitem', { name: 'Shopping list…', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}

async function closeList(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
}

interface Row {
  qty: string;
  item: string;
  details: string;
  pieces: string;
}

/** The table as it reads on screen, top to bottom. */
async function rows(page: Page): Promise<Row[]> {
  return lines(page).evaluateAll((trs) =>
    trs.map((tr) => {
      const text = (selector: string): string => tr.querySelector(selector)?.textContent?.trim() ?? '';
      return { qty: text('td:nth-child(1)'), item: text('th > span:nth-child(1)'), details: text('th > span:nth-child(2)'), pieces: text('[data-part="pieces"]') };
    }),
  );
}

/** A minimal RFC 4180 reader. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      out.push(row);
      row = [];
      field = '';
      i++;
    } else field += ch;
  }
  if (field !== '' || row.length > 0) out.push([...row, field]);
  return out;
}

const FRAME_11x14 = 'black, 1" moulding, bright white mat with 8" × 10" opening';
const FRAME_8x10 = 'black, 1" moulding, bright white mat with 5" × 7" opening';

/** Three 11 × 14 frames, the second turned on its side, and one 8 × 10: Frame 1 to Frame 4. */
async function fourFrames(page: Page): Promise<void> {
  await addPieces(page, 'frame:11x14', 'frame:11x14');
  await inspector(page).getByRole('button', { name: 'Rotate 90°' }).click();
  await expect(inspector(page).getByRole('textbox', { name: 'Width', exact: true })).toHaveValue('14"');
  await addPieces(page, 'frame:11x14', 'frame:8x10');
}

test('a new frame is one to buy: "I already have this" starts unticked, and ticking it is one undo step', async ({ page }) => {
  const errors = await openPlanner(page);
  await addPieces(page, 'frame:11x14');
  await expect(haveThis(page)).not.toBeChecked();
  await expect(onTheWall(page)).not.toBeChecked();

  await haveThis(page).check();
  await expect(haveThis(page)).toBeChecked();
  // Owning a piece does not lock it or hang it.
  await expect(check(page, 'Locked')).not.toBeChecked();
  await expect(onTheWall(page)).not.toBeChecked();

  // One undo unticks it and leaves the frame; the next removes the frame.
  await undo(page).click();
  await expect(haveThis(page)).not.toBeChecked();
  await expect(items(page)).toHaveCount(1);
  await undo(page).click();
  await expect(items(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('ticking "Already on the wall" also ticks "I already have this"; unticking it leaves that alone', async ({ page }) => {
  const errors = await openPlanner(page);
  await addPieces(page, 'mirror:round');
  await onTheWall(page).check();
  await expect(onTheWall(page)).toBeChecked();
  await expect(haveThis(page)).toBeChecked();
  await expect(check(page, 'Locked')).toBeChecked();
  // The three boxes fit the inspector: none is cut off or pushed out of it.
  const panel = await inspector(page).boundingBox();
  for (const name of ['Locked', 'Already on the wall', 'I already have this']) {
    const box = await check(page, name).locator('xpath=..').boundingBox();
    expect(box, name).not.toBeNull();
    if (box === null || panel === null) continue;
    expect(box.x, name).toBeGreaterThanOrEqual(panel.x);
    expect(box.x + box.width, name).toBeLessThanOrEqual(panel.x + panel.width);
  }

  await onTheWall(page).uncheck();
  await expect(onTheWall(page)).not.toBeChecked();
  await expect(haveThis(page)).toBeChecked();

  // One step did both: a single undo of the first tick clears the two together.
  await undo(page).click();
  await expect(onTheWall(page)).toBeChecked();
  await undo(page).click();
  await expect(onTheWall(page)).not.toBeChecked();
  await expect(haveThis(page)).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('identical frames are one line with a count, whichever way up they hang, and an owned one comes off it', async ({ page }) => {
  const errors = await openPlanner(page);
  await fourFrames(page);

  await openList(page);
  await expect(totals(page)).toHaveText('4 to buy · 0 already have');
  expect(await rows(page)).toEqual([
    { qty: '3 ×', item: 'Frame, 11" × 14"', details: FRAME_11x14, pieces: 'Frame 1, Frame 2, Frame 3' },
    { qty: '1 ×', item: 'Frame, 8" × 10"', details: FRAME_8x10, pieces: 'Frame 4' },
  ]);
  await closeList(page);

  await select(page, 'Frame 1');
  await haveThis(page).check();
  await openList(page);
  await expect(totals(page)).toHaveText('3 to buy · 1 already have');
  expect(await rows(page)).toEqual([
    { qty: '2 ×', item: 'Frame, 11" × 14"', details: FRAME_11x14, pieces: 'Frame 2, Frame 3' },
    { qty: '1 ×', item: 'Frame, 8" × 10"', details: FRAME_8x10, pieces: 'Frame 4' },
  ]);
  expect(errors).toEqual([]);
});

test('"Mark as owned" takes a line off the list, and one undo brings it back', async ({ page }) => {
  const errors = await openPlanner(page);
  await fourFrames(page);
  await openList(page);
  await expect(lines(page)).toHaveCount(2);

  await lines(page).first().getByRole('button', { name: /^Mark as owned/ }).click();
  await expect(lines(page)).toHaveCount(1);
  await expect(totals(page)).toHaveText('1 to buy · 3 already have');
  await expect(dialog(page).getByRole('status')).toContainText('Marked 3 pieces as owned.');
  // Focus is still in the dialog, though the button that had it is gone.
  expect(await dialog(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);

  // The way back is right there…
  await dialog(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lines(page)).toHaveCount(2);
  await expect(totals(page)).toHaveText('4 to buy · 0 already have');
  await expect(dialog(page).getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);

  // …and it is one step of the planner's own undo.
  await lines(page).first().getByRole('button', { name: /^Mark as owned/ }).click();
  await expect(lines(page)).toHaveCount(1);
  await closeList(page);
  await select(page, 'Frame 2');
  await expect(haveThis(page)).toBeChecked();
  await undo(page).click();
  await expect(haveThis(page)).not.toBeChecked();
  await openList(page);
  await expect(totals(page)).toHaveText('4 to buy · 0 already have');
  expect((await rows(page)).map((row) => row.qty)).toEqual(['3 ×', '1 ×']);
  await closeList(page);

  // With every line marked, the list says there is nothing to buy.
  await openList(page);
  await lines(page).first().getByRole('button', { name: /^Mark as owned/ }).click();
  await lines(page).first().getByRole('button', { name: /^Mark as owned/ }).click();
  await expect(lines(page)).toHaveCount(0);
  await expect(dialog(page).getByTestId('shopping-empty')).toHaveText('Nothing to buy: every piece is marked as owned.');
  await expect(dialog(page).getByRole('button', { name: 'Download CSV' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('an empty wall has an empty list', async ({ page }) => {
  const errors = await openPlanner(page);
  await openList(page);
  await expect(totals(page)).toHaveText('0 to buy · 0 already have');
  await expect(dialog(page).getByTestId('shopping-empty')).toHaveText('No pieces on this wall yet.');
  await expect(dialog(page).getByRole('button', { name: 'Copy as text' })).toBeDisabled();
  await closeList(page);
  // Focus goes back to where the list was opened from.
  await expect(fileButton(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test('"Select on wall" closes the list and selects exactly the pieces on that line', async ({ page }) => {
  const errors = await openPlanner(page);
  await fourFrames(page);
  expect(await selectedLabels(page)).toEqual(['Frame 4']);

  await openList(page);
  await lines(page).first().getByRole('button', { name: /^Select on wall/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(inspector(page).getByRole('heading', { name: '3 pieces selected' })).toBeVisible();
  expect(await selectedLabels(page)).toEqual(['Frame 1', 'Frame 2', 'Frame 3']);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(3);

  await openList(page);
  await lines(page).nth(1).getByRole('button', { name: /^Select on wall/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await selectedLabels(page)).toEqual(['Frame 4']);
  await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toHaveValue('Frame 4');
  expect(errors).toEqual([]);
});

test('Download CSV saves the list as it reads on screen, and Copy as text puts it on the clipboard', async ({ page }) => {
  const errors = await openPlanner(page);
  await fourFrames(page);
  // A label a CSV has to quote.
  const awkward = 'Hall, "big" one';
  await type(inspector(page).getByRole('textbox', { name: 'Label' }), awkward);
  await addPieces(page, 'tv:55');
  const wallName = page.getByRole('textbox', { name: 'Wall name' });
  await type(wallName, 'Living room');

  await openList(page);
  const onScreen = await rows(page);
  expect(onScreen).toEqual([
    { qty: '3 ×', item: 'Frame, 11" × 14"', details: FRAME_11x14, pieces: 'Frame 1, Frame 2, Frame 3' },
    { qty: '1 ×', item: 'Frame, 8" × 10"', details: FRAME_8x10, pieces: awkward },
    { qty: '1 ×', item: 'TV, 55"', details: 'flat mount', pieces: 'TV 1' },
  ]);

  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('Living room shopping list.csv');
  const csv = (await readFile(await download.path())).toString('utf8');
  // A byte-order mark first, so a spreadsheet reads the × as it is.
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const [header, ...body] = parseCsv(csv.slice(1));
  expect(header).toEqual(['Quantity', 'Type', 'Size', 'Details', 'Retailer', 'Product', 'Finish', 'Size label', 'Unit price', 'Line total', 'Link', 'Pieces', 'Note']);
  expect(body.map(([qty, kind, size, details, , , , , , , , pieces]) => ({ qty: `${qty} ×`, item: `${kind}, ${size}`, details, pieces }))).toEqual(onScreen);
  // The dialog is still open after a download.
  await expect(dialog(page)).toBeVisible();

  await dialog(page).getByRole('button', { name: 'Copy as text' }).click();
  await expect(dialog(page).getByTestId('shopping-copied')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    [`3 × Frame, 11" × 14", ${FRAME_11x14}`, `1 × Frame, 8" × 10", ${FRAME_8x10}`, '1 × TV, 55", flat mount', '5 to buy · 0 already have', ''].join('\n'),
  );
  // "Copied" goes away again.
  await expect(dialog(page).getByTestId('shopping-copied')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('product frames list with price, link and a total, and merge when identical', async ({ page }) => {
  const errors = await openPlanner(page);
  const search = library(page).getByRole('searchbox', { name: 'Search frames' });
  const chip = (id: string): Locator => library(page).locator(`[data-product-size="${id}"]`);
  await search.fill('abel black');
  for (let n = 1; n <= 2; n++) {
    await chip('cb2|abel black picture frame|black|8x10').click();
    await expect(items(page)).toHaveCount(n);
  }
  // A finish of a shared listing, and a generic frame the same size as the first.
  await search.fill('pottery barn wood gallery frames');
  const tile = library(page).getByTestId('product-tile').filter({ hasText: 'Wood Gallery Frames' }).first();
  await tile.getByRole('radio', { name: 'dark walnut' }).click();
  await tile.locator('[data-product-size]').first().click();
  await expect(items(page)).toHaveCount(3);
  await addPieces(page, 'frame:8x10');

  await openList(page);
  const abel = lines(page).filter({ hasText: 'CB2 Abel Black Picture Frame' });
  await expect(lines(page)).toHaveCount(3);
  await expect(abel).toHaveCount(1);
  await expect(abel.locator('[data-part="price"]')).toHaveText('$63 × 2 = $126');
  await expect(abel.locator('th')).toContainText('Black, sold as 8 × 10');
  await expect(abel.getByRole('link', { name: 'View Abel Black Picture Frame at CB2' })).toHaveAttribute('href', /^https:\/\/www\.cb2\.com\//);
  const shared = lines(page).filter({ hasText: 'Wood Gallery Frames' });
  await expect(shared.locator('[data-part="note"]')).toHaveText("Listed with other finishes. Choose Dark Walnut on the retailer's page; the price may differ.");
  // The generic frame has no price and no link.
  const generic = lines(page).filter({ hasNotText: 'CB2' }).filter({ hasNotText: 'Wood Gallery' });
  await expect(generic.locator('[data-part="price"]')).toHaveText('–');
  await expect(generic.getByRole('link')).toHaveCount(0);
  // The total says it is approximate, and why.
  await expect(totals(page)).toHaveText('4 to buy · 0 already have');
  await expect(dialog(page).getByTestId('shopping-price-total')).toHaveText(/^About \$[\d.,]+ so far$/);
  await expect(dialog(page).getByTestId('shopping-price-note')).toHaveText('1 frame has no listed price; 1 is listed with other finishes and may cost more or less.');

  await audit(page, 'the shopping list with products');

  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Download CSV' }).click()]);
  const [header, ...body] = parseCsv((await readFile(await download.path())).toString('utf8').slice(1));
  const column = (name: string): number => header?.indexOf(name) ?? -1;
  const abelRow = body.find((row) => row[column('Product')] === 'Abel Black Picture Frame');
  expect(abelRow?.slice(0, 5)).toEqual(['2', 'Frame', '9" × 11"', 'Black, sold as 8 × 10', 'CB2']);
  expect(abelRow?.slice(column('Size label'), column('Link') + 1)).toEqual(['8 × 10', '63.00', '126.00', 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702']);
  expect(body.find((row) => row[column('Product')] === 'Wood Gallery Frames')?.[column('Note')]).toContain('Choose Dark Walnut');
  expect(body.at(-1)?.[3]).toMatch(/^About \$[\d.,]+ so far\. 1 frame has no listed price; /);
  expect(body.at(-1)?.[column('Line total')]).toMatch(/^\d+\.\d\d$/);

  await dialog(page).getByRole('button', { name: 'Copy as text' }).click();
  await expect(dialog(page).getByTestId('shopping-copied')).toHaveText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('2 × Frame, 9" × 11", CB2 Abel Black Picture Frame, Black, sold as 8 × 10, $63 each, $126\n  https://www.cb2.com/abel-black-picture-frame-8x10/s453702\n');
  expect(text).toMatch(/\nAbout \$[\d.,]+ so far\n1 frame has no listed price; 1 is listed with other finishes and may cost more or less\.\n4 to buy · 0 already have\n$/);
  expect(errors).toEqual([]);
});

test('a selection of owned and not-owned pieces shows a mixed box, and setting it applies to all of them', async ({ page }) => {
  const errors = await openPlanner(page);
  await addPieces(page, 'frame:11x14', 'mirror:round', 'canvas:12x16');
  await select(page, 'Mirror 1');
  await haveThis(page).check();

  // Three types at once: the box is there whatever the pieces are.
  await select(page, 'Frame 1', 'Mirror 1', 'Canvas 1');
  await expect(inspector(page).getByRole('heading', { name: '3 pieces selected' })).toBeVisible();
  await expect(haveThese(page)).toHaveJSProperty('indeterminate', true);
  await expect(haveThese(page)).toHaveAttribute('aria-checked', 'mixed');

  await haveThese(page).click();
  await expect(haveThese(page)).toBeChecked();
  await expect(haveThese(page)).toHaveJSProperty('indeterminate', false);
  for (const label of ['Frame 1', 'Mirror 1', 'Canvas 1']) {
    await select(page, label);
    await expect(haveThis(page)).toBeChecked();
  }

  // One step: a single undo puts back the mix.
  await undo(page).click();
  await select(page, 'Frame 1', 'Mirror 1', 'Canvas 1');
  await expect(haveThese(page)).toHaveJSProperty('indeterminate', true);
  await select(page, 'Frame 1');
  await expect(haveThis(page)).not.toBeChecked();

  // Unticking a fully-owned selection clears them all.
  await select(page, 'Frame 1', 'Mirror 1', 'Canvas 1');
  await haveThese(page).click();
  await expect(haveThese(page)).toBeChecked();
  await haveThese(page).click();
  await expect(haveThese(page)).not.toBeChecked();
  await openList(page);
  await expect(totals(page)).toHaveText('3 to buy · 0 already have');
  expect(errors).toEqual([]);
});

test('owned survives a reload, and a JSON export and import', async ({ page }) => {
  const errors = await openPlanner(page);
  await addPieces(page, 'frame:11x14', 'frame:11x14', 'frame:8x10');
  await select(page, 'Frame 2');
  await haveThis(page).check();
  await expect(saved(page)).toHaveText('Saved');

  await page.reload();
  await expect(items(page)).toHaveCount(3);
  await select(page, 'Frame 2');
  await expect(haveThis(page)).toBeChecked();
  await select(page, 'Frame 1');
  await expect(haveThis(page)).not.toBeChecked();
  await openList(page);
  await expect(totals(page)).toHaveText('2 to buy · 1 already have');
  await closeList(page);

  // Out as JSON…
  const menu = await openFileMenu(page);
  const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Export JSON', exact: true }).click()]);
  const json = (await readFile(await download.path())).toString('utf8');
  const exported = JSON.parse(json) as { schemaVersion: number; items: Record<string, { label: string; owned?: boolean }> };
  expect(exported.schemaVersion).toBe(8);
  expect(
    Object.values(exported.items)
      .map((item) => [item.label, item.owned === true])
      .sort(),
  ).toEqual([
    ['Frame 1', false],
    ['Frame 2', true],
    ['Frame 3', false],
  ]);

  // …and back in, as a wall of its own: change the open one first, so the two can be told apart.
  await select(page, 'Frame 2');
  await haveThis(page).uncheck();
  await expect(saved(page)).toHaveText('Saved');
  const again = await openFileMenu(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), again.getByRole('menuitem', { name: 'Import JSON…', exact: true }).click()]);
  await chooser.setFiles({ name: 'wall.salon.json', mimeType: 'application/json', buffer: Buffer.from(json, 'utf8') });
  await expect(page.getByTestId('file-problem')).toHaveCount(0);
  await expect(items(page)).toHaveCount(3);
  await expect(undo(page)).toBeDisabled();
  await select(page, 'Frame 2');
  await expect(haveThis(page)).toBeChecked();
  await openList(page);
  await expect(totals(page)).toHaveText('2 to buy · 1 already have');
  expect(errors).toEqual([]);
});

test('on a metric wall the list is in millimetres', async ({ page }) => {
  const errors = await openPlanner(page);
  await addPieces(page, 'frame:11x14', 'mirror:round', 'tv:55');
  await page.getByRole('radio', { name: 'Metric', exact: true }).click();

  await openList(page);
  expect(await rows(page)).toEqual([
    { qty: '1 ×', item: 'Frame, 279 mm × 356 mm', details: 'black, 25 mm moulding, bright white mat with 203 mm × 254 mm opening', pieces: 'Frame 1' },
    { qty: '1 ×', item: 'Mirror, 610 mm dia.', details: 'round, 25 mm black frame', pieces: 'Mirror 1' },
    // A TV is sold by its diagonal in inches, everywhere.
    { qty: '1 ×', item: 'TV, 55"', details: 'flat mount', pieces: 'TV 1' },
  ]);
  await dialog(page).getByRole('button', { name: 'Copy as text' }).click();
  await expect(dialog(page).getByTestId('shopping-copied')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('1 × Frame, 279 mm × 356 mm, black, 25 mm moulding');
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('11"');
  expect(errors).toEqual([]);
});

interface Finding {
  rule: string;
  impact: string;
  help: string;
  nodes: string[];
}

/** Runs every axe rule on the page as it is and fails on anything serious or critical; the rest is printed. */
async function audit(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const findings: Finding[] = results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact ?? 'unknown',
    help: v.help,
    nodes: v.nodes.map((n) => `${n.target.join(' ')} — ${n.failureSummary?.replace(/\s+/g, ' ') ?? ''}`),
  }));
  const blocking = findings.filter((f) => f.impact === 'serious' || f.impact === 'critical');
  const lesser = findings.filter((f) => !blocking.includes(f));
  if (lesser.length > 0) console.log(`axe, ${state}: below serious\n${JSON.stringify(lesser, null, 2)}`);
  console.log(`axe, ${state}: ${results.passes.length} rules passed, ${blocking.length} serious or critical, ${lesser.length} lesser`);
  expect(blocking, `axe on ${state}`).toEqual([]);
}

/**
 * A wall someone might really plan: a TV with frames either side, a mirror and a canvas
 * above, a shelf with a vase. The TV is already on the wall, and the mirror and one frame
 * are owned. Eleven pieces: eight to buy, three already have.
 */
async function mixedWall(page: Page): Promise<void> {
  const place = async (id: string, left: number, bottom: number): Promise<void> => {
    await addPieces(page, id);
    await moveTo(page, left, bottom);
  };
  await place('tv:55', 47, 32);
  await onTheWall(page).check();
  await place('frame:16x20', 27, 38);
  await place('frame:11x14', 12, 50);
  await place('frame:11x14', 12, 32);
  await haveThis(page).check();
  await place('frame:11x14', 114, 44);
  await place('frame:8x10', 100, 51);
  await place('frame:8x10', 100, 37);
  await place('mirror:round', 59, 66);
  await haveThis(page).check();
  await place('canvas:12x16', 29, 62);
  await place('shelf:36', 90, 68);
  await place('object:circle', 96, 68.75);
}

test('the open list has no serious or critical accessibility problem, and fits a 1280 × 720 window', async ({ page }) => {
  const errors = await openPlanner(page);
  await mixedWall(page);
  await openList(page);
  await expect(totals(page)).toHaveText('8 to buy · 3 already have');
  expect((await rows(page)).map((row) => `${row.qty} ${row.item}`)).toEqual([
    '1 × Frame, 16" × 20"',
    '2 × Frame, 11" × 14"',
    '2 × Frame, 8" × 10"',
    '1 × Canvas, 12" × 16"',
    '1 × Shelf, 36" × 3/4"',
    '1 × Object, 12" dia.',
  ]);
  await audit(page, 'the shopping list');

  // The whole dialog is inside the window, and every line's buttons can be reached.
  const view = page.viewportSize();
  const box = await dialog(page).boundingBox();
  expect(view).toEqual({ width: 1280, height: 720 });
  expect(box).not.toBeNull();
  if (box !== null && view !== null) {
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  }
  await lines(page).last().getByRole('button', { name: /^Mark as owned/ }).scrollIntoViewIfNeeded();
  await expect(lines(page).last().getByRole('button', { name: /^Mark as owned/ })).toBeInViewport();

  if (process.env.SALON_SCREENSHOTS) {
    await lines(page).first().scrollIntoViewIfNeeded();
    // The pointer is parked off the buttons, so none of them is drawn hovered.
    await page.mouse.move(4, 4);
    await page.screenshot({ path: fileURLToPath(new URL('../../../docs/screenshots/shopping-list.png', import.meta.url)), animations: 'disabled' });
  }
  expect(errors).toEqual([]);
});

test('a long list scrolls inside the dialog, with the heading and the buttons staying put', async ({ page }) => {
  const errors = await openPlanner(page);
  // Fifteen different things to buy: more than the dialog is tall.
  await addPieces(
    page,
    'frame:6x8',
    'frame:8x10',
    'frame:11x14',
    'frame:12x12',
    'frame:12x16',
    'frame:16x20',
    'frame:18x24',
    'frame:20x20',
    'frame:20x28',
    'frame:24x36',
    'frame:a0',
    'frame:a4',
    'frame:a3',
    'frame:a2',
    'frame:a1',
  );
  await openList(page);
  await expect(lines(page)).toHaveCount(15);
  const view = page.viewportSize();
  const box = await dialog(page).boundingBox();
  expect(box !== null && view !== null && box.y >= 0 && box.y + box.height <= view.height).toBe(true);
  await expect(dialog(page).getByRole('button', { name: 'Download CSV' })).toBeInViewport();
  await expect(lines(page).last()).not.toBeInViewport();
  await lines(page).last().getByRole('button', { name: /^Select on wall/ }).scrollIntoViewIfNeeded();
  await expect(lines(page).last()).toBeInViewport();
  // Still there after scrolling to the end.
  await expect(dialog(page).getByRole('heading', { name: 'Shopping list' })).toBeInViewport();
  await expect(dialog(page).getByRole('button', { name: 'Download CSV' })).toBeInViewport();
  await audit(page, 'a long shopping list, scrolled');
  expect(errors).toEqual([]);
});
