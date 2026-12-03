import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  canvasSettled,
  clearSavedWalls,
  closeEditWall,
  fileCommand,
  fileDownload,
  gotoBlankWall,
  onboardingPanel,
  openEditWall,
  openPlanner,
  pieceRects,
  showAnySizes,
  skipSetup,
} from './helpers';

/**
 * Data safety: the last edit survives a reload or a closed tab (B1), two tabs on one wall
 * never silently overwrite each other (B2), and the page's Content-Security-Policy blocks
 * nothing the app does.
 */

const LEFT = 'Left edge, from left wall';
const STALE_TEXT = 'This wall was changed in another tab. Reload to see the latest version.';

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
const layers = (page: Page): Locator => page.getByRole('region', { name: 'Layers' });
const items = (page: Page): Locator => page.locator('svg [data-kind="item"]');
const status = (page: Page): Locator => page.getByTestId('save-status');
const staleNotice = (page: Page): Locator => page.getByTestId('stale-tab-notice');
const leftField = (page: Page): Locator => inspector(page).getByRole('textbox', { name: LEFT, exact: true });

/** Adds a 16" × 20" frame from the library. It ends up selected. */
async function addFrame(page: Page): Promise<void> {
  const before = await items(page).count();
  await showAnySizes(page);
  await library(page).locator('[data-piece="frame:16x20"]').click();
  await expect(items(page)).toHaveCount(before + 1);
}

/** Types the selected piece's left edge and commits it with Enter. Returns as soon as the key is down. */
async function setLeft(page: Page, inchesFromLeft: number): Promise<void> {
  const field = leftField(page);
  await field.fill(String(inchesFromLeft));
  await field.press('Enter');
}

/** The planner as a reload leaves it: the saved wall, in planning, with its pieces drawn. */
async function planningReady(page: Page): Promise<void> {
  await expect(inspector(page)).toBeVisible();
  await canvasSettled(page);
}

async function selectFrame(page: Page, name: string): Promise<void> {
  await layers(page).getByRole('button', { name }).click();
  await expect(inspector(page).getByRole('heading', { name })).toBeVisible();
}

const leftOf = async (page: Page, index = 0): Promise<number | undefined> => (await pieceRects(page))[index]?.x;

test.describe('the last edit survives leaving the page (B1)', () => {
  test.beforeEach(async ({ page }) => {
    await clearSavedWalls(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await openPlanner(page);
    await addFrame(page);
    await setLeft(page, 10);
    await expect(status(page)).toHaveText('Saved');
  });

  for (const [wait, left] of [
    [0, 21],
    [100, 33],
    [300, 47],
  ] as const) {
    test(`an edit made ${wait} ms before a reload is still there`, async ({ page }) => {
      await setLeft(page, left);
      if (wait > 0) await page.waitForTimeout(wait);
      await page.reload();
      await planningReady(page);
      await expect(items(page)).toHaveCount(1);
      expect(await leftOf(page)).toBe(left);
      // What was recovered is really stored, not only shown: a second reload has it too.
      await expect(status(page)).toHaveText('Saved');
      await page.reload();
      await planningReady(page);
      expect(await leftOf(page)).toBe(left);
    });
  }

  test('a drag dropped just before a reload is still there', async ({ page }) => {
    const piece = items(page).first();
    const box = await piece.boundingBox();
    if (box === null) throw new Error('the frame is not drawn');
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + 20, { steps: 6 });
    await page.mouse.move(from.x + 180, from.y + 40, { steps: 6 });
    await page.mouse.up();
    const dropped = await pieceRects(page);
    expect(dropped[0]?.x).not.toBe(10);

    await page.reload();
    await planningReady(page);
    expect(await pieceRects(page)).toEqual(dropped);
  });

  test('an edit made just before the tab is closed is there when the wall is opened again', async ({ page, context }) => {
    await setLeft(page, 58);
    await page.close({ runBeforeUnload: true });

    const again = await context.newPage();
    await again.setViewportSize({ width: 1280, height: 720 });
    await again.goto('./#/');
    await planningReady(again);
    expect(await leftOf(again)).toBe(58);
    await expect(status(again)).toHaveText('Saved');
  });

  test('an edit made just before navigating away is there on coming back', async ({ page }) => {
    await setLeft(page, 64);
    await page.goto('about:blank');
    await page.goto('./#/');
    await planningReady(page);
    expect(await leftOf(page)).toBe(64);
  });

  test('the indicator never says Saved while the edit is only in the pending copy', async ({ page }) => {
    // Sample every frame, in the page, for a second across an edit and its save.
    const watching = page.evaluate(
      () =>
        new Promise<{ lies: number; sawPending: boolean; sawSaving: boolean }>((resolve) => {
          const seen = { lies: 0, sawPending: false, sawSaving: false };
          const started = performance.now();
          const tick = (): void => {
            const pending = Object.keys(localStorage).some((key) => key.startsWith('salon:pending:'));
            const text = document.querySelector('[data-testid="save-status"]')?.textContent ?? '';
            if (pending) seen.sawPending = true;
            if (text === 'Saving…') seen.sawSaving = true;
            if (pending && text === 'Saved') seen.lies++;
            if (performance.now() - started > 1500) resolve(seen);
            else requestAnimationFrame(tick);
          };
          tick();
        }),
    );
    await setLeft(page, 72);
    expect(await watching).toEqual({ lies: 0, sawPending: true, sawSaving: true });
    await expect(status(page)).toHaveText('Saved');
    // Once it is in IndexedDB the pending copy is gone.
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('salon:pending:')))).toEqual([]);
  });
});

/** Two tabs in one context on the same saved wall, which holds one frame at 10". */
async function twoTabs(context: BrowserContext, page: Page): Promise<{ a: Page; b: Page }> {
  await clearSavedWalls(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPlanner(page);
  await addFrame(page);
  await setLeft(page, 10);
  await expect(status(page)).toHaveText('Saved');

  const b = await context.newPage();
  await b.setViewportSize({ width: 1280, height: 720 });
  await b.goto('./#/');
  await planningReady(b);
  await expect(items(b)).toHaveCount(1);
  return { a: page, b };
}

test.describe('two tabs on the same wall (B2)', () => {
  test('a stale tab is told, saves nothing, and Reload shows the other tab’s work', async ({ page, context }) => {
    const { a, b } = await twoTabs(context, page);
    await expect(staleNotice(a)).toHaveCount(0);
    await expect(staleNotice(b)).toHaveCount(0);

    // Tab A adds three frames and saves.
    await addFrame(a);
    await addFrame(a);
    await addFrame(a);
    await expect(status(a)).toHaveText('Saved');

    // Tab B hears about it before its user has touched anything.
    await expect(staleNotice(b)).toBeVisible();
    await expect(staleNotice(b)).toContainText(STALE_TEXT);
    await expect(staleNotice(b).getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect(staleNotice(b).getByRole('button', { name: 'Keep my version' })).toBeVisible();
    await expect(staleNotice(a)).toHaveCount(0);

    // Editing in the stale tab is allowed, but nothing is saved and the notice stays.
    await selectFrame(b, 'Frame 1');
    await setLeft(b, 40);
    expect(await leftOf(b)).toBe(40);
    await expect(status(b)).toHaveText('Not saved');
    await b.waitForTimeout(900);
    await expect(staleNotice(b)).toBeVisible();
    await expect(status(b)).toHaveText('Not saved');

    // Tab A's work was not overwritten.
    await a.reload();
    await planningReady(a);
    await expect(items(a)).toHaveCount(4);
    expect(await leftOf(a)).toBe(10);

    // Reload in tab B: the latest version, and the notice is gone.
    await staleNotice(b).getByRole('button', { name: 'Reload' }).click();
    await planningReady(b);
    await expect(items(b)).toHaveCount(4);
    expect(await leftOf(b)).toBe(10);
    await expect(staleNotice(b)).toHaveCount(0);
    await expect(status(b)).toHaveText('Saved');
  });

  test('Keep my version overwrites after a confirmation, and the other tab is told in turn', async ({ page, context }) => {
    const { a, b } = await twoTabs(context, page);

    // The other direction: tab B changes the wall, tab A is the stale one.
    await addFrame(b);
    await expect(status(b)).toHaveText('Saved');
    await expect(staleNotice(a)).toContainText(STALE_TEXT);

    await selectFrame(a, 'Frame 1');
    await setLeft(a, 52);
    await expect(status(a)).toHaveText('Not saved');

    // Keep my version asks first; Cancel changes nothing.
    await staleNotice(a).getByRole('button', { name: 'Keep my version' }).click();
    await expect(staleNotice(a)).toContainText('Overwrite');
    await staleNotice(a).getByRole('button', { name: 'Cancel' }).click();
    await expect(staleNotice(a)).toContainText(STALE_TEXT);
    await expect(status(a)).toHaveText('Not saved');

    await staleNotice(a).getByRole('button', { name: 'Keep my version' }).click();
    await staleNotice(a).getByRole('button', { name: 'Overwrite' }).click();
    await expect(staleNotice(a)).toHaveCount(0);
    await expect(status(a)).toHaveText('Saved');

    // Tab A autosaves again afterwards.
    await setLeft(a, 54);
    await expect(status(a)).toHaveText('Saved');

    // Tab B is now the stale one, and Reload shows A's version: one frame, at 54".
    await expect(staleNotice(b)).toContainText(STALE_TEXT);
    await staleNotice(b).getByRole('button', { name: 'Reload' }).click();
    await planningReady(b);
    await expect(items(b)).toHaveCount(1);
    expect(await leftOf(b)).toBe(54);
    await expect(staleNotice(b)).toHaveCount(0);
  });

  test('without BroadcastChannel the other tab still hears, and a save is refused either way', async ({ page, context }) => {
    await context.addInitScript(() => {
      Reflect.deleteProperty(window, 'BroadcastChannel');
    });
    const { a, b } = await twoTabs(context, page);
    expect(await b.evaluate(() => 'BroadcastChannel' in window)).toBe(false);

    await addFrame(a);
    await expect(status(a)).toHaveText('Saved');
    await expect(staleNotice(b)).toContainText(STALE_TEXT);

    await selectFrame(b, 'Frame 1');
    await setLeft(b, 40);
    await b.waitForTimeout(900);
    await a.reload();
    await planningReady(a);
    await expect(items(a)).toHaveCount(2);
    expect(await leftOf(a)).toBe(10);
  });
});

test('the Content-Security-Policy blocks nothing the app does', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) violations.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`Content Security Policy violation: ${e.violatedDirective} blocked ${e.blockedURI} (${e.sourceFile ?? ''}:${e.lineNumber})`);
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  // The debug page, with a layout run in the worker.
  await clearSavedWalls(page);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  await page.getByLabel('Fixture', { exact: true }).selectOption({ label: 'Gate wall, 12 equal 8x10 frames' });
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(page.getByTestId('item')).toHaveCount(12);

  // Onboarding on the example room, both steps' worth of controls, then planning.
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoBlankWall(page);
  await skipSetup(page);

  // Edit wall.
  await openEditWall(page);
  await closeEditWall(page);

  // Pieces, the inspector, and Arrange automatically (the layout worker).
  await addFrame(page);
  await addFrame(page);
  await addFrame(page);
  await page.getByRole('banner').getByRole('button', { name: 'Arrange automatically' }).click();
  const arrange = inspector(page).getByTestId('auto-arrange');
  await arrange.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(arrange.getByTestId('layout-status')).toContainText('Arranged 3 pieces.');
  // Tooltips, the shortcuts dialog and the shopping list: the layers Radix puts over the page.
  await page.getByRole('button', { name: 'Undo' }).hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.mouse.move(0, 0);

  // Menus, a dialog, and both exports.
  const png = await fileDownload(page, 'Export image (PNG)');
  expect(png.bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  const json = await fileDownload(page, 'Export JSON');
  expect(JSON.parse(json.bytes.toString('utf8'))).toMatchObject({ schemaVersion: 4 });

  await fileCommand(page, 'Shopping list…');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A new wall: onboarding on the example room, through to choosing frames.
  await fileCommand(page, 'New wall');
  const setup = onboardingPanel(page);
  await expect(setup).toBeVisible();
  await setup.getByRole('button', { name: 'Next: choose your frames' }).click();
  await expect(setup.locator('[data-step="frames"]')).toBeVisible();

  await expect(status(page)).toHaveText('Saved');
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});
