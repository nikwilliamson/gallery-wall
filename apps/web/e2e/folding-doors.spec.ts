import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createEmptyDoc } from '../src/doc/defaults';
import { addWallFeature, openEditWall, closeEditWall, canvasSettled, clearSavedWalls, gotoBlankWall, editWallPanel, onboardingPanel, showAnySizes } from './helpers';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)) });
}

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const fixtures = (page: Page): Locator => page.locator('svg [data-kind="fixture"]');
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
const field = (scope: Locator, name: string): Locator => scope.getByRole('textbox', { name, exact: true });
/**
 * Where the selected door's details are: its row under Wall features while Edit wall is open
 * (the only state a door can be changed in), the inspector, read-only, while planning.
 * One or the other is on screen, never both.
 */
const details = (page: Page): Locator => editWallPanel(page).locator('[data-added][data-selected="true"]').or(inspector(page));
const typeControl = (page: Page): Locator => details(page).getByRole('combobox', { name: 'Type' });
const kindTag = (page: Page): Locator => details(page).locator('[data-part="kind"]');
const panels = (door: Locator): Locator => door.locator('[data-part="panel"]');

async function type(target: Locator, text: string): Promise<void> {
  await target.fill(text);
  await target.press('Enter');
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

/** A new blank wall with onboarding skipped: the plain planner. */
async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(wallRect(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
  return errors;
}

/** Adds a wall feature from the library. The list is only there while Edit wall is open: open it first. */
const addFromLibrary = (page: Page, feature: string): Promise<void> =>
  library(page).locator(`[data-feature="${feature}"]`).click();

/** Size, casing and position as the selected door's details show them. */
async function doorFields(page: Page): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of ['Left edge, from left wall', 'Width', 'Height', 'Casing']) out[name] = await field(details(page), name).inputValue();
  return out;
}

test('a single folding door from the library is 30" × 80" and drawn as two panels', async ({ page }) => {
  const errors = await openPlanner(page);
  await openEditWall(page);
  const entry = library(page).locator('[data-feature="folding-door"]');
  await expect(entry).toContainText('Single folding door');
  await expect(entry.locator('[data-part="size"]')).toHaveText('30" × 80"');
  // Straight after "Door" in the list.
  expect(
    await library(page)
      .locator('[data-feature]')
      .evaluateAll((els) => els.slice(0, 4).map((el) => el.getAttribute('data-feature'))),
  ).toEqual(['door', 'folding-door', 'double-folding-door', 'window']);

  await entry.click();
  const door = fixtures(page);
  await expect(door).toHaveCount(1);
  await expect(door).toHaveAttribute('data-type', 'door');
  await expect(door).toHaveAttribute('data-door-style', 'folding');
  await expect(panels(door)).toHaveCount(2);
  await expect(door.locator('[data-part="pull"]')).toHaveCount(1);
  await expect(door.locator('[data-part="meeting"]')).toHaveCount(0);
  await expect(door.locator('[data-part="knob"]')).toHaveCount(0);

  // The one fold is half way across the opening.
  const opening = door.locator('[data-part="opening"]');
  const fold = door.locator('[data-part="fold"]').first();
  expect(Number(await fold.getAttribute('x1'))).toBe(
    Number(await opening.getAttribute('x')) + Number(await opening.getAttribute('width')) / 2,
  );

  // Added selected, at the door placement rule's first spot: casing 4" from the corner.
  const panel = details(page);
  await expect(field(panel, 'Name')).toHaveValue('Folding door');
  await expect(kindTag(page)).toHaveText('Folding door');
  await expect(typeControl(page)).toHaveValue('folding');
  expect(await doorFields(page)).toEqual({ 'Left edge, from left wall': '6 1/4"', Width: '30"', Height: '80"', Casing: '2 1/4"' });

  // A second one is numbered and goes 4" past the first one's casing.
  await entry.click();
  await expect(fixtures(page)).toHaveCount(2);
  await expect(field(panel, 'Name')).toHaveValue('Folding door 2');
  await expect(field(panel, 'Left edge, from left wall')).toHaveValue('44 3/4"');
  expect(errors).toEqual([]);
});

test('double folding doors from the library are 60" × 80" and drawn as four panels meeting in the middle', async ({ page }) => {
  const errors = await openPlanner(page);
  await openEditWall(page);
  const entry = library(page).locator('[data-feature="double-folding-door"]');
  await expect(entry).toContainText('Double folding doors');
  await expect(entry.locator('[data-part="size"]')).toHaveText('60" × 80"');

  await entry.click();
  const door = fixtures(page);
  await expect(door).toHaveCount(1);
  await expect(door).toHaveAttribute('data-door-style', 'double-folding');
  await expect(panels(door)).toHaveCount(4);
  await expect(door.locator('[data-part="pull"]')).toHaveCount(2);

  // Folds at a quarter and three quarters, and a heavier line where the pairs meet.
  const opening = door.locator('[data-part="opening"]');
  const x = Number(await opening.getAttribute('x'));
  const w = Number(await opening.getAttribute('width'));
  const xs = async (part: string): Promise<number[]> =>
    door.locator(`[data-part="${part}"]`).evaluateAll((els) => [...new Set(els.map((el) => Number(el.getAttribute('x1'))))]);
  expect(await xs('fold')).toEqual([x + w / 4, x + (3 * w) / 4]);
  expect(await xs('meeting')).toEqual([x + w / 2]);
  const weight = (part: string): Promise<number> =>
    door.locator(`[data-part="${part}"]`).first().evaluate((el) => Number(el.getAttribute('stroke-width')));
  expect(await weight('meeting')).toBeGreaterThan(await weight('fold'));

  await expect(field(details(page), 'Name')).toHaveValue('Folding doors');
  await expect(kindTag(page)).toHaveText('Folding doors');
  await expect(typeControl(page)).toHaveValue('double-folding');
  expect(await doorFields(page)).toEqual({ 'Left edge, from left wall': '6 1/4"', Width: '60"', Height: '80"', Casing: '2 1/4"' });
  expect(errors).toEqual([]);
});

test('onboarding’s room step offers both folding doors after the door', async ({ page }) => {
  // A new wall opens in onboarding, on the step where wall features are added: no steps to click through.
  const w = await gotoBlankWall(page);
  await expect(w.getByRole('heading', { name: 'Set up your room' })).toBeVisible();
  // The add list is the library's "Wall features", there while the wall is open for editing.
  const entries = library(page).getByRole('list', { name: 'Wall features' }).locator('[data-feature] > span:first-child');
  expect((await entries.allTextContents()).slice(0, 4)).toEqual(['Door', 'Single folding door', 'Double folding doors', 'Window']);

  await addFromLibrary(page, 'folding-door');
  await addFromLibrary(page, 'double-folding-door');
  await expect(fixtures(page)).toHaveCount(2);
  // The one just added is selected and shows every field, the Type control included.
  const single = w.getByRole('group', { name: 'Folding door', exact: true });
  const double = w.getByRole('group', { name: 'Folding doors', exact: true });
  await expect(field(double, 'Left edge, from left wall')).toHaveValue('44 3/4"');
  await expect(double.getByRole('combobox', { name: 'Type' })).toHaveValue('double-folding');
  await expect(single.getByRole('textbox')).toHaveCount(0);
  await single.getByRole('button', { name: 'Folding door', exact: true }).click();
  await expect(field(single, 'Left edge, from left wall')).toHaveValue('6 1/4"');
  await expect(w.getByRole('combobox', { name: 'Type' })).toHaveValue('folding');
  // Both are listed, by name and kind.
  await expect(w.getByRole('list', { name: 'On this wall' }).locator('[data-part="kind"]')).toHaveText(['Folding door', 'Folding doors']);
});

test('changing a hinged door to folding keeps its size and position, and one undo restores it', async ({ page }) => {
  const errors = await openPlanner(page);
  await openEditWall(page);
  await addFromLibrary(page, 'door');
  const door = fixtures(page);
  const opening = door.locator('[data-part="opening"]');
  await expect(door).toHaveAttribute('data-door-style', 'hinged');
  await expect(kindTag(page)).toHaveText('Door');
  await expect(typeControl(page)).toHaveValue('hinged');
  await expect(typeControl(page).getByRole('option')).toHaveText(['Hinged', 'Folding', 'Double folding']);
  await expect(door.locator('[data-part="knob"]')).toHaveCount(1);
  await expect(panels(door)).toHaveCount(0);

  await type(field(details(page), 'Left edge, from left wall'), '20');
  const before = { fields: await doorFields(page), box: await box(opening), casing: await box(door.locator('[data-part="casing"]')) };
  expect(before.fields).toEqual({ 'Left edge, from left wall': '20"', Width: '36"', Height: '80"', Casing: '3 1/2"' });

  await typeControl(page).selectOption('folding');
  await expect(door).toHaveAttribute('data-door-style', 'folding');
  await expect(panels(door)).toHaveCount(2);
  await expect(door.locator('[data-part="knob"]')).toHaveCount(0);
  await expect(kindTag(page)).toHaveText('Folding door');
  // Its name is the user's to change; only the type tag follows the style.
  await expect(field(details(page), 'Name')).toHaveValue('Door');
  expect(await doorFields(page)).toEqual(before.fields);
  expect(await box(opening)).toEqual(before.box);
  expect(await box(door.locator('[data-part="casing"]'))).toEqual(before.casing);

  await typeControl(page).selectOption('double-folding');
  await expect(panels(door)).toHaveCount(4);
  await expect(kindTag(page)).toHaveText('Folding doors');
  expect(await doorFields(page)).toEqual(before.fields);
  expect(await box(opening)).toEqual(before.box);

  // Each change was one step: one undo is folding again, a second is the hinged door, still at 20".
  await undo(page).click();
  await expect(door).toHaveAttribute('data-door-style', 'folding');
  await undo(page).click();
  await expect(door).toHaveAttribute('data-door-style', 'hinged');
  await expect(door.locator('[data-part="knob"]')).toHaveCount(1);
  await expect(panels(door)).toHaveCount(0);
  await expect(typeControl(page)).toHaveValue('hinged');
  expect(await doorFields(page)).toEqual(before.fields);
  expect(await box(opening)).toEqual(before.box);
  expect(errors).toEqual([]);
});

test('a frame inside a folding door’s clearance is amber and one overlapping it is red, as for a hinged door', async ({ page }) => {
  await openPlanner(page);
  await addWallFeature(page, 'folding-door');
  // Opening at 6 1/4", 30" wide, 2 1/4" casing: the casing ends 38 1/2" along and 82 1/4" up.
  await expect(field(inspector(page), 'Left edge, from left wall')).toHaveValue('6 1/4"');
  await expect(inspector(page).getByText('Gallery pieces keep clear of this, casing included.')).toBeVisible();
  await expect(page.locator('svg [data-halo-for]')).toHaveCount(1);

  const panel = inspector(page);
  const frame = items(page).first();
  const collisions = panel.getByRole('list', { name: 'Collisions' });
  await library(page).getByRole('radio', { name: 'Landscape' }).click();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:6x8"]').click();
  await expect(items(page)).toHaveCount(1);

  // 4" from the casing is clear of the 3" clearance.
  await type(field(panel, 'Left edge, from left wall'), '42.5');
  await type(field(panel, 'Bottom edge, from floor'), '40');
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(collisions).toHaveCount(0);

  // 2" from it is too close; on it is an overlap.
  await type(field(panel, 'Left edge, from left wall'), '40.5');
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await expect(collisions).toHaveText('Closer than 3" to Folding door');
  await type(field(panel, 'Left edge, from left wall'), '36');
  await expect(frame).toHaveAttribute('data-collision', 'red');
  await expect(collisions).toHaveText('Overlaps Folding door');

  // Above it: 2" over the casing is amber, 4" over is clear.
  await type(field(panel, 'Left edge, from left wall'), '18');
  await type(field(panel, 'Bottom edge, from floor'), '84.25');
  await expect(frame).toHaveAttribute('data-collision', 'amber');
  await type(field(panel, 'Bottom edge, from floor'), '86.25');
  await expect(frame).not.toHaveAttribute('data-collision');
  await expect(page.locator('svg [data-collision-for]')).toHaveCount(0);
});

test('a folding door keeps its style across a reload', async ({ page }) => {
  const errors = await openPlanner(page);
  await openEditWall(page);
  await addFromLibrary(page, 'door');
  await addFromLibrary(page, 'folding-door');
  await addFromLibrary(page, 'door');
  await typeControl(page).selectOption('double-folding');
  const styles = (): Promise<Array<string | null>> =>
    fixtures(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-door-style')));
  expect(await styles()).toEqual(['hinged', 'folding', 'double-folding']);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await expect(fixtures(page)).toHaveCount(3);
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(onboardingPanel(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await styles()).toEqual(['hinged', 'folding', 'double-folding']);
  await expect(panels(fixtures(page).nth(1))).toHaveCount(2);
  await expect(panels(fixtures(page).nth(2))).toHaveCount(4);

  // Planning after the reload: the inspector still says what it is, read-only.
  await fixtures(page).nth(2).locator('[data-part="opening"]').click({ position: { x: 6, y: 6 } });
  await expect(typeControl(page)).toHaveValue('double-folding');
  await expect(typeControl(page)).toBeDisabled();
  await expect(kindTag(page)).toHaveText('Folding doors');
  expect(errors).toEqual([]);
});

test('a wall saved before doors had a style still loads, with a hinged door', async ({ page }) => {
  // Exactly what an older build wrote: a door record with no `style` field at all.
  const saved = {
    ...createEmptyDoc({ name: 'Saved last year', now: '2026-01-05T10:00:00.000Z' }),
    fixtures: {
      old: { type: 'door', id: 'old', label: 'Hall door', x: 320, width: 512, height: 1280, casingWidth: 56 },
    },
  };
  expect(JSON.stringify(saved.fixtures)).not.toContain('style');

  // Still on the debug route from beforeEach, which never opens IndexedDB.
  await page.evaluate(
    (doc) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('salon');
        open.onupgradeneeded = () => open.result.createObjectStore('docs');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('docs', 'readwrite');
          tx.objectStore('docs').put(doc, doc.id);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('put failed'));
        };
      }),
    saved,
  );

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./#/');
  await expect(wallRect(page)).toBeVisible();
  // Loaded, not replaced by a fresh wall: no notice, no onboarding, and the door is there.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(editWallPanel(page)).toHaveCount(0);
  await expect(onboardingPanel(page)).toHaveCount(0);
  const door = fixtures(page);
  await expect(door).toHaveCount(1);
  await expect(door).toHaveAttribute('data-door-style', 'hinged');
  await expect(door.locator('[data-part="knob"]')).toHaveCount(1);
  await expect(panels(door)).toHaveCount(0);

  await door.locator('[data-part="opening"]').click({ position: { x: 6, y: 6 } });
  await expect(inspector(page).getByRole('heading', { name: 'Hall door' })).toBeVisible();
  await expect(kindTag(page)).toHaveText('Door');
  await expect(typeControl(page)).toHaveValue('hinged');
  expect(await doorFields(page)).toEqual({ 'Left edge, from left wall': '20"', Width: '32"', Height: '80"', Casing: '3 1/2"' });
  expect(errors).toEqual([]);
});

test('hinged, folding and double folding doors are told apart on one wall', async ({ page }) => {
  const errors = await openPlanner(page);
  const wall16 = await openEditWall(page);
  await type(field(wall16, 'Width'), "16'");
  await expect(page.getByTestId('wall-size')).toHaveText('192" × 96"');
  await canvasSettled(page);

  await addFromLibrary(page, 'door');
  await addFromLibrary(page, 'folding-door');
  await addFromLibrary(page, 'double-folding-door');
  // Spread across the wall: the hinged door stays put at 7 1/2".
  await fixtures(page).nth(1).locator('[data-part="opening"]').click({ position: { x: 6, y: 6 } });
  await type(field(details(page), 'Left edge, from left wall'), '66');
  await fixtures(page).nth(2).locator('[data-part="opening"]').click({ position: { x: 6, y: 6 } });
  await type(field(details(page), 'Left edge, from left wall'), '118');
  await closeEditWall(page);

  // Nothing selected, so the picture is of the wall alone.
  const wall = await box(wallRect(page));
  await page.mouse.click(wall.x + wall.width / 2, wall.y + 12);
  await expect(page.locator('svg [data-selection-for]')).toHaveCount(0);

  const [hinged, folding, double] = [fixtures(page).nth(0), fixtures(page).nth(1), fixtures(page).nth(2)];
  await expect(panels(hinged)).toHaveCount(0);
  await expect(panels(folding)).toHaveCount(2);
  await expect(panels(double)).toHaveCount(4);
  // At fit-to-view every folding panel is wide enough for its recessed-panel outlines: an upper and a lower each.
  await expect(folding.locator('[data-part="panel-inset"]')).toHaveCount(4);
  await expect(double.locator('[data-part="panel-inset"]')).toHaveCount(8);
  // All three are subdued alike, and all three carry their name.
  expect(new Set(await fixtures(page).evaluateAll((els) => els.map((el) => el.getAttribute('opacity')))).size).toBe(1);
  await expect(fixtures(page).locator('[data-part="label"]')).toHaveText(['Door', 'Folding door', 'Folding doors']);

  await screenshot(page, 'folding-doors.png');
  expect(errors).toEqual([]);
});
