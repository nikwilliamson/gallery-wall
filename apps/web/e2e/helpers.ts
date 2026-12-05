import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Waits until the wall has been fitted to the canvas pane as it is now.
 *
 * The pane changes width when Edit wall or onboarding closes (their column is wider than
 * the inspector's), and the canvas only hears about that from its ResizeObserver, a frame
 * later. A test that measures the wall straight after "Skip setup" can catch the frame in
 * between, with the wall still fitted to the old pane, and then click or scroll at a point
 * that is no longer where it measured. The `<svg>` is sized from the measured pane, so the
 * fit has caught up exactly when the two agree.
 */
export async function canvasSettled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.getByTestId('canvas').evaluate((el) => {
        const svg = el.querySelector('svg');
        return (
          svg !== null &&
          Number(svg.getAttribute('width')) === el.clientWidth &&
          Number(svg.getAttribute('height')) === el.clientHeight
        );
      }),
    )
    .toBe(true);
}

/**
 * Deletes every IndexedDB database, so a test starts with no saved walls. Go to the debug
 * route first: it never opens IndexedDB, so nothing blocks the delete.
 */
export async function clearSavedWalls(page: Page): Promise<void> {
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
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/** Presses the primary button at `from` and moves to `to` in steps, leaving the button down. */
export async function pressAndDrag(page: Page, from: ScreenPoint, to: ScreenPoint): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
}

export interface SeedFrame {
  /** Inches: the left and bottom edges from the wall's corner, then the size. */
  x: number;
  y: number;
  w: number;
  h: number;
  locked?: boolean;
}

/** Where `seedWall` puts the fixtures the wall already has, by kind, in inches. Others stay where they are. */
export interface SeedFixtures {
  /** A door's left edge of the opening. */
  doorX?: number;
  /** Left and bottom of each small fixture, by its preset id. */
  presets?: Record<string, { x: number; y: number }>;
}

/**
 * Rewrites the one saved wall in IndexedDB: its gallery pieces become `frames` (copies of the
 * piece it has, so every field the app expects is there; ids `seed-1`, `seed-2`…, back to
 * front) and its fixtures move to the given positions. The wall must already hold one frame
 * and be saved. Reload the page afterwards to open the result. This is how a test gets a
 * dozen pieces without a dozen trips through the library.
 */
export async function seedWall(page: Page, frames: readonly SeedFrame[], fixtures: SeedFixtures = {}): Promise<void> {
  await page.evaluate(
    ({ frames, fixtures }) =>
      new Promise<void>((resolve, reject) => {
        const sx = 16;
        const open = indexedDB.open('salon');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('docs', 'readwrite');
          const store = tx.objectStore('docs');
          const all = store.getAll();
          all.onsuccess = () => {
            const doc = all.result[0];
            const template = Object.values(doc.items)[0] as Record<string, unknown> | undefined;
            if (template === undefined) return reject(new Error('seedWall needs a wall with one frame on it'));
            doc.items = {};
            doc.itemOrder = [];
            frames.forEach((f, i) => {
              const id = `seed-${i + 1}`;
              doc.items[id] = {
                ...template,
                id,
                label: `Frame ${i + 1}`,
                rect: { x: f.x * sx, y: f.y * sx, w: f.w * sx, h: f.h * sx },
                locked: f.locked === true,
                // A thin moulding and no mat, so a frame of any size has an opening.
                frameWidth: sx / 2,
                mat: null,
                sizePreset: null,
              };
              doc.itemOrder.push(id);
            });
            for (const fixture of Object.values(doc.fixtures) as Array<{ type: string; x: number; preset?: string; rect?: { x: number; y: number } }>) {
              if (fixture.type === 'door' && fixtures.doorX !== undefined) fixture.x = fixtures.doorX * sx;
              const at = fixture.preset === undefined ? undefined : fixtures.presets?.[fixture.preset];
              if (fixture.rect !== undefined && at !== undefined) {
                fixture.rect.x = at.x * sx;
                fixture.rect.y = at.y * sx;
              }
            }
            store.put(doc, doc.id);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('put failed'));
        };
      }),
    { frames: [...frames], fixtures },
  );
}

/** The Edit wall panel, which has the inspector's place while the wall is being edited: every wall control in one column. */
export const editWallPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'Edit wall' });

/** The onboarding panel, which a wall made in this visit opens in: "Set up your room", then "Choose your frames". */
export const onboardingPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'New wall' });

/** The top bar's "Edit wall" button. Scoped to the top bar, so it is never the inspector's own "Edit wall". */
export const editWallButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: 'Edit wall', exact: true });

/** The wall's surface as drawn: its `width` and `height` attributes are the wall's size in sixteenths of an inch. */
const wallSurface = (page: Page): Locator => page.locator('svg [data-layer="wall"] [data-part="surface"]');

/**
 * With onboarding's first step showing: switches the new wall from the example room to the
 * blank 12' × 8' wall, by the panel's own "Start from a blank wall" button, and waits for
 * the wall to be redrawn and re-fitted. Onboarding stays open, on its first step, where wall
 * features can be added. Nothing has been changed yet, so there is no confirmation.
 *
 * This is how the specs written for a 144" × 96" wall get one: through the UI, the way a
 * person would, with no switch in the app for tests.
 */
export async function startFromBlankWall(page: Page): Promise<Locator> {
  const panel = onboardingPanel(page);
  await expect(panel).toBeVisible();
  const blank = panel.getByRole('button', { name: 'Start from a blank wall' });
  await blank.click();
  await expect(blank).toHaveAttribute('aria-pressed', 'true');
  await expect(wallSurface(page)).toHaveAttribute('width', String(144 * 16));
  await expect(wallSurface(page)).toHaveAttribute('height', String(96 * 16));
  await canvasSettled(page);
  return panel;
}

/**
 * Opens the planner on a brand-new wall (the test starts with no saved walls) and makes it
 * the blank 12' × 8' wall. Onboarding is left open on its first step: call `skipSetup`, or
 * click "Skip setup", to go on to planning.
 */
export async function gotoBlankWall(page: Page): Promise<Locator> {
  await page.goto('./#/');
  return startFromBlankWall(page);
}

/**
 * Opens the Library's "Other pieces" tab, where the standard frame sizes are
 * (`[data-piece="frame:…"]`, the "Frame sizes" list) with the canvases, mirrors and the rest,
 * unless it is open already. "Real frames" is the tab a page opens on, and the tab is
 * remembered until the page is reloaded (Edit wall opens "Other pieces" by itself).
 * Named for what the specs use it for: reaching the standard, any-size frames.
 */
export async function showAnySizes(page: Page): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Library' }).getByRole('tab', { name: 'Other pieces', exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Leaves onboarding for planning by "Skip setup" (step 1) or "Skip" (step 2). Does nothing if onboarding is not open. */
export async function skipSetup(page: Page): Promise<void> {
  const panel = onboardingPanel(page);
  if ((await panel.count()) === 0) return;
  await panel.getByRole('button', { name: /^(Skip setup|Skip)$/ }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  await canvasSettled(page);
}

/**
 * A brand-new wall, in planning: the blank 12' × 8' wall, with onboarding skipped. What
 * most specs start from. `wall: 'example'` keeps the example room a new wall really starts as.
 */
export async function openPlanner(page: Page, options: { wall?: 'blank' | 'example' } = {}): Promise<void> {
  await page.goto('./#/');
  if (options.wall === 'example') await expect(onboardingPanel(page)).toBeVisible();
  else await startFromBlankWall(page);
  await skipSetup(page);
}

/**
 * Opens the wall for editing, the only state in which wall features (doors, windows,
 * switches, vents…) can be added, moved, edited or removed, and returns the panel that holds
 * the wall's controls: Edit wall, opened from the top bar if it is not open already, or
 * onboarding's first step if that is what is showing. The canvas is a little narrower beside
 * the panel: this waits for the wall to be re-fitted.
 */
export async function openEditWall(page: Page): Promise<Locator> {
  const onboarding = onboardingPanel(page);
  if ((await onboarding.locator('[data-step="room"]').count()) > 0) {
    await canvasSettled(page);
    return onboarding;
  }
  const panel = editWallPanel(page);
  if ((await panel.count()) === 0) await editWallButton(page).click();
  await expect(panel).toBeVisible();
  await canvasSettled(page);
  return panel;
}

/** Closes Edit wall by its Done button, or leaves onboarding by its skip button. Does nothing if neither is open. */
export async function closeEditWall(page: Page): Promise<void> {
  if ((await onboardingPanel(page).count()) > 0) return skipSetup(page);
  const panel = editWallPanel(page);
  if ((await panel.count()) === 0) return;
  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  await canvasSettled(page);
}

/**
 * Adds a wall feature by its library id (`door`, `switch-single`, `vent-return`…): opens
 * Edit wall if the wall is not open for editing, clicks the entry under "Wall features" in
 * the library, and closes again if it was this call that opened. The new feature is selected.
 * Called while Edit wall (or onboarding's first step) is already open, it stays open.
 */
export async function addWallFeature(page: Page, feature: string): Promise<void> {
  const opened = (await editWallPanel(page).count()) === 0 && (await onboardingPanel(page).locator('[data-step="room"]').count()) === 0;
  if (opened) await openEditWall(page);
  const fixtures = page.locator('svg [data-kind="fixture"]');
  const before = await fixtures.count();
  await page.getByRole('region', { name: 'Library' }).locator(`[data-feature="${feature}"]`).click();
  await expect(fixtures).toHaveCount(before + 1);
  if (opened) await closeEditWall(page);
}

/** Types into one of the Edit wall panel's length fields (by its exact label) and commits it with Enter. */
export async function setWallField(panel: Locator, name: string, value: string): Promise<void> {
  const field = panel.getByRole('textbox', { name, exact: true });
  await field.fill(value);
  await field.press('Enter');
}

/** Set SALON_SCREENSHOTS=1 to refresh the pictures in docs/screenshots while the tests run. */
export async function screenshot(page: Page, name: string): Promise<void> {
  if (!process.env.SALON_SCREENSHOTS) return;
  const { fileURLToPath } = await import('node:url');
  // Fades are run to their end first, so a menu that has just opened is in the picture at full strength.
  await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/screenshots/${name}`, import.meta.url)), animations: 'disabled' });
}

/** The top bar's File button. */
export const fileButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: 'File', exact: true });

/** Opens the File menu and returns it. */
export async function openFileMenu(page: Page): Promise<Locator> {
  // A menu that was just used takes a moment to fade out, and a press on File during the fade is taken as closing it.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await fileButton(page).click();
  const menu = page.getByRole('menu', { name: 'File' });
  await expect(menu).toBeVisible();
  return menu;
}

/** Picks a command from the File menu by its exact name, and waits for the menu to go. */
export async function fileCommand(page: Page, name: string): Promise<void> {
  const menu = await openFileMenu(page);
  await menu.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Opens File → Open recent and returns the list of saved walls (a submenu of radio items; the open wall is the checked one). */
export async function openRecent(page: Page): Promise<Locator> {
  const menu = await openFileMenu(page);
  await menu.getByRole('menuitem', { name: 'Open recent' }).click();
  const list = page.getByRole('menu', { name: 'Open recent' });
  await expect(list).toBeVisible();
  return list;
}

/** Runs a File menu command that downloads a file, and returns the file's suggested name and bytes. */
export async function fileDownload(page: Page, command: string): Promise<{ name: string; bytes: Buffer }> {
  const { readFile } = await import('node:fs/promises');
  const menu = await openFileMenu(page);
  const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: command, exact: true }).click()]);
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** File → Import JSON… with a file of this name and content, through the browser's file chooser. */
export async function importJsonFile(page: Page, name: string, content: string | Buffer): Promise<void> {
  const menu = await openFileMenu(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menu.getByRole('menuitem', { name: 'Import JSON…', exact: true }).click()]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: typeof content === 'string' ? Buffer.from(content, 'utf8') : content });
}

export interface PieceRect {
  id: string;
  /** Inches: the left and bottom edges from the wall's bottom-left corner, then the size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Every gallery piece on the wall, back to front, as its outer rectangle in inches: read
 * from the drawn SVG (a frame's moulding), with y turned to run up from the floor.
 */
export async function pieceRects(page: Page): Promise<PieceRect[]> {
  return page.locator('svg[data-mode="edit"]').evaluate((svg) => {
    const sx = 16;
    const wall = svg.querySelector('[data-layer="wall"] [data-part="surface"]');
    const wallH = Number(wall?.getAttribute('height'));
    return [...svg.querySelectorAll('[data-layer="items"] > [data-kind="item"]')].map((el) => {
      const m = el.querySelector('[data-part="moulding"]');
      const n = (name: string): number => Number(m?.getAttribute(name));
      return { id: el.getAttribute('data-id') ?? '', x: n('x') / sx, y: (wallH - (n('y') + n('height'))) / sx, w: n('width') / sx, h: n('height') / sx };
    });
  });
}

export interface AreaRect {
  id: string;
  name: string;
  /** `layout` or `clear` (a keep-clear area). */
  kind: string;
  /** Inches: the left and bottom edges from the wall's bottom-left corner, then the size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every area drawn on the wall, in drawing order, as its outline rectangle in inches (y up from the floor) with its name from the tab. */
export async function areaRects(page: Page): Promise<AreaRect[]> {
  return page.locator('svg[data-mode="edit"]').evaluate((svg) => {
    const sx = 16;
    const wall = svg.querySelector('[data-layer="wall"] [data-part="surface"]');
    const wallH = Number(wall?.getAttribute('height'));
    return [...svg.querySelectorAll('[data-layer="areas"] > [data-kind="area"]')].map((el) => {
      const o = el.querySelector('[data-part="area-outline"]');
      const n = (name: string): number => Number(o?.getAttribute(name));
      return {
        id: el.getAttribute('data-id') ?? '',
        name: (el.querySelector('[data-part="area-tab"] text')?.textContent ?? '').replace(/^⚠︎ /, ''),
        kind: el.getAttribute('data-area-kind') ?? '',
        x: n('x') / sx,
        y: (wallH - (n('y') + n('height'))) / sx,
        w: n('width') / sx,
        h: n('height') / sx,
      };
    });
  });
}

/** The inspector's Look section: the wall's Style, Layout, Size, Density and Gap, which Arrange and Fill follow. */
export const lookSection = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' }).getByTestId('look-section');

/** One of the Look's five layouts (Grid, Mixed, Organic, Row, Symmetric). */
export const lookLayout = (page: Page, name: string): Locator => lookSection(page).getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name, exact: true });

/** Arrange automatically's one Arrange button, which runs the wall's layout. */
export const arrangeButton = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' }).getByTestId('auto-arrange').getByRole('button', { name: 'Arrange', exact: true });

/**
 * Sets the wall's layout in the Look section, if it is not that already, then presses Arrange: what pressing a mode
 * button did before the Look. Choosing a layout is an undo step of its own. While the wall's arrangement is on show,
 * choosing another layout arranges the wall again in its place: a test that means that clicks `lookLayout` itself
 * and does not press Arrange.
 */
export async function arrangeIn(page: Page, layout: string): Promise<void> {
  const radio = lookLayout(page, layout);
  if ((await radio.getAttribute('aria-checked')) !== 'true') {
    await radio.click();
    await expect(radio).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-testid="layout-status"][data-status="running"]')).toHaveCount(0);
  }
  await arrangeButton(page).click();
}
