/**
 * Accessibility checks that a machine can make (M1.15): axe on the planner's main states,
 * and the keyboard's way round the page. Zero serious or critical violations is the bar;
 * anything axe rates lower is printed, not failed, so it is seen.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addWallFeature, clearSavedWalls, closeEditWall, editWallPanel, fileCommand, gotoBlankWall, onboardingPanel, openEditWall, openFileMenu, openPlanner, showAnySizes } from './helpers';

// Menus and dialogs fade in. With motion reduced they are at full strength at once, so axe never
// measures a colour halfway through a fade.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');

interface Finding {
  rule: string;
  impact: string;
  help: string;
  nodes: string[];
}

/** Runs every axe rule on the page as it is and fails on anything serious or critical. */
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

/** A set-up wall with a door and a switch, four frames (two of them overlapping), one selected. */
async function openPlannerWithPieces(page: Page): Promise<void> {
  await gotoBlankWall(page);
  await expect(onboardingPanel(page)).toBeVisible();
  await addWallFeature(page, 'door');
  await addWallFeature(page, 'switch-single');
  await closeEditWall(page);
  const left = page.getByRole('textbox', { name: 'Left edge, from left wall' });
  for (const [i, x] of [60, 80, 100].entries()) {
    await showAnySizes(page);
    await library(page).locator('[data-piece="frame:8x10"]').click();
    await expect(items(page)).toHaveCount(i + 1);
    await left.fill(String(x));
    await left.press('Enter');
  }
  // A fourth, left where it lands: over another, so the collision marks are on the page too.
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:11x14"]').click();
  await expect(items(page)).toHaveCount(4);
  await expect(page.locator('svg [data-collision-for]')).not.toHaveCount(0);
}

test('axe: the planner with a few pieces, one selected and two colliding', async ({ page }) => {
  await openPlannerWithPieces(page);
  await page.getByRole('radio', { name: 'Person' }).click();
  await expect(page.locator('svg [data-layer="scale-cue"]')).toHaveCount(1);
  await audit(page, 'the planner');
  // Nothing selected: the wall's summary and the full arrange panel.
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall-summary')).toBeVisible();
  await audit(page, 'the planner, nothing selected');
});

test('axe: the Library with Real frames open and the filters unfolded', async ({ page }) => {
  await gotoBlankWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('tab', { name: 'Real frames' })).toHaveAttribute('aria-selected', 'true');
  await expect(library(page).getByTestId('product-tile').first()).toBeVisible();
  await audit(page, 'the Library, Real frames');
  await library(page).getByRole('button', { name: /^Filters/ }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await filters.getByRole('group', { name: 'Finish' }).getByLabel('Black').check();
  await expect(filters.locator('[data-part="filter-count"]')).toHaveText(/^\d+ products$/);
  await audit(page, 'the Library, Real frames with the filters open');
  await page.keyboard.press('Escape');
  await expect(library(page).getByRole('button', { name: 'Filters, 1 on' })).toBeFocused();
  // Nothing found: the sentence and its button.
  await library(page).getByRole('searchbox', { name: 'Search frames' }).fill('zzzz');
  await expect(library(page).getByText('No frames match. Clear a filter or change the search.')).toBeVisible();
  await audit(page, 'the Library, Real frames with nothing found');
});

test("axe: the inspector's Product section, its other frames open", async ({ page }) => {
  await gotoBlankWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await library(page).getByRole('searchbox', { name: 'Search frames' }).fill('abel black');
  await library(page).locator('[data-product-size="cb2|abel black picture frame|black|8x10"]').click();
  const product = page.getByRole('complementary', { name: 'Inspector' }).getByRole('region', { name: 'Product' });
  await expect(product).toBeVisible();
  await audit(page, 'the Product section');
  await product.getByRole('button', { name: /^Other frames this size/ }).click();
  await expect(product.getByRole('list', { name: 'Other frames this size' })).toBeVisible();
  await audit(page, 'the Product section with other frames open');
});

test('axe: a brand-new wall in onboarding, on both of its steps', async ({ page }) => {
  // The wall a first visit really opens: the example room, with its features and its TV.
  await page.goto('./#/');
  const panel = onboardingPanel(page);
  await expect(panel.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  await audit(page, 'onboarding, the room');
  // A feature selected, so its fields are unfolded; trim switched on; and an error showing.
  await panel.getByRole('group', { name: 'Door', exact: true }).getByRole('button', { name: 'Door', exact: true }).click();
  await expect(panel.locator('[data-selected="true"]')).toHaveCount(1);
  await panel.getByRole('checkbox', { name: 'Crown', exact: true }).check();
  await panel.getByRole('region', { name: 'Size' }).getByRole('textbox', { name: 'Width', exact: true }).fill('-3');
  await panel.getByRole('region', { name: 'Size' }).getByRole('textbox', { name: 'Width', exact: true }).press('Enter');
  await expect(panel.getByRole('alert')).toBeVisible();
  await audit(page, 'onboarding, the room with a feature selected and an error');
  await panel.getByRole('region', { name: 'Size' }).getByRole('textbox', { name: 'Width', exact: true }).press('Escape');

  // The confirmation before a changed wall is replaced by a starting point.
  await panel.getByRole('button', { name: 'Start from a blank wall' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await audit(page, 'onboarding, the start-again confirmation');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await panel.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(panel.getByRole('heading', { name: 'Choose your frames' })).toBeVisible();
  await audit(page, 'onboarding, the frames, nothing chosen');
  // Real frames: one size chosen twice (its chip carries a count, which axe compares with its name), and its row in the chosen list.
  const firstSize = panel.locator('[data-product-size]').first();
  await firstSize.click();
  await firstSize.click();
  await expect(firstSize).toHaveAccessibleName(/, 2 chosen$/);
  await expect(panel.getByRole('region', { name: 'Chosen frames' })).toBeVisible();
  await audit(page, 'onboarding, the real frames, one size chosen twice');
  await panel.getByRole('tab', { name: /^Any size/ }).click();
  // Some chosen, one turned, a custom size, the other kinds unfolded, and over the cap so its message shows.
  const row = (name: string): Locator => panel.getByRole('group', { name, exact: true });
  for (const name of ['5 × 7 frame', '8 × 10 frame', '11 × 14 frame']) {
    await row(name).getByRole('textbox', { name: 'Quantity' }).fill('20');
  }
  await row('11 × 14 frame').getByRole('button', { name: 'Landscape' }).click();
  await panel.getByRole('button', { name: 'Add custom size' }).click();
  await panel.getByRole('button', { name: 'More pieces' }).click();
  await expect(panel.getByRole('group', { name: 'Round mirror', exact: true })).toBeVisible();
  await expect(panel.getByTestId('picker-problem')).toBeVisible();
  await audit(page, 'onboarding, the frames, filled in and over the cap');
});

test('axe: Edit wall opened on a wall with pieces', async ({ page }) => {
  await openPlannerWithPieces(page);
  const panel = await openEditWall(page);
  await audit(page, 'Edit wall over a planned wall, a piece selected');
  // With a wall feature selected: its row unfolded to every field.
  await panel.getByRole('group', { name: 'Single switch', exact: true }).getByRole('button', { name: 'Single switch', exact: true }).click();
  await expect(panel.locator('[data-selected="true"]')).toHaveCount(1);
  await audit(page, 'Edit wall, a wall feature selected');
});

test('axe: the File menu, its list of walls, and its dialogs', async ({ page }) => {
  await openPlannerWithPieces(page);
  const menu = await openFileMenu(page);
  await audit(page, 'the File menu');
  await menu.getByRole('menuitem', { name: 'Open recent' }).click();
  await expect(page.getByRole('menu', { name: 'Open recent' })).toBeVisible();
  await audit(page, 'File → Open recent');
  await page.keyboard.press('Escape');
  if ((await page.locator('[role="menu"][data-state="open"]').count()) > 0) await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  await fileCommand(page, 'Delete wall…');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await audit(page, 'the delete confirmation');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  const chooser = page.waitForEvent('filechooser');
  await (await openFileMenu(page)).getByRole('menuitem', { name: 'Import JSON…' }).click();
  await (await chooser).setFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"schemaVersion": 1}') });
  await expect(page.getByTestId('file-problem')).toBeVisible();
  await audit(page, 'the import error dialog');
});

test('axe: the keyboard shortcuts dialog', async ({ page }) => {
  await openPlannerWithPieces(page);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await audit(page, 'the keyboard shortcuts dialog');
});

test('axe: every step of the fill wizard, and the summary after a fill', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByTestId('fill-wall').click();
  const setup = page.getByTestId('fill-setup');
  await expect(setup).toBeVisible();
  const next = setup.getByRole('button', { name: 'Next', exact: true });
  await audit(page, 'the fill wizard, what you have');
  await next.click();
  await expect(setup.getByRole('heading', { name: 'What goes on the wall' })).toBeFocused();
  await audit(page, 'the fill wizard, what goes on the wall');
  await next.click();
  await expect(setup.getByTestId('fill-pool')).toContainText('products');
  await setup.getByRole('checkbox', { name: 'White' }).click();
  await setup.getByRole('button', { name: 'Edit filters' }).click();
  await audit(page, 'the fill wizard, frames, a second colour picked and its filters open');
  await next.click();
  await audit(page, 'the fill wizard, arrangement');
  await setup.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(inspector.getByTestId('fill-summary')).toBeVisible({ timeout: 20_000 });
  await audit(page, 'the summary after a fill');
});

test('axe: the debug page', async ({ page }) => {
  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  await audit(page, 'the debug page');
});

test('the page has its landmarks and headings', async ({ page }) => {
  await openPlannerWithPieces(page);
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(page.getByRole('main', { name: 'Canvas' })).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Library and layers' })).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(1);
  for (const name of ['Library', 'Layers', 'Inspector']) await expect(page.getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Arrange automatically', level: 3 })).toBeVisible();
  // The canvas is an image with a name that says what is on it; the pieces themselves are reached through Layers.
  await expect(page.getByRole('img', { name: /^Untitled wall: wall 144" wide by 96" high, 4 pieces, \d with a collision warning$/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Wall canvas' })).toHaveAccessibleDescription(/listed in the Layers panel/);

  // Edit wall takes the inspector's place: one landmark, its heading focused, and a heading for each block of controls.
  await openEditWall(page);
  await expect(editWallPanel(page)).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Edit wall', level: 2 })).toBeFocused();
  for (const name of ['Size', 'Trim', 'Spacing', 'Wall features']) await expect(editWallPanel(page).getByRole('heading', { name, exact: true, level: 3 })).toBeVisible();
  await closeEditWall(page);
});

test('Tab reaches every control in reading order, and each shows where focus is', async ({ page }) => {
  await openPlannerWithPieces(page);
  // Start from the top of the page.
  // Nothing selected, so the inspector shows the whole arrange panel and the wall's summary.
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall-summary')).toBeVisible();
  const file = page.getByRole('banner').getByRole('button', { name: 'File' });
  await file.focus();
  // Arrive at it by keyboard, as a keyboard user does: a focus set by script shows no ring.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(file).toBeFocused();

  /** The focused element: its accessible-ish name, the pane it is in, and whether a focus indicator is drawn. */
  const focused = (): Promise<{ name: string; pane: string; ring: boolean }> =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      // Past the last control the browser takes focus for its own chrome before coming round again.
      if (el === document.body) return { name: '(browser)', pane: 'browser', ring: true };
      const style = getComputedStyle(el);
      const pane = el.closest('header') !== null ? 'top bar' : (el.closest('aside, main')?.getAttribute('aria-label') ?? 'page');
      const labelledBy = (el.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      const label = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? (el.labels?.[0]?.textContent ?? '') : '';
      const name = el.getAttribute('aria-label') ?? (labelledBy || label.trim() || el.textContent?.trim() || el.getAttribute('title') || '');
      // A ring is a box-shadow, an outline, or (on the bordered inputs) a border that takes the ring colour.
      const ring = style.boxShadow !== 'none' || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0);
      return { name, pane, ring };
    });

  const seen: Array<{ name: string; pane: string; ring: boolean }> = [await focused()];
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press('Tab');
    const now = await focused();
    // Round the page and back at the start.
    if (now.pane === 'browser' || (now.pane === 'top bar' && now.name === 'File')) break;
    seen.push(now);
  }
  // The panes come in reading order: top bar, left pane, canvas, inspector.
  const panes = seen.map((s) => s.pane).filter((pane, i, all) => pane !== all[i - 1]);
  expect(panes).toEqual(['top bar', 'Library and layers', 'Canvas', 'Inspector']);
  // Every stop has a name and a visible focus indicator.
  expect(seen.filter((s) => s.name === '')).toEqual([]);
  expect(seen.filter((s) => !s.ring)).toEqual([]);
  // The stops that matter are all there.
  const names = seen.map((s) => s.name);
  for (const expected of ['File', 'Wall name', 'Edit wall', 'Arrange automatically', 'Undo', 'Imperial', 'Portrait', 'Wall canvas', 'Person', 'Zoom in', 'Fit wall to view', 'Salon']) {
    expect(names, expected).toContain(expected);
  }
  // Each piece's row, and its lock, in Layers.
  expect(names.filter((n) => /^Frame \d/.test(n)).length).toBeGreaterThanOrEqual(4);
  expect(names.filter((n) => /^Lock Frame \d$/.test(n))).toHaveLength(4);
});

test('animations and transitions stop for a reader who asks for reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPlannerWithPieces(page);
  const menu = await openFileMenu(page);
  const durations = await menu.evaluate((el) => {
    const style = getComputedStyle(el);
    return { animation: parseFloat(style.animationDuration), transition: parseFloat(style.transitionDuration) };
  });
  // 0.01 ms, written by the browser in seconds.
  expect(durations.animation).toBeLessThan(0.001);
  expect(durations.transition).toBeLessThan(0.001);
  const button = page.locator('button[aria-label="Undo"]');
  expect(await button.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
});
