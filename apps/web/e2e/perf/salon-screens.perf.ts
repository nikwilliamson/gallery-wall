import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * Salon screenshots for a person to judge (docs/spikes/salon-r3.md; the M1.10 set in
 * docs/spikes/M1.10 was made by the same script). For each of the eight "Salon:" fixture walls,
 * the four walls added in round 3 and the four with a staying piece (docs/spikes/salon-locked.md),
 * runs Salon on the debug page for seeds 0-4, which are the five best-ranked distinct layouts, and
 * saves the contact sheet to docs/spikes/salon-r3/<wall>-top5.png, best first.
 *
 * Not part of `pnpm e2e`. From apps/web:
 *   pnpm exec playwright test -c playwright.perf.config.ts salon-screens
 * Set SALON_SHOTS_DIR to write somewhere else, SALON_SHOTS_SUFFIX to name the files
 * <wall><suffix>.png instead (e.g. `-before`), and SALON_WALLS to a comma-separated list of wall
 * numbers to shoot only those (e.g. `2,12,13`), and SALON_TOP to shoot more seeds than five.
 */

const here = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.SALON_SHOTS_DIR ?? resolve(here, '../../../../docs/spikes/salon-r3');
const SUFFIX = process.env.SALON_SHOTS_SUFFIX ?? '-top5';
const ONLY = process.env.SALON_WALLS?.split(',').map((s) => s.trim()).filter((s) => s !== '');

const ALL_WALLS: ReadonlyArray<readonly [slug: string, fixture: string, columns: number]> = [
  ['1-clear', 'Salon: clear wall', 3],
  ['2-tv', 'Salon: TV at center', 3],
  ['3-door', 'Salon: door at left', 3],
  ['4-switch', 'Salon: switch mid-wall', 3],
  ['5-narrow', 'Salon: narrow wall', 5],
  ['6-window', 'Salon: window, 25 frames', 3],
  ['7-door-mid', 'Salon: door mid-wall', 3],
  ['8-sofa', 'Salon: sofa', 3],
  ['9-six-large', 'Salon: six large frames', 3],
  ['10-eighteen-small', 'Salon: eighteen small frames', 3],
  ['11-two-windows', 'Salon: two windows', 3],
  ['12-locked-frame', 'Salon: locked frame off-center', 3],
  ['13-room-tv-8', 'Salon: default room, TV and 8 frames beside it', 3],
  ['14-room-tv-14', 'Salon: default room, TV and 14 frames beside it', 3],
  ['15-piece-centered', 'Salon: locked 24x36 centered, 10 frames', 3],
  ['16-piece-at-end', 'Salon: locked 24x36 near the left end, 9 frames', 3],
];
const WALLS = ONLY === undefined ? ALL_WALLS : ALL_WALLS.filter(([slug]) => ONLY.includes(slug.split('-')[0]!));
const TOP = Number(process.env.SALON_TOP ?? 5);

test('Salon: top five layouts on each fixture wall', async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1900, height: 1400 });
  await page.goto('./#/debug');
  await expect(page.getByRole('heading', { name: 'Salon debug' })).toBeVisible();

  await page.getByLabel('Seed', { exact: true }).fill('0');
  await page.getByLabel('Seeds', { exact: true }).fill(String(TOP));

  for (const [slug, fixture, columns] of WALLS) {
    await page.getByLabel('Fixture', { exact: true }).selectOption({ label: fixture });
    await page.getByRole('button', { name: 'Salon', exact: true }).click();
    const cells = page.getByTestId('sheet-cell');
    await expect(cells).toHaveCount(TOP);
    await expect(page.locator('.result[aria-busy="false"]')).toBeVisible();
    // Seeds 0-4 must be five different ranked layouts, with nothing overlapping. A wall with a staying piece may have a
    // pool of fewer than five: the sheet dims the seeds that wrap round to an earlier one.
    if (Number(slug.split('-')[0]) <= 12 && TOP <= 5) await expect(page.locator('[data-testid="sheet-cell"][data-repeat]')).toHaveCount(0);
    for (let i = 0; i < TOP; i++) await expect(cells.nth(i).locator('figcaption')).toContainText('0 overlaps');

    // The sheet alone, full width, so each wall is large enough to judge.
    const style = await page.addStyleTag({
      content: `
        .debug { max-width: none; }
        .debug .bench { grid-template-columns: minmax(0, 1fr); }
        .debug .bench > section:first-child { display: none; }
        .debug .sheet { grid-template-columns: repeat(${columns}, 1fr); background: #fff; padding: 8px; }
        .debug .sheet figcaption { font-size: 14px; }
      `,
    });
    await page.getByTestId('contact-sheet').screenshot({ path: resolve(OUT, `${slug}${SUFFIX}.png`) });
    await style.evaluate((el) => el.parentNode?.removeChild(el));
  }
  expect(errors).toEqual([]);
});
