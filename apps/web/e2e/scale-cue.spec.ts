import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, fileCommand, fileDownload, closeEditWall, openFileMenu, openRecent, pieceRects, pressAndDrag, screenshot, onboardingPanel, gotoBlankWall, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
  // The cue's place is a preference kept in localStorage, per wall.
  await page.evaluate(() => localStorage.clear());
});

const SX = 16;
const WALL_W = 144 * SX;
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const cueLayer = (page: Page): Locator => page.locator('svg [data-layer="scale-cue"]');
const cue = (page: Page): Locator => cueLayer(page).locator('[data-kind="scale-cue"]');
const toggle = (page: Page, name: 'Person' | 'Sofa'): Locator => page.getByRole('radiogroup', { name: 'Scale cue' }).getByRole('radio', { name });
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');

async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(onboardingPanel(page)).toBeVisible();
  await closeEditWall(page);
  return errors;
}

/** The cue's left edge in wall units, as drawn. */
const cueX = async (page: Page): Promise<number> => Number(await cue(page).getAttribute('data-x'));

/** The cue's drawn extent on screen. */
async function cueBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await cue(page).boundingBox();
  if (box === null) throw new Error('the scale cue is not drawn');
  return box;
}

test('the scale cue is off by default, and Person shows a 6 foot figure standing on the floor behind the pieces', async ({ page }) => {
  const errors = await openPlanner(page);
  await expect(cueLayer(page)).toHaveCount(0);
  await expect(toggle(page, 'Person')).toHaveAttribute('aria-checked', 'false');
  await expect(toggle(page, 'Sofa')).toHaveAttribute('aria-checked', 'false');

  await toggle(page, 'Person').click();
  await expect(toggle(page, 'Person')).toHaveAttribute('aria-checked', 'true');
  await expect(cue(page)).toHaveAttribute('data-cue', 'person');
  // 72" tall, centred a third of the way along the wall.
  await expect(cue(page)).toHaveAttribute('data-height', String(72 * SX));
  const width = Number(await cue(page).getAttribute('data-width'));
  expect((await cueX(page)) + width / 2).toBe(WALL_W / 3);

  // To scale on screen: three quarters of the 96" wall's height, with its feet on the floor.
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const figure = await cueBox(page);
  expect(figure.height / wall.height).toBeCloseTo(72 / 96, 2);
  expect(figure.y + figure.height).toBeCloseTo(wall.y + wall.height, 0);

  // In front of the wall and its features, behind the gallery pieces.
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  const layers = await page.locator('svg [data-layer]').evaluateAll((els) => els.map((el) => el.getAttribute('data-layer')));
  expect(layers).toEqual(['room', 'wall', 'trim', 'fixtures', 'areas', 'centerline', 'scale-cue', 'items', 'guides']);
  // Plain shapes with presentation attributes, like the rest of the drawing.
  expect(await cue(page).locator('rect, ellipse').count()).toBeGreaterThan(4);
  expect(await cue(page).locator('[class], [style]').count()).toBe(0);

  // Pressing the one that is on turns the cue off.
  await toggle(page, 'Person').click();
  await expect(cueLayer(page)).toHaveCount(0);
  await expect(toggle(page, 'Person')).toHaveAttribute('aria-checked', 'false');
  expect(errors).toEqual([]);
});

test('Sofa shows an 84 by 34 inch sofa in the middle of the wall, one cue at a time', async ({ page }) => {
  const errors = await openPlanner(page);
  await toggle(page, 'Person').click();
  await toggle(page, 'Sofa').click();
  await expect(cue(page)).toHaveCount(1);
  await expect(cue(page)).toHaveAttribute('data-cue', 'sofa');
  await expect(cue(page)).toHaveAttribute('data-width', String(84 * SX));
  await expect(cue(page)).toHaveAttribute('data-height', String(34 * SX));
  expect(await cueX(page)).toBe((WALL_W - 84 * SX) / 2);
  await expect(toggle(page, 'Person')).toHaveAttribute('aria-checked', 'false');
  expect(errors).toEqual([]);
});

test('the cue drags along the floor only, is never selected, and its place survives a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  await toggle(page, 'Person').click();
  const startX = await cueX(page);
  const start = await cueBox(page);
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const pxPerUnit = wall.width / WALL_W;
  // The middle of the torso.
  const grab = { x: start.x + start.width / 2, y: start.y + start.height * 0.35 };

  // Mid-drag the figure follows the pointer sideways, and only sideways.
  await pressAndDrag(page, grab, { x: grab.x + 200, y: grab.y - 120 });
  const held = await cueBox(page);
  expect(held.x - start.x).toBeCloseTo(200, 0);
  expect(held.y).toBeCloseTo(start.y, 1);
  // No marquee and no selection came of it.
  await expect(page.locator('svg [data-part="marquee"]')).toHaveCount(0);
  await page.mouse.up();
  const movedX = await cueX(page);
  expect(movedX - startX).toBeCloseTo(200 / pxPerUnit, -1);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(0);
  // Not an edit to the wall: nothing to undo.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // It stops at the wall's edge.
  const now = await cueBox(page);
  await pressAndDrag(page, { x: now.x + now.width / 2, y: grab.y }, { x: now.x + 5000, y: grab.y });
  await page.mouse.up();
  expect(await cueX(page)).toBe(WALL_W - Number(await cue(page).getAttribute('data-width')));

  // Escape mid-drag puts it back where the drag began.
  const edge = await cueBox(page);
  await pressAndDrag(page, { x: edge.x + edge.width / 2, y: grab.y }, { x: edge.x - 300, y: grab.y });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await cueX(page)).toBe(WALL_W - Number(await cue(page).getAttribute('data-width')));

  // Back to where the first drag left it, then a reload: the cue and its place come back.
  const back = await cueBox(page);
  await pressAndDrag(page, { x: back.x + back.width / 2, y: grab.y }, { x: start.x + 200 + start.width / 2, y: grab.y });
  await page.mouse.up();
  const keptX = await cueX(page);
  expect(keptX).toBeCloseTo(movedX, -1);
  await page.reload();
  await expect(cue(page)).toHaveAttribute('data-cue', 'person');
  await canvasSettled(page);
  expect(await cueX(page)).toBe(keptX);
  await expect(toggle(page, 'Person')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('the cue is not an obstacle and is not in the exported wall', async ({ page }) => {
  const errors = await openPlanner(page);
  await toggle(page, 'Sofa').click();
  // A frame hung right where the sofa stands is not a collision.
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:16x20"]').click();
  await page.getByRole('textbox', { name: 'Bottom edge, from floor' }).fill('10');
  await page.getByRole('textbox', { name: 'Bottom edge, from floor' }).press('Enter');
  const frame = (await pieceRects(page))[0];
  expect(frame?.y).toBe(10);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  // A click on the frame over the sofa selects the frame.
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(1);

  const exported = (await fileDownload(page, 'Export JSON')).bytes.toString('utf8');
  expect(exported).not.toMatch(/scale|cue|sofa|person/i);
  expect(Object.keys(JSON.parse(exported) as object).filter((key) => /cue|scale|pref/i.test(key))).toEqual([]);
  expect(errors).toEqual([]);
});

test('each wall remembers its own scale cue', async ({ page }) => {
  const errors = await openPlanner(page);
  await toggle(page, 'Sofa').click();
  await expect(cue(page)).toHaveAttribute('data-cue', 'sofa');

  // A new wall starts without one.
  await fileCommand(page, 'New wall');
  await closeEditWall(page);
  await expect(cueLayer(page)).toHaveCount(0);
  await toggle(page, 'Person').click();
  await expect(cue(page)).toHaveAttribute('data-cue', 'person');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  // Back on the first wall the sofa is there again.
  const list = await openRecent(page);
  await list.getByRole('menuitemradio').nth(1).click();
  await expect(cue(page)).toHaveAttribute('data-cue', 'sofa');
  await expect(toggle(page, 'Sofa')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('screenshot: the planner with the person for scale and the File menu open', async ({ page }) => {
  test.skip(!process.env.SALON_SCREENSHOTS, 'only when refreshing docs/screenshots');
  await openPlanner(page);
  await showAnySizes(page);
  for (const size of ['16x20', '11x14', '11x14', '8x10', '8x10', '6x8']) await library(page).locator(`[data-piece="frame:${size}"]`).click();
  await expect(items(page)).toHaveCount(6);
  await page.getByRole('complementary', { name: 'Inspector' }).getByRole('button', { name: 'Arrange automatically' }).click();
  await page.getByTestId('auto-arrange').getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Salon', exact: true }).click();
  await expect(page.getByTestId('layout-status')).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.keyboard.press('Escape');
  await toggle(page, 'Person').click();
  await expect(cue(page)).toHaveCount(1);
  await openFileMenu(page);
  await screenshot(page, 'm1.15-finish.png');
});
