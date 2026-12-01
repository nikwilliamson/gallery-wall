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
