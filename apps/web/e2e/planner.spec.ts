import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasSettled, closeEditWall, editWallPanel, gotoBlankWall, openEditWall } from './helpers';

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

async function openPlanner(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await gotoBlankWall(page);
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible();
  await expect(wallRect(page)).toBeVisible();
  // A brand-new wall opens in onboarding (see onboarding.spec.ts). These tests are about the planner behind it, on a blank 12' × 8' wall.
  await page.getByRole('button', { name: 'Skip setup' }).click();
  // The pane widens when onboarding goes; wait for the wall to be re-fitted before measuring it.
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  await canvasSettled(page);
  return errors;
}

const wallRect = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');
// The wall's size is typed in the Edit wall panel (`openEditWall`); the planning inspector only shows it.
const widthField = (page: Page): Locator => editWallPanel(page).getByRole('textbox', { name: 'Width', exact: true });
const heightField = (page: Page): Locator => editWallPanel(page).getByRole('textbox', { name: 'Height', exact: true });
const summary = (page: Page): Locator => page.getByTestId('wall-summary');

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('element has no bounding box');
  return b;
}

async function aspect(page: Page): Promise<number> {
  const b = await box(wallRect(page));
  return b.width / b.height;
}

async function setWidth(page: Page, text: string): Promise<void> {
  await widthField(page).fill(text);
  await widthField(page).press('Enter');
}

test('shows three panes and the wall drawn to scale', async ({ page }) => {
  const errors = await openPlanner(page);

  await expect(page.getByRole('complementary', { name: 'Library and layers' })).toBeVisible();
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Layers' })).toBeVisible();
  // With nothing selected the inspector shows the wall at a glance; its settings are in Edit wall.
  await expect(summary(page).getByRole('heading', { name: 'Wall' })).toBeVisible();
  await expect(summary(page).locator('[data-part="size"]')).toHaveText('144" × 96"');

  // The blank wall is 144" x 96".
  expect(await aspect(page)).toBeCloseTo(144 / 96, 2);
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  await openEditWall(page);
  await expect(widthField(page)).toHaveValue('144"');
  await expect(heightField(page)).toHaveValue('96"');
  await closeEditWall(page);
  await expect(page.getByTestId('zoom-level')).toHaveText('100%');

  // Layers are in PRD order, back to front, and the wall takes its colour as an attribute.
  const layers = await page.locator('svg [data-layer]').evaluateAll((els) => els.map((el) => el.getAttribute('data-layer')));
  expect(layers).toEqual(['room', 'wall', 'trim', 'fixtures', 'areas', 'centerline', 'items', 'guides']);
  await expect(wallRect(page)).toHaveAttribute('fill', '#f4f1ea');
  await expect(page.locator('svg [data-guide="centerline"]')).toHaveCount(1);

  // The wall fits inside the canvas pane.
  const pane = await box(page.getByTestId('canvas'));
  const wall = await box(wallRect(page));
  expect(wall.x).toBeGreaterThan(pane.x);
  expect(wall.y).toBeGreaterThan(pane.y);
  expect(wall.x + wall.width).toBeLessThan(pane.x + pane.width);
  expect(wall.y + wall.height).toBeLessThan(pane.y + pane.height);
  expect(errors).toEqual([]);
});

test('an edited wall width is drawn, saved and restored after a reload', async ({ page }) => {
  const errors = await openPlanner(page);

  await openEditWall(page);
  await setWidth(page, "10'");
  await expect(widthField(page)).toHaveValue('120"');
  await expect(page.getByTestId('wall-size')).toHaveText('120" × 96"');
  await expect.poll(() => aspect(page)).toBeCloseTo(120 / 96, 2);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  // A reload opens the wall in planning: the summary has the new size, and so does Edit wall.
  await page.reload();
  await expect(wallRect(page)).toBeVisible();
  await expect(summary(page).locator('[data-part="size"]')).toHaveText('120" × 96"');
  await canvasSettled(page);
  expect(await aspect(page)).toBeCloseTo(120 / 96, 2);
  await openEditWall(page);
  await expect(widthField(page)).toHaveValue('120"');
  await expect(heightField(page)).toHaveValue('96"');
  // Loading is not an undoable step.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('undo restores the previous width and redo reapplies it', async ({ page }) => {
  await openPlanner(page);
  const undo = page.getByRole('button', { name: 'Undo' });
  const redo = page.getByRole('button', { name: 'Redo' });
  await expect(undo).toBeDisabled();

  // Opening Edit wall is not an undo step.
  await openEditWall(page);
  await expect(undo).toBeDisabled();
  await setWidth(page, "10'");
  await expect(widthField(page)).toHaveValue('120"');

  await undo.click();
  await expect(widthField(page)).toHaveValue('144"');
  await expect.poll(() => aspect(page)).toBeCloseTo(144 / 96, 2);
  await expect(undo).toBeDisabled();

  await redo.click();
  await expect(widthField(page)).toHaveValue('120"');
  await expect(redo).toBeDisabled();

  // The same from the keyboard, with focus still in the (committed) width field.
  await widthField(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(widthField(page)).toHaveValue('144"');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(widthField(page)).toHaveValue('120"');
});

test('switching to metric reformats every readout in millimetres', async ({ page }) => {
  await openPlanner(page);
  await expect(page.getByRole('radio', { name: 'Imperial' })).toBeChecked();

  await page.getByRole('radio', { name: 'Metric', exact: true }).click();
  await expect(summary(page).locator('[data-part="size"]')).toHaveText('3658 mm × 2438 mm');
  await expect(summary(page).locator('[data-part="centerline"]')).toHaveText('1473 mm');
  await openEditWall(page);
  await expect(widthField(page)).toHaveValue('3658 mm');
  await expect(heightField(page)).toHaveValue('2438 mm');
  await expect(page.getByTestId('wall-size')).toHaveText('3658 mm × 2438 mm');
  await expect(page.getByRole('img', { name: /wall 3658 mm wide by 2438 mm high/ })).toBeVisible();

  // A bare number is now millimetres, and the stored value is what comes back (A-5).
  await setWidth(page, '3000');
  await expect(widthField(page)).toHaveValue('3000 mm');

  // The unit is part of the doc: it survives a reload.
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Metric', exact: true })).toBeChecked();
  await expect(summary(page).locator('[data-part="size"]')).toHaveText('3000 mm × 2438 mm');
  await openEditWall(page);
  await expect(widthField(page)).toHaveValue('3000 mm');
});

test('a width that is not positive is rejected with a message and the wall is unchanged', async ({ page }) => {
  await openPlanner(page);
  await openEditWall(page);

  for (const bad of ['0', '-20', 'wide']) {
    await setWidth(page, bad);
    await expect(editWallPanel(page).getByRole('alert')).toBeVisible();
    await expect(widthField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  }
  await setWidth(page, '0');
  await expect(editWallPanel(page).getByRole('alert')).toHaveText(
    'Enter a size greater than zero',
  );
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // Escape throws the draft away.
  await widthField(page).press('Escape');
  await expect(widthField(page)).toHaveValue('144"');
  await expect(editWallPanel(page).getByRole('alert')).toHaveCount(0);
});

test('the wall name is edited in place and undone as one step', async ({ page }) => {
  await openPlanner(page);
  const name = page.getByRole('textbox', { name: 'Wall name' });
  await expect(name).toHaveValue('Untitled wall');

  await name.fill('Hallway');
  await name.press('Enter');
  await expect(name).toHaveValue('Hallway');
  await expect(page.getByRole('img', { name: /^Hallway: wall/ })).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(name).toHaveValue('Untitled wall');
});

test('the wheel zooms about the cursor, space-drag pans, and Fit resets', async ({ page }) => {
  await openPlanner(page);
  const zoom = page.getByTestId('zoom-level');
  const before = await box(wallRect(page));

  // Zoom in with the cursor on the wall's top-left corner: the corner stays put.
  await page.mouse.move(before.x, before.y);
  await page.mouse.wheel(0, -300);
  await expect(zoom).not.toHaveText('100%');
  const zoomed = await box(wallRect(page));
  expect(zoomed.width).toBeGreaterThan(before.width * 1.2);
  expect(zoomed.x).toBeCloseTo(before.x, 0);
  expect(zoomed.y).toBeCloseTo(before.y, 0);
  expect(zoomed.width / zoomed.height).toBeCloseTo(144 / 96, 2);

  // Space + drag moves the wall with the pointer.
  await page.getByTestId('canvas').focus();
  await page.keyboard.down('Space');
  await page.mouse.move(before.x + 200, before.y + 200);
  await page.mouse.down();
  await page.mouse.move(before.x + 260, before.y + 170, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const panned = await box(wallRect(page));
  expect(panned.x).toBeCloseTo(zoomed.x + 60, 0);
  expect(panned.y).toBeCloseTo(zoomed.y - 30, 0);
  expect(panned.width).toBeCloseTo(zoomed.width, 0);

  // Middle-button drag pans too.
  await page.mouse.move(before.x + 200, before.y + 200);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(before.x + 180, before.y + 240, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  const pannedAgain = await box(wallRect(page));
  expect(pannedAgain.x).toBeCloseTo(panned.x - 20, 0);
  expect(pannedAgain.y).toBeCloseTo(panned.y + 40, 0);

  await page.getByRole('button', { name: 'Fit wall to view' }).click();
  await expect(zoom).toHaveText('100%');
  const fitted = await box(wallRect(page));
  expect(fitted.x).toBeCloseTo(before.x, 0);
  expect(fitted.width).toBeCloseTo(before.width, 0);

  // The zoom buttons are the keyboard route.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom).toHaveText('125%');
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(zoom).toHaveText('100%');
});

test('the wall is re-fitted when the window is resized', async ({ page }) => {
  await openPlanner(page);
  const before = await box(wallRect(page));
  await page.setViewportSize({ width: 1100, height: 600 });
  await expect.poll(async () => (await box(wallRect(page))).width).toBeLessThan(before.width);
  await expect(page.getByTestId('zoom-level')).toHaveText('100%');
  expect(await aspect(page)).toBeCloseTo(144 / 96, 2);
});

test('a damaged saved wall shows a dismissible notice and a fresh wall', async ({ page }) => {
  // Still on the debug route from beforeEach: plant a record the schema will reject.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('salon');
        open.onupgradeneeded = () => open.result.createObjectStore('docs');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('docs', 'readwrite');
          tx.objectStore('docs').put({ name: 'Broken', updatedAt: '2026-11-30T00:00:00.000Z', schemaVersion: 1 }, 'broken');
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('put failed'));
        };
      }),
  );

  await openPlanner(page);
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('could not be opened, so a new wall was started');
  await expect(page.getByTestId('wall-size')).toHaveText('144" × 96"');
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The fresh wall is now the most recent, so the next load is clean.
  await page.reload();
  await expect(wallRect(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the debug test bench is still at #/debug, and the share route shows the planner', async ({ page }) => {
  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  await expect(page.getByRole('main', { name: 'Canvas' })).toHaveCount(0);

  await page.goto('./#/s/reserved');
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toHaveCount(0);

  await page.goto('./#/no-such-route');
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible();
});
