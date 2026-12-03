/**
 * The v1 gate (docs/PLAN.md M1.15, docs/gate-v1.md): ONE journey through the planner, by
 * the UI alone, as a person would make it.
 *
 *   set up the room with a door, a switch and a vent → add 12 frames → Salon → zero red or amber
 *   collisions → reload and the wall is restored → JSON export re-imports to an identical doc.
 *
 * It runs against the local build with the rest of the suite, and against the deployed site
 * with `pnpm --filter @salon/web e2e:deployed` (playwright.deployed.config.ts). Nothing in
 * it reaches into the app: every step is a click or a key, and every check reads the page,
 * a downloaded file, or the SVG's own attributes.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, editWallPanel, fileButton, fileDownload, importJsonFile, onboardingPanel, pieceRects, screenshot, type PieceRect, showAnySizes } from './helpers';

const SX = 16;
const WALL = { w: 144, h: 96 };
const BASEBOARD = 5;
/** The wall's defaults: 3" kept clear around every wall feature, 2" between pieces. */
const CLEARANCE = 3;
const GAP = 2;

/** Twelve frames of mixed standard sizes, by their library ids. */
const FRAMES = ['16x20', '11x14', '11x14', '11x14', '8x10', '8x10', '8x10', '8x10', '6x8', '6x8', '6x8', '6x8'];

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
const saved = (page: Page): Locator => page.getByTestId('save-status');

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A drawn rect as a box in inches, +y up from the floor, from its own x / y / width / height attributes. */
async function boxOf(rect: Locator): Promise<Box> {
  return rect.evaluate(
    (el, [sx, wallH]) => {
      const n = (name: string): number => Number(el.getAttribute(name)) / (sx ?? 1);
      return { x: n('x'), y: (wallH ?? 0) - (n('y') + n('height')), w: n('width'), h: n('height') };
    },
    [SX, WALL.h],
  );
}

/** The larger of the two axis gaps between two boxes: under zero they overlap. The planner's one definition of distance. */
const separation = (a: Box, b: Box): number => Math.max(Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));

const byId = (rects: readonly PieceRect[]): Record<string, [number, number, number, number]> => Object.fromEntries(rects.map((r) => [r.id, [r.x, r.y, r.w, r.h]]));

/** A wall document with the fields an import is allowed to change taken out. */
function comparable(json: string): Record<string, unknown> {
  const doc = JSON.parse(json) as Record<string, unknown>;
  return { ...doc, id: '(id)', name: '(name)', createdAt: '(time)', updatedAt: '(time)' };
}

test('v1 gate: a room set up with a door, a switch and a vent, 12 frames, Salon, no collisions, reload, export and re-import', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await clearSavedWalls(page);
  const started = Date.now();

  // ── 1. A new wall opens in onboarding: set up the room ───────────────────────────────
  await page.goto('./#/');
  const setup = onboardingPanel(page);
  await expect(setup.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  // What opens is the example room. This wall is a plain 12' × 8' one: start from the blank wall.
  await expect(page.getByTestId('wall-size')).toHaveText('280" × 99"');
  await setup.getByRole('button', { name: 'Start from a blank wall' }).click();
  await expect(fixtures(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(0);

  // Size: 12' × 8'. Everything about the wall is in this one panel; the wall's own size is under "Size".
  const size = setup.getByRole('region', { name: 'Size' });
  await type(field(size, 'Width'), "12'");
  await type(field(size, 'Height'), "8'");
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');

  // Trim: a 5" baseboard.
  await setup.getByRole('checkbox', { name: 'Baseboard', exact: true }).check();
  await type(field(setup, 'Baseboard height'), String(BASEBOARD));
  await expect(page.locator('svg [data-trim="baseboard"]')).toHaveCount(1);

  // Wall features: a door, a single switch and a supply vent, each put where it is on the real wall.
  for (const feature of ['door', 'switch-single', 'vent-supply']) await library(page).locator(`[data-feature="${feature}"]`).click();
  await expect(fixtures(page)).toHaveCount(3);
  const row = (name: string): Locator => setup.getByRole('group', { name, exact: true });
  const place = async (name: string, left: number, bottom?: number): Promise<void> => {
    await row(name).getByRole('button', { name, exact: true }).click();
    await type(field(row(name), 'Left edge, from left wall'), String(left));
    if (bottom !== undefined) await type(field(row(name), 'Bottom edge, from floor'), String(bottom));
  };
  await place('Door', 8);
  await place('Single switch', 52, 46);
  await place('Supply vent', 110, 84);
  // The panel lists the three features.
  const listed = setup.getByRole('list', { name: 'On this wall' }).getByRole('group');
  expect(await listed.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual(['Door', 'Single switch', 'Supply vent']);

  // On to the frames, which this journey adds from the library instead: skip, and setup is over.
  await setup.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(setup.getByRole('heading', { name: 'Choose your frames' })).toBeVisible();
  await setup.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(setup).toHaveCount(0);
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);

  // ── 2. Twelve frames from the library ────────────────────────────────────────────────
  for (const [i, size] of FRAMES.entries()) {
    await showAnySizes(page);
    await library(page).locator(`[data-piece="frame:${size}"]`).click();
    await expect(items(page)).toHaveCount(i + 1);
  }
  const beforeArrange = await pieceRects(page);
  expect(beforeArrange).toHaveLength(12);
  expect(beforeArrange.map((r) => `${r.w}x${r.h}`).sort()).toEqual(FRAMES.map((s) => s).sort());
  // Added one after another they tile outward from the middle, the minimum gap apart (L2): nothing collides yet,
  // and the arrangement still has work to do, since a row and a half of frames is not a gallery wall.
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  // ── 3. Arrange automatically → Salon ─────────────────────────────────────────────────
  await page.getByRole('banner').getByRole('button', { name: 'Arrange automatically' }).click();
  const arrange = inspector(page).getByTestId('auto-arrange');
  await arrange.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Salon', exact: true }).click();
  const status = arrange.getByTestId('layout-status');
  await expect(status).toHaveAttribute('data-status', 'done');
  await expect(status).toContainText('Arranged 12 pieces.');

  // All 12 are on the wall, moved, and the same 12 frames.
  const arranged = await pieceRects(page);
  expect(arranged).toHaveLength(12);
  expect(Object.keys(byId(arranged)).sort()).toEqual(Object.keys(byId(beforeArrange)).sort());
  expect(byId(arranged)).not.toEqual(byId(beforeArrange));
  expect(arranged.map((r) => `${r.w}x${r.h}`).sort()).toEqual(beforeArrange.map((r) => `${r.w}x${r.h}`).sort());

  // Zero red or amber collisions: no mark drawn, and no piece flagged.
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
  await expect(page.locator('svg [data-kind="item"][data-collision]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Layers' }).locator('[data-collision]')).toHaveCount(0);

  // Measured, not trusted: from the drawn rectangles themselves.
  const door = await boxOf(page.locator('svg [data-type="door"] [data-part="casing"]'));
  const bodies = page.locator('svg [data-kind="fixture"][data-type="fixture"] [data-part="body"]');
  await expect(bodies).toHaveCount(2);
  const lightSwitch = await boxOf(bodies.nth(0));
  const vent = await boxOf(bodies.nth(1));
  // The wall features are where the room step put them (the door's casing stands outside its 8" opening).
  expect(door.x).toBeLessThan(8);
  expect(door.y).toBe(0);
  expect([lightSwitch.x, lightSwitch.y]).toEqual([52, 46]);
  expect([vent.x, vent.y]).toEqual([110, 84]);
  for (const piece of arranged) {
    // Inside the wall, and off the baseboard.
    expect(piece.x, `${piece.id} left`).toBeGreaterThanOrEqual(0);
    expect(piece.x + piece.w, `${piece.id} right`).toBeLessThanOrEqual(WALL.w);
    expect(piece.y, `${piece.id} bottom`).toBeGreaterThanOrEqual(BASEBOARD);
    expect(piece.y + piece.h, `${piece.id} top`).toBeLessThanOrEqual(WALL.h);
    // Outside the clearance of the door, the switch and the vent.
    expect(separation(piece, door), `${piece.id} and the door`).toBeGreaterThanOrEqual(CLEARANCE);
    expect(separation(piece, lightSwitch), `${piece.id} and the switch`).toBeGreaterThanOrEqual(CLEARANCE);
    expect(separation(piece, vent), `${piece.id} and the vent`).toBeGreaterThanOrEqual(CLEARANCE);
  }
  // And no two pieces closer than the gap.
  for (const [i, a] of arranged.entries()) {
    for (const b of arranged.slice(i + 1)) expect(separation(a, b), `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(GAP);
  }
  if (process.env.SALON_SCREENSHOTS) {
    // For the picture only: saved, and nothing selected.
    await expect(saved(page)).toHaveText('Saved');
    await page.keyboard.press('Escape');
    await screenshot(page, 'm1.15-gate.png');
  }

  // ── 4. One undo takes the whole arrangement back; redo returns it ────────────────────
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(byId(await pieceRects(page))).toEqual(byId(beforeArrange));
  await page.getByRole('button', { name: 'Redo' }).click();
  expect(byId(await pieceRects(page))).toEqual(byId(arranged));
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  // ── 5. Reload: the wall is restored ──────────────────────────────────────────────────
  await expect(saved(page)).toHaveText('Saved');
  await page.reload();
  await expect(items(page)).toHaveCount(12);
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(editWallPanel(page)).toHaveCount(0);
  await canvasSettled(page);
  expect(byId(await pieceRects(page))).toEqual(byId(arranged));
  await expect(fixtures(page)).toHaveCount(3);
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  await expect(page.locator('svg [data-trim="baseboard"]')).toHaveCount(1);
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);

  // ── 6. File → Export JSON, then File → Import JSON with that file ────────────────────
  // Said plainly, and at once, if the build under test has no File menu yet.
  await expect(fileButton(page), 'the File menu (A-28) is in the top bar').toBeVisible();
  const exported = await fileDownload(page, 'Export JSON');
  expect(exported.name).toBe('Untitled wall.salon.json');
  const exportedText = exported.bytes.toString('utf8');
  const exportedDoc = JSON.parse(exportedText) as { id: string; items: Record<string, unknown>; fixtures: Record<string, unknown> };
  expect(Object.keys(exportedDoc.items)).toHaveLength(12);
  expect(Object.keys(exportedDoc.fixtures)).toHaveLength(3);

  await importJsonFile(page, exported.name, exported.bytes);
  // The import is a new wall, opened, with the same 12 pieces in the same places.
  await expect(page.getByRole('textbox', { name: 'Wall name' })).toHaveValue('Untitled wall 2');
  await expect(items(page)).toHaveCount(12);
  await canvasSettled(page);
  expect(byId(await pieceRects(page))).toEqual(byId(arranged));
  await expect(saved(page)).toHaveText('Saved');

  // Exported again, the imported wall's document is identical to the first export but for
  // its id, its name (the original still has that one) and its timestamps.
  const reexported = (await fileDownload(page, 'Export JSON')).bytes.toString('utf8');
  const reexportedDoc = JSON.parse(reexported) as { id: string; name: string };
  expect(reexportedDoc.id).not.toBe(exportedDoc.id);
  expect(reexportedDoc.name).toBe('Untitled wall 2');
  expect(comparable(reexported)).toEqual(comparable(exportedText));

  const seconds = (Date.now() - started) / 1000;
  console.log(`v1 gate journey: ${seconds.toFixed(1)} s`);
  test.info().annotations.push({ type: 'journey', description: `${seconds.toFixed(1)} s` });
  expect(errors).toEqual([]);
});
