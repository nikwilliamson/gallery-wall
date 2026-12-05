/**
 * The wall's Look (Style, Layout, Size, Density, Gap) in the inspector, and Arrange automatically's one Arrange
 * button, which runs the Look's layout (docs/superpowers/specs/2026-12-03-wall-look-arrange-design.md).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { arrangeButton, clearSavedWalls, lookLayout, lookSection, openPlanner, pieceRects, showAnySizes, type PieceRect } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const panel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const status = (page: Page): Locator => panel(page).getByTestId('layout-status');
const hint = (page: Page): Locator => panel(page).getByTestId('layout-hint');
const undo = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: 'Undo' });
const shuffle = (page: Page): Locator => panel(page).getByRole('button', { name: 'Shuffle' });
const gapField = (page: Page): Locator => lookSection(page).getByRole('textbox', { name: 'Gap', exact: true });
const lookRadio = (page: Page, group: string, name: string): Locator => lookSection(page).getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true });
const byId = (rects: readonly PieceRect[]): Record<string, [number, number]> => Object.fromEntries(rects.map((r) => [r.id, [r.x, r.y]]));

/** The example room a new wall starts as (its TV included), with frames of a few sizes added from the library. */
async function exampleRoomWithFrames(page: Page, sizes: readonly string[] = ['8x10', '11x14', '8x10', '16x20', '6x8', '11x14']): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPlanner(page, { wall: 'example' });
  await showAnySizes(page);
  for (const size of sizes) await library(page).locator(`[data-piece="frame:${size}"]`).click();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  // Nothing selected: the inspector shows the wall's Look and Arrange automatically.
  await page.keyboard.press('Escape');
}

test('the Look section sets the wall’s layout, and Arrange follows it', async ({ page }) => {
  await exampleRoomWithFrames(page);
  await expect(lookSection(page).getByRole('heading', { name: 'Look' })).toBeVisible();
  // The five layouts, Fill's three first.
  await expect(lookSection(page).getByRole('radiogroup', { name: 'Layout' }).getByRole('radio')).toHaveText(['Grid', 'Mixed', 'Organic', 'Row', 'Symmetric']);
  // No mode buttons any more: one Arrange, beside Shuffle.
  await expect(panel(page).getByRole('button', { name: 'Grid', exact: true })).toHaveCount(0);
  await expect(arrangeButton(page)).toBeEnabled();

  await lookLayout(page, 'Organic').click();
  await expect(lookLayout(page, 'Organic')).toHaveAttribute('aria-checked', 'true');
  const before = byId(await pieceRects(page));
  await arrangeButton(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(hint(page)).toHaveText(/^Layout 1 of \d+$/);
  const organic = byId(await pieceRects(page));
  expect(organic).not.toEqual(before);

  // Another layout while the arrangement is on show: the wall is arranged again in its place, in Grid.
  await lookLayout(page, 'Grid').click();
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText(/Arrange \d+ pieces: Grid/);
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(hint(page)).toHaveText(/^Layout 1 of \d+$/);
  expect(byId(await pieceRects(page))).not.toEqual(organic);

  // One undo returns to the wall as it was before the first Arrange, and to Organic.
  await undo(page).click();
  expect(byId(await pieceRects(page))).toEqual(before);
  await expect(lookLayout(page, 'Organic')).toHaveAttribute('aria-checked', 'true');
});

test('with one piece selected, Arrange folds to its heading and the Look still shows: it governs Fill too', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPlanner(page, { wall: 'example' });
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(panel(page).getByRole('button', { name: 'Arrange automatically' })).toHaveAttribute('aria-expanded', 'false');
  await expect(lookSection(page).getByRole('heading', { name: 'Look' })).toBeVisible();
  // With room on the wall, the areas take the pieces.
  await page.keyboard.press('Escape');
  await expect(panel(page).getByTestId('areas-hint')).toHaveText('Pieces go to the area they fit best.');
});

test('Arrange’s Shuffle counts in Grid', async ({ page }) => {
  await exampleRoomWithFrames(page, ['8x10', '11x14', '6x8', '16x20', '8x10', '11x14', '6x8', '8x10']);
  await lookLayout(page, 'Grid').click();
  await expect(shuffle(page)).toBeDisabled();
  await expect(shuffle(page)).toHaveAttribute('data-blocked', 'Arrange first, then shuffle for another layout.');
  await arrangeButton(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(hint(page)).toHaveText(/^Layout 1 of \d+$/);
  const count = Number(/of (\d+)/.exec((await hint(page).textContent()) ?? '')?.[1]);
  expect(count).toBeGreaterThan(1);
  const first = byId(await pieceRects(page));

  await shuffle(page).click();
  await expect(hint(page)).toHaveText(`Layout 2 of ${count}`);
  expect(byId(await pieceRects(page))).not.toEqual(first);
});

test('Density sets the gap, and a typed gap under the minimum is raised', async ({ page }) => {
  await exampleRoomWithFrames(page, ['8x10', '8x10', '8x10']);
  // A new wall's look: Balanced, 4".
  await expect(lookRadio(page, 'Density', 'Balanced')).toHaveAttribute('aria-checked', 'true');
  await expect(gapField(page)).toHaveValue('4"');

  await lookRadio(page, 'Density', 'Airy').click();
  await expect(gapField(page)).toHaveValue('6"');
  await lookRadio(page, 'Density', 'Packed').click();
  await expect(gapField(page)).toHaveValue('2"');

  // A gap that is none of the three: no density is pressed.
  await gapField(page).fill('3');
  await gapField(page).press('Enter');
  await expect(gapField(page)).toHaveValue('3"');
  await expect(lookSection(page).getByRole('radiogroup', { name: 'Density' }).locator('[aria-checked="true"]')).toHaveCount(0);

  // Under the wall's 2" minimum: raised to it, and the section says so.
  await gapField(page).fill('1');
  await gapField(page).press('Enter');
  await expect(gapField(page)).toHaveValue('2"');
  await expect(lookSection(page).getByTestId('look-gap-raised')).toHaveText('1" is under the wall’s minimum gap, so the gap is 2".');
  await expect(lookRadio(page, 'Density', 'Packed')).toHaveAttribute('aria-checked', 'true');

  // Arrange spaces at the look's gap.
  await lookRadio(page, 'Density', 'Airy').click();
  await expect(lookSection(page).getByTestId('look-gap-raised')).toHaveCount(0);
  await lookLayout(page, 'Row').click();
  await arrangeButton(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 3 pieces.');
  const frames = (await pieceRects(page)).filter((r) => r.w === 8).sort((a, b) => a.x - b.x);
  expect(frames).toHaveLength(3);
  for (let i = 1; i < frames.length; i++) expect((frames[i]?.x ?? 0) - ((frames[i - 1]?.x ?? 0) + 8)).toBeGreaterThanOrEqual(6);
});

test('the look is saved with the wall', async ({ page }) => {
  await exampleRoomWithFrames(page, ['8x10']);
  const style = lookSection(page).getByRole('combobox', { name: 'Style' });
  await expect(style).toHaveValue('none');
  await style.selectOption({ label: 'Minimal' });
  await lookLayout(page, 'Symmetric').click();
  await expect(style.locator('option:checked')).toHaveText('Minimal, edited');
  await lookRadio(page, 'Size', 'Smaller').click();
  await lookRadio(page, 'Density', 'Airy').click();
  await expect(lookSection(page).getByText('Used by Fill the wall.')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await expect(lookSection(page)).toBeVisible();
  await expect(style.locator('option:checked')).toHaveText('Minimal, edited');
  await expect(lookLayout(page, 'Symmetric')).toHaveAttribute('aria-checked', 'true');
  await expect(lookRadio(page, 'Size', 'Smaller')).toHaveAttribute('aria-checked', 'true');
  await expect(lookRadio(page, 'Density', 'Airy')).toHaveAttribute('aria-checked', 'true');
  await expect(gapField(page)).toHaveValue('6"');
});

/**
 * Opens the Fill wizard from the inspector and presses Next through to Fill, on the answers it starts with, but in
 * Black frames only. Left to itself the colour is Salon's choice for the wall, by the wall's id, which is new on every
 * run; with the colour fixed, the fill is the same every time.
 */
async function fillAtDefaults(page: Page): Promise<void> {
  const setup = page.getByTestId('fill-setup');
  const next = setup.getByRole('button', { name: 'Next', exact: true });
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup).toBeVisible();
  await next.click();
  await next.click();
  await setup.getByRole('button', { name: 'Change colours' }).click();
  const black = setup.locator('[data-family="Black"]');
  if ((await black.getAttribute('aria-checked')) !== 'true') await black.click();
  const others = setup.locator('[data-family]:not([data-family="Black"])[aria-checked="true"]');
  while ((await others.count()) > 0) await others.first().click();
  await expect(setup.getByTestId('fill-colours-summary')).toHaveText(/^Black frames/);
  await next.click();
  await setup.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(setup).toHaveCount(0);
  await expect(inspector(page).getByTestId('fill-summary')).toBeVisible({ timeout: 20_000 });
}

const EPS = 0.01;
const overlap = (a: PieceRect, b: PieceRect): boolean => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
const moved = (a: Record<string, [number, number]>, b: Record<string, [number, number]>, ids: readonly string[]): number =>
  ids.filter((id) => Math.abs((a[id]?.[0] ?? 0) - (b[id]?.[0] ?? 0)) > EPS || Math.abs((a[id]?.[1] ?? 0) - (b[id]?.[1] ?? 0)) > EPS).length;

/**
 * Every gallery piece's outer rectangle in inches, as `pieceRects`, but for every kind: a frame's moulding, a TV's
 * bezel, else the box of the piece's first drawn part (an object's body). `pieceRects` reads only mouldings.
 */
async function allRects(page: Page): Promise<PieceRect[]> {
  return page.locator('svg[data-mode="edit"]').evaluate((svg) => {
    const sx = 16;
    const wallH = Number(svg.querySelector('[data-layer="wall"] [data-part="surface"]')?.getAttribute('height'));
    return [...svg.querySelectorAll('[data-layer="items"] > [data-kind="item"]')].map((el) => {
      const part = (el.querySelector('[data-part="moulding"], [data-part="bezel"]') ?? el.querySelector('[data-part]')) as SVGGraphicsElement | null;
      const b = part?.getBBox() ?? { x: NaN, y: NaN, width: NaN, height: NaN };
      return { id: el.getAttribute('data-id') ?? '', x: b.x / sx, y: (wallH - (b.y + b.height)) / sx, w: b.width / sx, h: b.height / sx };
    });
  });
}

const itemEl = (page: Page, id: string): Locator => page.locator(`svg [data-layer="items"] > [data-kind="item"][data-id="${id}"]`);

/** The example room filled at the defaults in Black (the same fill every run), with the TV's id and the frames the fill added, back to front. */
async function filledRoom(page: Page): Promise<{ tvId: string; filled: PieceRect[] }> {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPlanner(page, { wall: 'example' });
  const tvId = (await page.locator('svg [data-layer="items"] > [data-kind="item"][data-type="tv"]').getAttribute('data-id')) ?? '';
  expect(tvId).not.toBe('');
  const before = await allRects(page);
  await fillAtDefaults(page);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  const filled = (await allRects(page)).filter((p) => !before.some((b) => b.id === p.id));
  expect(filled.length).toBeGreaterThan(5);
  return { tvId, filled };
}

/** Deletes these pieces one by one: each clicked alone (the fill leaves its pieces selected, so Escape first) and deleted. */
async function deletePieces(page: Page, pieces: readonly PieceRect[]): Promise<void> {
  for (const f of pieces) {
    await page.keyboard.press('Escape');
    await itemEl(page, f.id).click();
    await page.keyboard.press('Delete');
    await expect(itemEl(page, f.id)).toHaveCount(0);
  }
}

/** Adds these Library pieces, then clears the selection so the inspector shows the whole wall. */
async function addFromLibrary(page: Page, pieces: readonly string[]): Promise<void> {
  const items = page.locator('svg [data-layer="items"] > [data-kind="item"]');
  await showAnySizes(page);
  const count = await items.count();
  for (const piece of pieces) await library(page).locator(`[data-piece="${piece}"]`).click();
  await expect(items).toHaveCount(count + pieces.length);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.keyboard.press('Escape');
}

/** Every id once, and no two pieces overlapping. */
function placedOnce(rects: readonly PieceRect[], ids: readonly string[]): void {
  expect(rects.map((p) => p.id).sort()).toEqual([...ids].sort());
  expect(new Set(rects.map((p) => p.id)).size).toBe(rects.length);
  for (const p of rects) expect([p.x, p.y, p.w, p.h].every(Number.isFinite), p.id).toBe(true);
  for (const a of rects) for (const b of rects) if (a.id !== b.id) expect(overlap(a, b), `${a.id} over ${b.id}`).toBe(false);
}

/** The pieces that stay put: the TV and any locked piece. */
async function fixedIds(page: Page, tvId: string): Promise<Set<string>> {
  const locked = await page.locator('svg [data-layer="items"] > [data-kind="item"][data-locked="true"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-id') ?? ''));
  return new Set([tvId, ...locked]);
}

test('fill, delete the three largest frames, add two frames and an object no larger, then Arrange’s Shuffle rearranges exactly those pieces in the fill’s look', async ({ page }) => {
  test.setTimeout(90_000);
  const { tvId, filled } = await filledRoom(page);
  const largest = [...filled].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 3);
  await deletePieces(page, largest);
  const smallest = largest[2]!;
  const ready0 = await allRects(page);
  await addFromLibrary(page, ['frame:8x10', 'frame:8x10', 'object:circle']);
  const ready = await allRects(page);
  // Each added piece is no larger than the smallest frame deleted.
  for (const p of ready.filter((r) => !ready0.some((q) => q.id === r.id))) {
    expect(p.w, p.id).toBeLessThanOrEqual(smallest.w + EPS);
    expect(p.h, p.id).toBeLessThanOrEqual(smallest.h + EPS);
  }
  const ids = ready.map((p) => p.id);
  const fixed = await fixedIds(page, tvId);
  const movable = ids.filter((id) => !fixed.has(id));
  // The fill packed the wall between and beyond its areas, so the run treats it as one space, and the hint says so.
  await expect(panel(page).getByTestId('areas-hint')).toHaveText('Arranged across the whole wall, as the fill hung it.');

  await shuffle(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  const first = await allRects(page);
  // The same pieces, each placed once (nothing added, nothing removed), and none overlapping.
  placedOnce(first, ids);
  // The TV and any locked piece stay where they were.
  for (const id of fixed) expect(byId(first)[id], id).toEqual(byId(ready)[id]);
  // Pieces on both sides of the door.
  const door = await page
    .locator('svg [data-kind="fixture"][data-type="door"]')
    .filter({ has: page.locator('title', { hasText: /^Door$/ }) })
    .locator('[data-part="casing"]')
    .evaluate((el) => ({ x: Number(el.getAttribute('x')) / 16, w: Number(el.getAttribute('width')) / 16 }));
  const pieces = first.filter((p) => !fixed.has(p.id));
  expect(pieces.some((p) => p.x + p.w <= door.x + EPS), 'a piece left of the door').toBe(true);
  expect(pieces.some((p) => p.x >= door.x + door.w - EPS), 'a piece right of the door').toBe(true);
  // A counted pool of at least 8.
  await expect(hint(page)).toHaveText(/^Layout \d+ of \d+$/);
  const hintText = (await hint(page).textContent()) ?? '';
  const total = Number(/of (\d+)/.exec(hintText)?.[1]);
  expect(total).toBeGreaterThanOrEqual(8);

  // A second Shuffle moves at least half the pieces.
  await shuffle(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(hint(page)).not.toHaveText(hintText);
  const second = await allRects(page);
  placedOnce(second, ids);
  const share = moved(byId(first), byId(second), movable);
  expect(share * 2).toBeGreaterThanOrEqual(movable.length);
});

test('overfull: fill, delete the three frames added last, add an 11x14, an 8x10 and an object; Shuffle offers a smaller gap, which places every piece and becomes the look’s gap', async ({ page }) => {
  test.setTimeout(90_000);
  const { tvId, filled } = await filledRoom(page);
  await deletePieces(page, filled.slice(-3));
  await addFromLibrary(page, ['frame:8x10', 'frame:11x14', 'object:circle']);
  const ready = await allRects(page);
  const ids = ready.map((p) => p.id);
  const fixed = await fixedIds(page, tvId);

  await shuffle(page).click();
  await expect(status(page)).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
  // Nothing moved, and the fit failure offers a smaller gap.
  expect(byId(await allRects(page))).toEqual(byId(ready));
  const useGap = status(page).getByRole('button', { name: /^Use a .+ gap$/ });
  await expect(useGap).toBeVisible();
  const offered = /^Use a (.+) gap$/.exec((await useGap.textContent()) ?? '')?.[1] ?? '';
  expect(offered).not.toBe('');

  await useGap.click();
  await expect(status(page)).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  const after = await allRects(page);
  placedOnce(after, ids);
  for (const id of fixed) expect(byId(after)[id], id).toEqual(byId(ready)[id]);
  // The retry is saved as the look's gap.
  await expect(gapField(page)).toHaveValue(offered);
});
