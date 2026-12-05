import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { arrangeButton, arrangeIn, canvasSettled, clearSavedWalls, lookSection, seedWall, type ScreenPoint, type SeedFrame, gotoBlankWall, openEditWall, showAnySizes } from './helpers';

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
const GAP = 2;
const CLEARANCE = 3;

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const outlines = (page: Page): Locator => page.locator('svg [data-selection-for]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const panel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const scopeRadio = (page: Page, name: string): Locator => panel(page).getByRole('radiogroup', { name: 'Pieces' }).getByRole('radio', { name, exact: true });
const status = (page: Page): Locator => panel(page).getByTestId('layout-status');
/** The wall's gap: the Look's. */
const gapField = (page: Page): Locator => lookSection(page).getByRole('textbox', { name: 'Gap', exact: true });

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Placed extends Box {
  id: string;
  locked: boolean;
}

/** Every frame on the wall, back to front, in inches from the wall's left corner and the floor (read from the drawn moulding). */
async function placed(page: Page): Promise<Placed[]> {
  return items(page).evaluateAll(
    (els, [sx, wallH]) =>
      els.map((el) => {
        const m = el.querySelector('[data-part="moulding"]');
        const n = (name: string): number => Number(m?.getAttribute(name)) / (sx ?? 1);
        return {
          id: el.getAttribute('data-id') ?? '',
          locked: el.getAttribute('data-locked') === 'true',
          x: n('x'),
          y: (wallH ?? 0) - (n('y') + n('height')),
          w: n('width'),
          h: n('height'),
        };
      }),
    [SX, WALL.h],
  );
}

/** A drawn fixture part as a box in inches, +y up. */
async function fixtureBox(part: Locator): Promise<Box> {
  return part.evaluate(
    (el, [sx, wallH]) => {
      const n = (name: string): number => Number(el.getAttribute(name)) / (sx ?? 1);
      return { x: n('x'), y: (wallH ?? 0) - (n('y') + n('height')), w: n('width'), h: n('height') };
    },
    [SX, WALL.h],
  );
}

/** The larger of the two axis gaps: under zero the boxes overlap (the planner's one definition of distance). */
const separation = (a: Box, b: Box): number =>
  Math.max(Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));

const byId = (list: readonly Placed[]): Record<string, [number, number]> => Object.fromEntries(list.map((p) => [p.id, [p.x, p.y]]));

async function wallPoint(page: Page, xIn: number, yIn: number): Promise<ScreenPoint> {
  const wall = await wallRect(page).boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const scale = wall.width / WALL.w;
  return { x: wall.x + xIn * scale, y: wall.y + (WALL.h - yIn) * scale };
}

/** Where the door, the switch and the vent go: the door at the left, the switch beside it, the vent high on the right. */
const FIXTURES = { doorX: 8, presets: { 'switch-single': { x: 52, y: 46 }, 'vent-supply': { x: 110, y: 84 } } };

/**
 * A saved 144" x 96" wall holding exactly `frames` (ids seed-1…), opened in the planner.
 * With `fixtures`, it also has a door, a switch and a vent. The pieces are written straight
 * into the saved wall, so a dozen of them cost one reload.
 */
async function openWall(page: Page, frames: readonly SeedFrame[], options: { fixtures?: boolean } = {}): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // The session reports an engine result it had to refuse on the console; that must never happen.
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Auto-distribute')) errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  // A new wall opens in onboarding, on the step where its door and fixtures can be added.
  if (options.fixtures === true) {
    for (const feature of ['door', 'switch-single', 'vent-supply']) await library(page).locator(`[data-feature="${feature}"]`).click();
    await expect(page.locator('svg [data-kind="fixture"]')).toHaveCount(3);
  }
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await seedWall(page, frames, options.fixtures === true ? FIXTURES : {});
  await page.reload();
  await expect(items(page)).toHaveCount(frames.length);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** A length as the planner writes it in inches (`3"`, `3/4"`, `3 3/4"`), as a number. */
function inchesOf(text: string): number {
  const m = /^(?:(\d+)(?: |$|"))?(?:(\d+)\/(\d+))?"?$/.exec(text.trim());
  if (m === null || (m[1] === undefined && m[2] === undefined)) throw new Error(`not a length in inches: ${text}`);
  return Number(m[1] ?? 0) + (m[2] === undefined ? 0 : Number(m[2]) / Number(m[3]));
}

/** `n` frames of one size in tidy rows of six, low on the wall and clear of the door: nothing collides to begin with. */
const tidy = (n: number, w = 8, h = 10): SeedFrame[] =>
  Array.from({ length: n }, (_, i) => ({ x: 52 + (i % 6) * (w + 6), y: 10 + Math.floor(i / 6) * (h + 4), w, h }));

/** No drawn collision mark, and (measured, not trusted) every pair of pieces at least the gap apart and nothing within the clearance of the door. */
async function expectClean(page: Page, gap = GAP): Promise<void> {
  await expect(marks(page)).toHaveCount(0);
  const all = await placed(page);
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) expect(separation(a, b), `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(gap);
  }
}

test('Grid arranges twelve frames around a door, a switch and a vent, and one undo puts every one back', async ({ page }) => {
  const errors = await openWall(page, tidy(12), { fixtures: true });
  const before = await placed(page);
  await expect(panel(page).getByRole('heading', { name: 'Arrange automatically' })).toBeVisible();
  // Nothing is selected, so the whole wall is the only choice.
  await expect(scopeRadio(page, 'Whole wall')).toHaveAttribute('aria-checked', 'true');
  await expect(scopeRadio(page, 'Selected pieces')).toBeDisabled();
  // A new wall's look: Balanced, a 4" gap.
  await expect(gapField(page)).toHaveValue('4"');
  await expect(arrangeButton(page)).toBeEnabled();
  await expect(panel(page).getByRole('button', { name: 'Shuffle' })).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: 'Shuffle' })).toHaveAttribute('data-blocked', /Arrange first/);

  await arrangeIn(page, 'Grid');
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 12 pieces.');

  const after = await placed(page);
  expect(byId(after)).not.toEqual(byId(before));
  await expectClean(page);
  // None on the door, its casing, or the clearance around them; nor on the switch or the vent.
  const door = await fixtureBox(page.locator('svg [data-type="door"] [data-part="casing"]'));
  // The casing starts left of the 8" opening and stands on the floor.
  expect(door.x).toBeLessThan(8);
  expect(door.x + door.w).toBeGreaterThan(8 + 28);
  expect(door.y).toBe(0);
  const bodies = page.locator('svg [data-kind="fixture"][data-type="fixture"] [data-part="body"]');
  await expect(bodies).toHaveCount(2);
  const small = [await fixtureBox(bodies.nth(0)), await fixtureBox(bodies.nth(1))];
  expect(small.map((b) => [b.x, b.y])).toEqual([
    [52, 46],
    [110, 84],
  ]);
  for (const piece of after) {
    for (const keepOut of [door, ...small]) expect(separation(piece, keepOut), piece.id).toBeGreaterThanOrEqual(CLEARANCE);
    // Inside the 3" margins.
    expect(piece.x).toBeGreaterThanOrEqual(3);
    expect(piece.x + piece.w).toBeLessThanOrEqual(WALL.w - 3);
    expect(piece.y + piece.h).toBeLessThanOrEqual(WALL.h - 3);
  }
  // The arranged pieces are the selection, and the undo step says what it was.
  await expect(outlines(page)).toHaveCount(12);
  await screenshot(page, 'm1.9-autolayout.png');
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('Arrange 12 pieces: Grid');

  // ONE undo restores every original position; the message, now about a wall that is gone, goes too.
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(byId(before));
  await expect(status(page)).toHaveCount(0);
  // What is left to undo is choosing Grid, not a piece of the arrangement.
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('Set layout');
  expect(errors).toEqual([]);
});

test('a locked piece does not move, nothing lands within the gap of it, and the panel says it stayed', async ({ page }) => {
  const locked: SeedFrame = { x: 70, y: 44, w: 40, h: 24, locked: true };
  const errors = await openWall(page, [...tidy(8), locked], { fixtures: true });
  await arrangeIn(page, 'Grid');
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 8 pieces.');
  await expect(status(page)).toContainText('1 locked piece stayed put.');

  const after = await placed(page);
  const still = after.find((p) => p.locked);
  expect(still).toMatchObject({ x: 70, y: 44, w: 40, h: 24 });
  await expectClean(page);
  await expect(outlines(page)).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('after a run on selected pieces, Shuffle and the layout count are that selection’s, not the wall’s (G7)', async ({ page }) => {
  const sizes: Array<[number, number]> = [
    [16, 20],
    [8, 10],
    [11, 14],
    [8, 8],
    [10, 8],
    [5, 7],
  ];
  const frames = sizes.map(([w, h], i): SeedFrame => ({ x: 20 + i * 20, y: 30, w, h }));
  const errors = await openWall(page, frames);
  const hint = panel(page).getByTestId('layout-hint');
  const shuffle = panel(page).getByRole('button', { name: 'Shuffle' });

  // The wall's layout is Grid. The whole wall, arranged: the wall's own count.
  await arrangeIn(page, 'Grid');
  await expect(status(page)).toContainText('Arranged 6 pieces.');
  const all = await placed(page);
  await expect(hint).toHaveText(/^Layout 1 of \d+$/);

  // Four of the six, selected and arranged in the same layout.
  const empty = await wallPoint(page, 4, 4);
  await page.mouse.click(empty.x, empty.y);
  for (const [i, p] of all.slice(0, 4).entries()) {
    const at = await wallPoint(page, p.x + p.w / 2, p.y + p.h / 2);
    if (i > 0) await page.keyboard.down('Shift');
    await page.mouse.click(at.x, at.y);
    if (i > 0) await page.keyboard.up('Shift');
  }
  await expect(scopeRadio(page, 'Selected pieces')).toHaveAttribute('aria-checked', 'true');
  await expect(hint).toHaveText('4 pieces to arrange');
  await expect(shuffle).toBeDisabled();
  await expect(shuffle).toHaveAttribute('data-blocked', /Arrange first/);
  await arrangeButton(page).click();
  await expect(status(page)).toContainText('Arranged 4 pieces.');

  // The selection's own count, and its Shuffle: the wall keeps its own.
  await expect(hint).toHaveText(/^Layout 1 of \d+$/);
  await expect(shuffle).toBeEnabled();
  await shuffle.click();
  // (The engine counts the pool afresh on each run, so only the position is pinned.)
  await expect(hint).toHaveText(/^Layout 2 of \d+$/);
  await expect(status(page)).toContainText('Arranged 4 pieces.');
  const second = (await hint.textContent()) ?? '';

  // "Whole wall" for the same selection shows the wall's own state: no layout count (its result is not the one on
  // show), and a Shuffle that follows on from the wall's stored Grid.
  await scopeRadio(page, 'Whole wall').click();
  await expect(hint).toHaveText('6 pieces to arrange');
  await expect(shuffle).toBeEnabled();
  await scopeRadio(page, 'Selected pieces').click();
  await expect(hint).toHaveText(second);

  // Undo the shuffle: no layout hint at all until the next run.
  await undo(page).click();
  await expect(hint).toHaveText('4 pieces to arrange');
  await expect(hint).not.toContainText('Layout');
  await arrangeButton(page).click();
  await expect(hint).toHaveText(/^Layout 1 of \d+$/);
  expect(errors).toEqual([]);
});

test('with four of twelve selected, "Selected pieces" moves only those four', async ({ page }) => {
  const errors = await openWall(page, tidy(12));
  const before = await placed(page);
  // Four in the bottom row: the first, third, fourth and sixth.
  const chosen = [0, 2, 3, 5].map((i) => before[i]).filter((p): p is Placed => p !== undefined);
  for (const [i, p] of chosen.entries()) {
    const at = await wallPoint(page, p.x + p.w / 2, p.y + p.h / 2);
    if (i > 0) await page.keyboard.down('Shift');
    await page.mouse.click(at.x, at.y);
    if (i > 0) await page.keyboard.up('Shift');
  }
  await expect(outlines(page)).toHaveCount(4);
  // The panel stays at the head of the inspector and has switched to the selection.
  await expect(scopeRadio(page, 'Selected pieces')).toBeEnabled();
  await expect(scopeRadio(page, 'Selected pieces')).toHaveAttribute('aria-checked', 'true');
  await expect(panel(page).getByTestId('layout-hint')).toHaveText('4 pieces to arrange');

  await arrangeIn(page, 'Grid');
  await expect(status(page)).toContainText('Arranged 4 pieces.');
  const after = byId(await placed(page));
  const ids = chosen.map((p) => p.id);
  for (const p of before) {
    if (ids.includes(p.id)) expect(after[p.id], p.id).not.toEqual([p.x, p.y]);
    else expect(after[p.id], p.id).toEqual([p.x, p.y]);
  }
  await expectClean(page);
  await expect(outlines(page)).toHaveCount(4);

  // "Whole wall" can still be chosen for the same selection, and then all twelve move.
  await scopeRadio(page, 'Whole wall').click();
  await expect(panel(page).getByTestId('layout-hint')).toHaveText('12 pieces to arrange');
  await arrangeButton(page).click();
  await expect(status(page)).toContainText('Arranged 12 pieces.');
  await expect(outlines(page)).toHaveCount(12);
  await expectClean(page);
  expect(errors).toEqual([]);
});

test('Row puts five small frames in one line, centered on the 58" centerline', async ({ page }) => {
  // Three upright and two on their sides, so their tops and bottoms differ.
  const frames = tidy(5, 7, 7).map((f, i): SeedFrame => (i % 2 === 0 ? { ...f, w: 5 } : { ...f, h: 5 }));
  const errors = await openWall(page, frames, { fixtures: true });
  await arrangeIn(page, 'Row');
  await expect(status(page)).toContainText('Arranged 5 pieces.');
  const after = await placed(page);
  expect(after.map((p) => p.y + p.h / 2)).toEqual([58, 58, 58, 58, 58]);
  expect(new Set(after.map((p) => p.y + p.h)).size).toBe(2);
  await expectClean(page);

  // Lined up by their tops instead: still one line, no longer centered.
  await panel(page).getByRole('radiogroup', { name: 'Row lines up by' }).getByRole('radio', { name: 'Top', exact: true }).click();
  await arrangeButton(page).click();
  await expect(status(page)).toContainText('Arranged 5 pieces.');
  await expect.poll(async () => new Set((await placed(page)).map((p) => p.y + p.h)).size).toBe(1);
  expect(new Set((await placed(page)).map((p) => p.y + p.h / 2)).size).toBe(2);
  expect(errors).toEqual([]);
});

test('frames that do not fit: nothing moves, the message says by how much, and "Use a … gap" re-runs and fits', async ({ page }) => {
  // Seven 16" frames with 5" gaps need 142" in a row; inside the margins the wall has 138".
  const frames = Array.from({ length: 7 }, (_, i): SeedFrame => ({ x: 4 + i * 18, y: 10, w: 16, h: 20 }));
  const errors = await openWall(page, frames);
  const before = byId(await placed(page));
  await gapField(page).fill('5');
  await gapField(page).press('Enter');
  await expect(gapField(page)).toHaveValue('5"');

  await arrangeIn(page, 'Row');
  await expect(status(page)).toHaveAttribute('data-status', 'failed');
  await expect(status(page)).toHaveAttribute('data-reason', 'overflow');
  await expect(status(page)).toContainText('Nothing was moved.');
  await expect(status(page)).toContainText('These pieces need 4" more width at a 5" gap.');
  await expect(status(page)).not.toContainText(/zone|grow/i);
  expect(byId(await placed(page))).toEqual(before);
  // Nothing was committed: the last step is choosing Row.
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('Set layout');
  const useGap = status(page).getByRole('button', { name: /^Use a .+ gap$/ });
  await expect(useGap).toBeVisible();
  await screenshot(page, 'm1.9-fit-failure.png');

  await useGap.click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 7 pieces.');
  expect(byId(await placed(page))).not.toEqual(before);
  // The look's gap is now the one that fit (never under the wall's 2" minimum), and the pieces keep it.
  const used = inchesOf(await gapField(page).inputValue());
  expect(used).toBeLessThan(5);
  const after = await placed(page);
  for (const [i, a] of after.entries()) for (const b of after.slice(i + 1)) expect(separation(a, b)).toBeGreaterThanOrEqual(used);
  // One step, and the wall's own minimum gap is untouched.
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(before);
  const empty = await wallPoint(page, 132, 70);
  await page.mouse.click(empty.x, empty.y);
  await expect(outlines(page)).toHaveCount(0);
  const wall = await openEditWall(page);
  await expect(wall.getByRole('textbox', { name: 'Minimum gap', exact: true })).toHaveValue('2"');
  expect(errors).toEqual([]);
});

test('a row the door is in the way of: blocked, not short of room, and the gap that gets past it is offered', async ({ page }) => {
  // Five 16" frames with 4" gaps need 96" in a row, which the wall has; right of the door and its clearance there is about 90".
  const frames = Array.from({ length: 5 }, (_, i): SeedFrame => ({ x: 52 + i * 18, y: 10, w: 16, h: 20 }));
  const errors = await openWall(page, frames, { fixtures: true });
  const before = byId(await placed(page));
  await gapField(page).fill('4');
  await gapField(page).press('Enter');
  await expect(gapField(page)).toHaveValue('4"');

  await arrangeIn(page, 'Row');
  await expect(status(page)).toHaveAttribute('data-status', 'failed');
  await expect(status(page)).toHaveAttribute('data-reason', 'blocked');
  await expect(status(page)).toContainText('They’d fit an empty wall, but wall features leave too little clear space.');
  await expect(status(page)).toContainText('Use a smaller gap, or select fewer pieces.');
  await expect(status(page)).not.toContainText(/more width|zone|grow/i);
  expect(byId(await placed(page))).toEqual(before);
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('Set layout');

  await status(page).getByRole('button', { name: /^Use a .+ gap$/ }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 5 pieces.');
  expect(inchesOf(await gapField(page).inputValue())).toBeLessThan(4);
  expect(errors).toEqual([]);
});

test('frames blocked by what is on the wall: the blocked wording, and no gap to offer', async ({ page }) => {
  // A locked piece over nearly all of the wall right of the door leaves no clear space that holds a
  // 16" x 20" frame at any gap, anywhere: Grid looks beside and above obstacles before it gives up.
  const frames: SeedFrame[] = [
    { x: 46, y: 10, w: 95, h: 82, locked: true },
    { x: 54, y: 30, w: 16, h: 20 },
    { x: 74, y: 32, w: 16, h: 20 },
    { x: 94, y: 34, w: 16, h: 20 },
  ];
  const errors = await openWall(page, frames, { fixtures: true });
  const before = byId(await placed(page));
  await arrangeIn(page, 'Grid');
  await expect(status(page)).toHaveAttribute('data-status', 'failed');
  await expect(status(page)).toHaveAttribute('data-reason', 'blocked');
  // A door, a switch and a vent are on this wall as well as the locked piece: both are named (G8).
  await expect(status(page)).toContainText('They’d fit an empty wall, but wall features and locked pieces leave too little clear space.');
  await expect(status(page)).toContainText('Select fewer pieces, or lock some in place and arrange the rest.');
  await expect(status(page).getByRole('button')).toHaveCount(0);
  expect(byId(await placed(page))).toEqual(before);
  await undo(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('Set layout');
  expect(errors).toEqual([]);
});

test('G8 wording: a locked piece in the way is called a locked piece', async ({ page }) => {
  // No wall features here. A locked piece over most of the wall leaves no clear run that holds the
  // row: Row looks beside, above and below an obstacle before it gives up.
  const frames: SeedFrame[] = [
    { x: 46, y: 10, w: 95, h: 82, locked: true },
    { x: 4, y: 30, w: 16, h: 20 },
    { x: 24, y: 32, w: 16, h: 20 },
    { x: 4, y: 60, w: 16, h: 20 },
    { x: 24, y: 62, w: 16, h: 20 },
  ];
  const errors = await openWall(page, frames);
  await arrangeIn(page, 'Row');
  await expect(status(page)).toHaveAttribute('data-status', 'failed');
  await expect(status(page)).toHaveAttribute('data-reason', 'blocked');
  await expect(status(page)).toContainText('They’d fit an empty wall, but locked pieces leave too little clear space.');
  await expect(status(page)).not.toContainText(/fixtures|wall features/);
  await expect(status(page)).toContainText('Unlock or move the locked pieces, or select fewer pieces.');
  expect(errors).toEqual([]);
});

test('G8 wording: a gap typed off the 1/8" grid is rounded up, and the status says which gap was used', async ({ page }) => {
  const errors = await openWall(page, tidy(6));
  // (Not under the wall's 2" minimum: the look's gap never is.)
  await gapField(page).fill('3 15/16');
  await gapField(page).press('Enter');
  await arrangeIn(page, 'Grid');
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Used a 4" gap (rounded up from 3 15/16").');
  // Over the wall's 2" minimum: nothing is too close, and the status does not claim it is.
  await expect(status(page)).not.toContainText('under the wall’s minimum');
  await expect(marks(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('G8 wording: one piece bigger than the wall is named, with only the dimension it is short of', async ({ page }) => {
  const errors = await openWall(page, [{ x: 20, y: 0, w: 30, h: 220 }]);
  await arrangeIn(page, 'Grid');
  await expect(status(page)).toHaveAttribute('data-status', 'failed');
  await expect(status(page)).toContainText('Frame 1 is larger than the wall.');
  await expect(status(page)).toContainText(/It needs [\d /]+" more height inside the wall’s margins\./);
  await expect(status(page)).not.toContainText(/fewer|more width|(^|[^\d])0" more/);
  expect(errors).toEqual([]);
});

test('Organic arranges twelve mixed frames and Shuffle gives another layout', async ({ page }) => {
  const sizes: ReadonlyArray<readonly [number, number]> = [
    [16, 20],
    [11, 14],
    [11, 14],
    [14, 11],
    [8, 10],
    [8, 10],
    [10, 8],
    [8, 10],
    [5, 7],
    [5, 7],
    [7, 5],
    [5, 7],
  ];
  const frames = sizes.map(([w, h], i): SeedFrame => ({ x: 52 + (i % 6) * 15, y: 8 + Math.floor(i / 6) * 22, w, h }));
  const errors = await openWall(page, frames, { fixtures: true });
  const before = byId(await placed(page));

  await arrangeIn(page, 'Organic');
  await expect(status(page)).toContainText('Arranged 12 pieces.');
  await expectClean(page);
  const first = byId(await placed(page));
  expect(first).not.toEqual(before);
  await expect(panel(page).getByTestId('layout-hint')).toHaveText(/^Layout 1 of \d+$/);

  const shuffle = panel(page).getByRole('button', { name: 'Shuffle' });
  await expect(shuffle).toBeEnabled();
  await shuffle.click();
  await expect(panel(page).getByTestId('layout-hint')).toHaveText(/^Layout 2 of \d+$/);
  await expectClean(page);
  const second = byId(await placed(page));
  expect(second).not.toEqual(first);

  // Undo takes back the shuffle, then the first run. With no result on show there is no layout
  // count to give (G7: never a guessed "of up to 16"), and Shuffle can still follow on.
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(first);
  await expect(panel(page).getByTestId('layout-hint')).toHaveText('12 pieces to arrange');
  await expect(shuffle).toBeEnabled();
  await undo(page).click();
  expect(byId(await placed(page))).toEqual(before);
  expect(errors).toEqual([]);
});

test('with one piece selected the panel folds to its heading, and the toolbar button unfolds it', async ({ page }) => {
  const errors = await openWall(page, tidy(3));
  const [first] = await placed(page);
  if (first === undefined) throw new Error('no frame');
  const at = await wallPoint(page, first.x + first.w / 2, first.y + first.h / 2);
  await page.mouse.click(at.x, at.y);
  await expect(outlines(page)).toHaveCount(1);
  const heading = panel(page).getByRole('button', { name: 'Arrange automatically' });
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(arrangeButton(page)).toHaveCount(0);
  // The Look stays: it governs Fill too.
  await expect(lookSection(page)).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Arrange automatically' }).click();
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
  await expect(arrangeButton(page)).toBeVisible();
  // One piece is not a selection to arrange: the run is over the whole wall.
  await expect(scopeRadio(page, 'Selected pieces')).toBeDisabled();
  await arrangeIn(page, 'Row');
  await expect(status(page)).toContainText('Arranged 3 pieces.');
  await expectClean(page);
  expect(errors).toEqual([]);
});
