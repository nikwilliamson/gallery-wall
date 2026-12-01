import { expect, type Page } from '@playwright/test';

/**
 * Waits until the wall has been fitted to the canvas pane as it is now.
 *
 * The pane changes width when the wall wizard closes (the wizard column is wider than the
 * inspector's), and the canvas only hears about that from its ResizeObserver, a frame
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
