import { expect, test, type Locator, type Page } from '@playwright/test';
import { pngDimensions } from '../src/app/exportImage';
import { canvasSettled, clearSavedWalls, fileButton, fileCommand, fileDownload, importJsonFile, closeEditWall, openFileMenu, openRecent, pieceRects, onboardingPanel, gotoBlankWall, startFromBlankWall, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallName = (page: Page): Locator => page.getByRole('textbox', { name: 'Wall name' });
const saved = (page: Page): Locator => page.getByTestId('save-status');
const problem = (page: Page): Locator => page.getByTestId('file-problem');

/** A one-pixel PNG, standing in for an artwork photo. */
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A brand-new blank wall, out of onboarding, with page errors collected. */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await gotoBlankWall(page);
  await expect(onboardingPanel(page)).toBeVisible();
  await closeEditWall(page);
  return errors;
}

async function addFrames(page: Page, ...sizes: string[]): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  for (const size of sizes) await library(page).locator(`[data-piece="frame:${size}"]`).click();
  await expect(items(page)).toHaveCount(before + sizes.length);
}

async function rename(page: Page, name: string): Promise<void> {
  await wallName(page).fill(name);
  await wallName(page).press('Enter');
  await expect(wallName(page)).toHaveValue(name);
}

/** The names in File → Open recent, top to bottom, and which of them is the open wall. The menu is closed again. */
async function recentWalls(page: Page): Promise<{ names: string[]; open: string[] }> {
  const list = await openRecent(page);
  const rows = list.getByRole('menuitemradio');
  const names = await rows.locator('span.truncate').allTextContents();
  const open = await list.getByRole('menuitemradio', { checked: true }).locator('span.truncate').allTextContents();
  // Escape closes the list; a second one closes the File menu if the first left it open.
  await page.keyboard.press('Escape');
  if ((await page.locator('[role="menu"][data-state="open"]').count()) > 0) await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return { names, open };
}

/** Every wall in IndexedDB, as stored. */
async function storedWalls(page: Page): Promise<Array<{ id: string; name: string; itemOrder: string[] }>> {
  return page.evaluate(
    () =>
      new Promise<Array<{ id: string; name: string; itemOrder: string[] }>>((resolve, reject) => {
        const open = indexedDB.open('salon');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const all = open.result.transaction('docs', 'readonly').objectStore('docs').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result as Array<{ id: string; name: string; itemOrder: string[] }>);
          };
          all.onerror = () => reject(all.error ?? new Error('read failed'));
        };
      }),
  );
}

test('the tab is named after the wall, and there is an icon without a request for one', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  const errors = await openPlanner(page);
  await expect(page).toHaveTitle('Untitled wall — Salon');
  await rename(page, 'Hallway');
  await expect(page).toHaveTitle('Hallway — Salon');
  expect(await page.locator('link[rel="icon"]').getAttribute('href')).toMatch(/^data:image\/svg\+xml,/);
  expect(requests.filter((url) => url.includes('favicon'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('New wall starts a fresh wall in onboarding, and Open recent goes back: each wall keeps its own pieces', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'First wall');
  await addFrames(page, '8x10', '11x14');
  const firstRects = await pieceRects(page);

  await fileCommand(page, 'New wall');
  // A new wall opens in onboarding under a name of its own. It is the example room: none of the
  // other wall's frames, only the room's own TV.
  await expect(onboardingPanel(page)).toBeVisible();
  await expect(wallName(page)).toHaveValue('Untitled wall');
  await expect(page.getByTestId('wall-size')).toHaveText('280" × 99"');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toHaveAttribute('data-type', 'tv');
  await expect(page).toHaveTitle('Untitled wall — Salon');
  // The history was the other wall's.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  // The rest of this test counts frames: make the second wall a blank one too.
  await startFromBlankWall(page);
  await expect(items(page)).toHaveCount(0);
  await closeEditWall(page);
  await rename(page, 'Second wall');
  await addFrames(page, '5x7', '5x7', '16x20');
  await expect(saved(page)).toHaveText('Saved');

  // Most recently changed first; the open wall is the marked one.
  expect(await recentWalls(page)).toEqual({ names: ['Second wall', 'First wall'], open: ['Second wall'] });

  const list = await openRecent(page);
  await list.getByRole('menuitemradio', { name: /^First wall/ }).click();
  await expect(wallName(page)).toHaveValue('First wall');
  await expect(items(page)).toHaveCount(2);
  await canvasSettled(page);
  expect(await pieceRects(page)).toEqual(firstRects);
  // An opened wall is a set-up wall: no onboarding.
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('Saved');
  expect((await recentWalls(page)).open).toEqual(['First wall']);

  const again = await openRecent(page);
  await again.getByRole('menuitemradio', { name: /^Second wall/ }).click();
  await expect(wallName(page)).toHaveValue('Second wall');
  await expect(items(page)).toHaveCount(3);

  // Both are there after a reload, and the one last changed opens.
  await page.reload();
  await expect(items(page)).toHaveCount(3);
  await expect(wallName(page)).toHaveValue('Second wall');
  expect((await storedWalls(page)).map((w) => [w.name, w.itemOrder.length]).sort()).toEqual([
    ['First wall', 2],
    ['Second wall', 3],
  ]);
  expect(errors).toEqual([]);
});

test('an edit made just before switching walls is saved, not lost to the autosave delay', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'First wall');
  await addFrames(page, '8x10');
  // Straight to the menu: the half-second debounce has not fired yet.
  await fileCommand(page, 'New wall');
  await expect(onboardingPanel(page)).toBeVisible();
  const walls = await storedWalls(page);
  expect(walls.map((w) => [w.name, w.itemOrder.length]).sort()).toEqual([
    ['First wall', 1],
    // The new wall is the example room, whose TV is its one piece.
    ['Untitled wall', 1],
  ]);
  expect(errors).toEqual([]);
});

test('Rename puts the cursor in the name field with the name selected', async ({ page }) => {
  const errors = await openPlanner(page);
  await fileCommand(page, 'Rename');
  await expect(wallName(page)).toBeFocused();
  await page.keyboard.type('Stairwell');
  await page.keyboard.press('Enter');
  await expect(wallName(page)).toHaveValue('Stairwell');
  await expect(page).toHaveTitle('Stairwell — Salon');
  expect(errors).toEqual([]);
});

test('Duplicate wall opens a copy with the same pieces, and the original is untouched by edits to the copy', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Original');
  await addFrames(page, '8x10', '11x14');
  const rects = await pieceRects(page);

  await fileCommand(page, 'Duplicate wall');
  await expect(wallName(page)).toHaveValue('Original copy');
  await expect(items(page)).toHaveCount(2);
  await canvasSettled(page);
  expect((await pieceRects(page)).map(({ x, y, w, h }) => [x, y, w, h])).toEqual(rects.map(({ x, y, w, h }) => [x, y, w, h]));
  await expect(onboardingPanel(page)).toHaveCount(0);

  await addFrames(page, '5x7');
  await expect(saved(page)).toHaveText('Saved');
  const walls = await storedWalls(page);
  expect(Object.fromEntries(walls.map((w) => [w.name, w.itemOrder.length]))).toEqual({ Original: 2, 'Original copy': 3 });
  expect(new Set(walls.map((w) => w.id)).size).toBe(2);
  expect((await recentWalls(page)).names).toEqual(['Original copy', 'Original']);
  expect(errors).toEqual([]);
});

test('Delete wall asks first; deleting the open wall opens the next, and deleting the last starts a new one', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Keep me');
  await addFrames(page, '8x10');
  await fileCommand(page, 'New wall');
  await closeEditWall(page);
  await rename(page, 'Throw me away');
  await addFrames(page, '5x7', '5x7');
  await expect(saved(page)).toHaveText('Saved');

  // Cancel changes nothing, and focus goes back to the File button.
  await fileCommand(page, 'Delete wall…');
  const confirm = page.getByRole('alertdialog', { name: 'Delete “Throw me away”?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('It cannot be undone.');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(fileButton(page)).toBeFocused();
  await expect(wallName(page)).toHaveValue('Throw me away');
  expect(await storedWalls(page)).toHaveLength(2);

  // Escape is Cancel too, and does not reach the planner behind the dialog.
  await fileCommand(page, 'Delete wall…');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  expect(await storedWalls(page)).toHaveLength(2);

  await fileCommand(page, 'Delete wall…');
  await confirm.getByRole('button', { name: 'Delete wall' }).click();
  await expect(confirm).toHaveCount(0);
  // The other wall is open, with its piece.
  await expect(wallName(page)).toHaveValue('Keep me');
  await expect(items(page)).toHaveCount(1);
  await expect.poll(async () => (await storedWalls(page)).map((w) => w.name)).toEqual(['Keep me']);
  expect((await recentWalls(page)).names).toEqual(['Keep me']);

  // The last wall: a new one takes its place, in onboarding like any new wall, as the example room with its TV.
  await fileCommand(page, 'Delete wall…');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete wall' }).click();
  await expect(wallName(page)).toHaveValue('Untitled wall');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toHaveAttribute('data-type', 'tv');
  await expect(onboardingPanel(page)).toBeVisible();
  await expect.poll(async () => (await storedWalls(page)).map((w) => w.name)).toEqual(['Untitled wall']);
  expect(errors).toEqual([]);
});

test('Export JSON downloads the wall, and importing it makes a NEW wall with the same contents', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Hall: north/south');
  await addFrames(page, '8x10', '11x14', '5x7');
  await expect(saved(page)).toHaveText('Saved');
  const rects = await pieceRects(page);

  const exported = await fileDownload(page, 'Export JSON');
  // Named after the wall, without the characters a file name cannot have.
  expect(exported.name).toBe('Hall north south.salon.json');
  const original = JSON.parse(exported.bytes.toString('utf8')) as Record<string, unknown>;
  expect(original.name).toBe('Hall: north/south');
  expect(Object.keys(original.items as object)).toHaveLength(3);

  await importJsonFile(page, exported.name, exported.bytes);
  // The import is open, under a name of its own, and the wall it came from is still saved.
  await expect(wallName(page)).toHaveValue('Hall: north/south 2');
  await expect(items(page)).toHaveCount(3);
  await canvasSettled(page);
  expect(await pieceRects(page)).toEqual(rects);
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('Saved');
  const walls = await storedWalls(page);
  expect(walls.map((w) => w.name).sort()).toEqual(['Hall: north/south', 'Hall: north/south 2']);
  expect(new Set(walls.map((w) => w.id)).size).toBe(2);
  expect(walls.map((w) => w.id)).toContain(original.id);

  // Exported again, the copy is the same document but for its id, name and last-changed time.
  const copy = JSON.parse((await fileDownload(page, 'Export JSON')).bytes.toString('utf8')) as Record<string, unknown>;
  expect(copy.id).not.toBe(original.id);
  expect({ ...copy, id: original.id, name: original.name, updatedAt: original.updatedAt }).toEqual(original);

  // Importing the same file once more is another wall again, never an overwrite.
  await importJsonFile(page, exported.name, exported.bytes);
  await expect(wallName(page)).toHaveValue('Hall: north/south 3');
  await expect.poll(async () => (await storedWalls(page)).length).toBe(3);
  expect(errors).toEqual([]);
});

test('a file that is not a wall is refused with readable errors, and nothing changes', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Mine');
  await addFrames(page, '8x10');
  await expect(saved(page)).toHaveText('Saved');
  const before = await storedWalls(page);
  const rects = await pieceRects(page);

  // Not JSON at all.
  await importJsonFile(page, 'notes.json', 'these are my notes, not a wall');
  await expect(problem(page)).toBeVisible();
  await expect(problem(page).getByRole('heading', { name: 'That file could not be imported' })).toBeVisible();
  await expect(problem(page)).toContainText('“notes.json” is not a wall Salon can open. Nothing was changed.');
  await expect(problem(page).getByRole('list', { name: 'What is wrong' }).getByRole('listitem')).toHaveText([/^Not valid JSON/]);
  await problem(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(problem(page)).toHaveCount(0);
  await expect(fileButton(page)).toBeFocused();

  // A wall with a coordinate that is not a whole number and an item of a kind that does not exist.
  const exported = JSON.parse((await fileDownload(page, 'Export JSON')).bytes.toString('utf8')) as { wall: { width: number }; items: Record<string, { type: string }> };
  exported.wall.width = 2304.5;
  for (const item of Object.values(exported.items)) item.type = 'tapestry';
  await importJsonFile(page, 'broken.salon.json', JSON.stringify(exported));
  await expect(problem(page)).toBeVisible();
  const reasons = problem(page).getByRole('list', { name: 'What is wrong' }).getByRole('listitem');
  await expect(reasons.filter({ hasText: /^wall\.width: / })).toHaveCount(1);
  await expect(reasons.filter({ hasText: /^items\.[^:]+: / })).not.toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(problem(page)).toHaveCount(0);

  // The wall that was open is still open, unchanged, and nothing new was saved.
  await expect(wallName(page)).toHaveValue('Mine');
  await expect(items(page)).toHaveCount(1);
  expect(await pieceRects(page)).toEqual(rects);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(await storedWalls(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('a Frame Scanner file adds its frames to the open wall at their scanned sizes, as one undo step', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Hall');
  await addFrames(page, '8x10');
  const scan = JSON.stringify({
    format: 'salon-scan',
    version: 1,
    frames: [
      { label: 'Black', kind: 'frame', outer: { w: 18.26, h: 14.37 }, opening: { w: 9.52, h: 7.49 }, depth: 0.8, photo: PIXEL, finish: 'silver' },
      { label: 'Silver', kind: 'frame', outer: { w: 16.13, h: 20.09 }, opening: { w: 14.56, h: 18.56 } },
    ],
  });
  await importJsonFile(page, 'Scanned frames.json', scan);
  // The same wall, with two more pieces on it.
  await expect(items(page)).toHaveCount(3);
  await expect(wallName(page)).toHaveValue('Hall');
  await expect(page.getByTestId('canvas-notice')).toContainText('2 scanned frames were added');
  await canvasSettled(page);
  const sizes = (await pieceRects(page)).map((r) => `${r.w} x ${r.h}`);
  expect(sizes).toContain('18.25 x 14.375');
  expect(sizes).toContain('16.125 x 20.0625');
  expect((await storedWalls(page)).length).toBeLessThanOrEqual(1);
  // The photo is drawn in its frame's opening, is saved with the wall, and is in the exported image and JSON.
  await expect(page.locator('svg [data-part="photo"]')).toHaveCount(1);
  await expect(page.locator('svg [data-part="photo"]')).toHaveAttribute('href', PIXEL);
  const png = await fileDownload(page, 'Export image (PNG)');
  expect(pngDimensions(png.bytes)).not.toBeNull();
  const out = JSON.parse((await fileDownload(page, 'Export JSON')).bytes.toString('utf8')) as { items: Record<string, { label: string; photo?: string; frameColor: string }> };
  const blackFrame = Object.values(out.items).find((i) => i.label === 'Black');
  expect(blackFrame?.photo).toBe(PIXEL);
  expect(blackFrame?.frameColor).toBe('#b7babf');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(items(page)).toHaveCount(1);

  // A scan file with a bad size is refused, and says which frame.
  await importJsonFile(page, 'bad.json', JSON.stringify({ format: 'salon-scan', version: 1, frames: [{ outer: { w: 0, h: 8 } }] }));
  await expect(problem(page)).toContainText('Those scanned frames could not be added');
  await expect(problem(page)).toContainText('frames.0.outer.w');
  await expect(items(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Export image downloads a PNG of the wall at 3000 px on its long side', async ({ page }) => {
  const errors = await openPlanner(page);
  await rename(page, 'Living room');
  await addFrames(page, '16x20', '8x10');
  // Selected, colliding and with the scale cue on: none of that belongs in the picture.
  await page.getByRole('radio', { name: 'Person' }).click();
  await expect(page.locator('svg [data-layer="scale-cue"]')).toHaveCount(1);

  const image = await fileDownload(page, 'Export image (PNG)');
  expect(image.name).toBe('Living room.png');
  // The PNG signature, then a header that says 3000 px wide for a 144" × 96" wall with a 2% margin.
  expect([...image.bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(pngDimensions(new Uint8Array(image.bytes))).toEqual({ width: 3000, height: 2040 });
  // A real picture, not an empty canvas: a blank 3000 × 2040 PNG compresses to a few kilobytes.
  expect(image.bytes.length).toBeGreaterThan(20_000);

  // Decoded in the page: white in the margin, the wall colour on the wall, and a dark frame where a frame hangs.
  const rects = await pieceRects(page);
  const frame = rects.find((r) => r.w === 16);
  if (frame === undefined) throw new Error('the 16 × 20 frame is missing');
  const pixels = await page.evaluate(
    async ({ base64, points }) => {
      const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    },
    {
      base64: image.bytes.toString('base64'),
      // 2880 px across 144": 20 px to the inch, inside a 60 px margin; y runs down from the top of the wall.
      points: [
        [10, 10],
        [60 + 20 * 2, 60 + 20 * 2],
        [Math.round(60 + 20 * (frame.x + 0.5)), Math.round(60 + 20 * (96 - frame.y - frame.h + 0.5))],
      ] as Array<[number, number]>,
    },
  );
  expect(pixels[0]).toEqual([255, 255, 255, 255]);
  // #f4f1ea, the default wall colour.
  expect(pixels[1]).toEqual([0xf4, 0xf1, 0xea, 255]);
  // The black moulding.
  expect(Math.max(...(pixels[2] ?? [255]).slice(0, 3))).toBeLessThan(0x40);
  expect(errors).toEqual([]);
});

test('the File menu works from the keyboard and gives focus back when it closes', async ({ page }) => {
  const errors = await openPlanner(page);
  await addFrames(page, '8x10');
  const frame = (await pieceRects(page))[0];
  await fileButton(page).focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'File' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveText([
    'New wall',
    'Open recent',
    'Rename',
    'Duplicate wall',
    'Delete wall…',
    'Import JSON…',
    'Export JSON',
    'Export image (PNG)',
    'Shopping list…',
    /^Keyboard shortcuts/,
  ]);
  // Arrow keys walk the menu; they do not nudge the selected piece behind it.
  await expect(menu.getByRole('menuitem', { name: 'New wall' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Open recent' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(fileButton(page)).toBeFocused();
  expect((await pieceRects(page))[0]).toEqual(frame);
  // The same through the helper, to be sure the menu reopens.
  await expect(await openFileMenu(page)).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
