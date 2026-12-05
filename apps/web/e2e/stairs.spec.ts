import { expect, test, type Locator, type Page } from '@playwright/test';
import { arrangeIn, clearSavedWalls, gotoBlankWall, onboardingPanel, pieceRects, seedWall, showAnySizes, setWallField, type PieceRect, type SeedFrame } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const marks = (page: Page): Locator => page.locator('svg [data-collision-for]');
const panel = (page: Page): Locator => inspector(page).getByTestId('auto-arrange');
const status = (page: Page): Locator => panel(page).getByTestId('layout-status');
const stairsTile = (page: Page): Locator => library(page).locator('[data-feature="stairs"]');

/** The top edge of the drawn skirt band, as a polyline in inches (x from the left corner, y up from the floor). */
async function skirtLine(page: Page): Promise<Array<{ x: number; y: number }>> {
  return page.locator('svg[data-mode="edit"]').evaluate((svg) => {
    const sx = 16;
    const wallH = Number(svg.querySelector('[data-layer="wall"] [data-part="surface"]')?.getAttribute('height'));
    const d = svg.querySelector('[data-type="stairs"] [data-part="skirt"]')?.getAttribute('d') ?? '';
    const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) points.push({ x: nums[i]! / sx, y: (wallH - nums[i + 1]!) / sx });
    // The path goes out along the skirt's top edge and back along the nosing line: the first half is the top edge.
    return points.slice(0, points.length / 2);
  });
}

const lineAt = (line: ReadonlyArray<{ x: number; y: number }>, x: number): number => {
  const first = line[0]!;
  const last = line[line.length - 1]!;
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (x >= a.x && x <= b.x) return b.x === a.x ? Math.max(a.y, b.y) : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return last.y;
};

/** The highest the skirt's top edge gets under a frame's width. */
const skirtUnder = (line: ReadonlyArray<{ x: number; y: number }>, p: PieceRect): number =>
  Math.max(lineAt(line, p.x), lineAt(line, p.x + p.w), ...line.filter((q) => q.x > p.x && q.x < p.x + p.w).map((q) => q.y));

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A saved stairs wall (300" x 216", 14 steps, a landing after step 7) holding ten 8" x 10" frames. */
async function openStairsWall(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Auto-distribute')) errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  const edit = await gotoBlankWall(page);
  const size = edit.getByRole('region', { name: 'Size' });
  await setWallField(size, 'Width', '300');
  await setWallField(size, 'Height', '216');

  await expect(stairsTile(page)).toBeEnabled();
  await stairsTile(page).click();
  await expect(page.locator('svg [data-type="stairs"]')).toHaveCount(1);
  await expect(stairsTile(page)).toBeDisabled();
  await expect(library(page).getByText('This wall already has stairs.')).toBeVisible();

  const row = edit.locator('[data-added][data-selected="true"]');
  await setWallField(row, 'Steps', '14');
  await row.getByRole('button', { name: 'Add landing', exact: true }).click();
  await setWallField(row, 'Landing 1 after step', '7');
  await expect(row.getByRole('textbox', { name: 'Landing 1 after step', exact: true })).toHaveValue('7');
  await expect(page.locator('svg [data-type="stairs"] [data-part="skirt"]')).toHaveCount(1);
  await expect(page.locator('svg [data-type="stairs"] [data-part="rail"]')).toHaveCount(1);
  await expect(page.locator('svg [data-type="stairs"] [data-part="nosing"]')).toHaveCount(14);

  await onboardingPanel(page).getByRole('button', { name: /^(Skip setup|Skip)$/ }).click();
  await expect(inspector(page)).toBeVisible();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:8x10"]').click();
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  // Ten frames, spread out low on the left of the wall, where the stairs are not.
  const frames: SeedFrame[] = Array.from({ length: 10 }, (_, i) => ({ x: 6 + (i % 5) * 14, y: 100 + Math.floor(i / 5) * 16, w: 8, h: 10 }));
  await seedWall(page, frames);
  await page.reload();
  await expect(items(page)).toHaveCount(10);
  await expect(inspector(page)).toBeVisible();
  await expect(page.locator('svg [data-type="stairs"]')).toHaveCount(1);
  return errors;
}

/** Arranges in `mode`, then checks: done, no collision mark, and every frame clear above the skirt. Returns the frames. */
async function arrange(page: Page, mode: string): Promise<PieceRect[]> {
  await arrangeIn(page, mode);
  await expect(status(page)).toHaveAttribute('data-status', 'done');
  await expect(status(page)).toContainText('Arranged 10 pieces.');
  await expect(marks(page)).toHaveCount(0);
  const line = await skirtLine(page);
  expect(line.length).toBeGreaterThan(2);
  const frames = await pieceRects(page);
  expect(frames).toHaveLength(10);
  for (const f of frames) expect(f.y, `${f.id} clears the skirt in ${mode}`).toBeGreaterThanOrEqual(skirtUnder(line, f));
  return frames;
}

/** Frames that share a row (their vertical spans overlap by more than half) have the same bottom: the rows are level. */
function expectLevelRows(frames: PieceRect[]): void {
  for (const [i, a] of frames.entries()) {
    for (const b of frames.slice(i + 1)) {
      const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (overlap > a.h / 2) expect(Math.abs(a.y - b.y), `${a.id} and ${b.id} share a row`).toBeLessThan(0.2);
    }
  }
}

function expectClimb(frames: PieceRect[]): void {
  const byX = [...frames].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
  const half = byX.length / 2;
  const left = mean(byX.slice(0, half).map((f) => f.y));
  const right = mean(byX.slice(half).map((f) => f.y));
  expect(right, 'the right half hangs higher than the left').toBeGreaterThan(left + 1);
}

test('stairs: add, edit, arrange in every mode, follow off, and one flight per wall', async ({ page }) => {
  const errors = await openStairsWall(page);

  expectLevelRows(await arrange(page, 'Grid'));
  expectClimb(await arrange(page, 'Row'));
  expectClimb(await arrange(page, 'Organic'));
  expectLevelRows(await arrange(page, 'Symmetric'));

  // Follow the stairs off: still arranged, still clear of the stairs, and hanging level.
  const follow = panel(page).getByRole('checkbox', { name: 'Follow the stairs' });
  await expect(follow).toBeChecked();
  await follow.uncheck();
  await expect(follow).not.toBeChecked();
  const level = await arrange(page, 'Row');
  expect(Math.max(...level.map((f) => f.y)) - Math.min(...level.map((f) => f.y)), 'Row hangs level').toBeLessThan(0.2);
  await arrange(page, 'Organic');

  expect(errors).toEqual([]);
});

test('stairs rising left: turned round where they stand, nudged and typed by the first riser, still on the wall', async ({ page }) => {
  const edit = await gotoBlankWall(page);
  await setWallField(edit.getByRole('region', { name: 'Size' }), 'Width', '240');
  await stairsTile(page).click();
  const row = edit.locator('[data-added][data-selected="true"]');
  const x = row.getByRole('textbox', { name: 'Left edge, from left wall', exact: true });
  const nosings = page.locator('svg [data-type="stairs"] [data-part="nosing"]');
  const steps = Number(await row.getByRole('textbox', { name: 'Steps', exact: true }).inputValue());
  await expect(nosings).toHaveCount(steps);
  const right = parseFloat(await x.inputValue());

  // Turned to rise left, the flight covers the same stretch of wall: its first riser is where its last one was.
  await row.getByRole('combobox', { name: 'Rises' }).selectOption('left');
  await expect(x).toHaveValue(`${right + (steps - 1) * 10}"`);
  await expect(nosings).toHaveCount(steps);
  const left = parseFloat(await x.inputValue());

  // A 1" nudge moves the first riser 1": the flight does not jump a run to the left.
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(x).toHaveValue(`${left + 1}"`);
  await expect(nosings).toHaveCount(steps);

  // A typed x is the first riser's.
  await setWallField(row, 'Left edge, from left wall', '150');
  await expect(x).toHaveValue('150"');
  await expect(nosings).toHaveCount(steps);
});
