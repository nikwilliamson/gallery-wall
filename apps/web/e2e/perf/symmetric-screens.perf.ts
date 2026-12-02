import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * M1.13 screenshots for a person to judge (docs/spikes/M1.13-symmetric.md). For each of the
 * seven "Symmetric:" fixture walls, runs Symmetric on the debug page and saves two pictures to
 * docs/spikes/M1.13/: `<wall>.png`, the result (seed 0, the best-ranked layout), and
 * `<wall>-variants.png`, seeds 0-3 side by side, which is what Shuffle steps through. Cells
 * past the number of layouts repeat and are dimmed.
 *
 * Not part of `pnpm e2e`. From apps/web:
 *   pnpm exec playwright test -c playwright.perf.config.ts symmetric-screens
 * Set SYMMETRIC_SHOTS_DIR to write somewhere else.
 */

const here = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.SYMMETRIC_SHOTS_DIR ?? resolve(here, '../../../../docs/spikes/M1.13');

const WALLS: ReadonlyArray<readonly [slug: string, fixture: string, items: number]> = [
  ['1-clear', 'Symmetric: clear wall', 7],
  ['2-no-anchor', 'Symmetric: four pairs, no anchor', 8],
  ['3-tv', 'Symmetric: TV at center', 7],
  ['4-door', 'Symmetric: door at left', 7],
  ['5-switch', 'Symmetric: switch on one side', 7],
  ['6-center-column', 'Symmetric: three singles and two pairs', 7],
  ['7-unmatched', 'Symmetric: five unmatched pieces', 5],
];
const SEEDS = 4;

test('Symmetric: the result and its variants on each fixture wall', async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1900, height: 1400 });
  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();
  // The wall alone, full width, so it is large enough to judge. The fixture picker is moved off screen, not hidden: it is still used.
  await page.addStyleTag({
    content: `
      .debug { max-width: none; }
      .debug .bench { grid-template-columns: minmax(0, 1fr); }
      .debug .bench > section:first-child { position: absolute; left: -10000px; width: 400px; }
      .debug .wall { background: #fff; padding: 8px; max-width: 1200px; }
      .debug .sheet { grid-template-columns: repeat(${SEEDS}, 1fr); background: #fff; padding: 8px; }
      .debug .sheet figcaption { font-size: 14px; }
    `,
  });
  await page.getByLabel('Seed', { exact: true }).fill('0');

  for (const [slug, fixture, items] of WALLS) {
    await page.getByLabel('Seeds', { exact: true }).fill('1');
    await page.getByLabel('Fixture', { exact: true }).selectOption({ label: fixture });
    await page.getByRole('button', { name: 'Symmetric', exact: true }).click();
    await expect(page.locator('.result[aria-busy="false"]')).toBeVisible();
    await expect(page.getByTestId('item')).toHaveCount(items);
    await expect(page.getByTestId('overlap-badge')).toHaveText('0 overlaps');
    await page.locator('.debug .wall').screenshot({ path: resolve(OUT, `${slug}.png`) });

    await page.getByLabel('Seeds', { exact: true }).fill(String(SEEDS));
    const cells = page.getByTestId('sheet-cell');
    await expect(cells).toHaveCount(SEEDS);
    await expect(page.locator('.result[aria-busy="false"]')).toBeVisible();
    for (let i = 0; i < SEEDS; i++) await expect(cells.nth(i).locator('figcaption')).toContainText('0 overlaps');
    await page.getByTestId('contact-sheet').screenshot({ path: resolve(OUT, `${slug}-variants.png`) });
  }
  expect(errors).toEqual([]);
});
