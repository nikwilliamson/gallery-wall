import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { FILL_WALLS, fillRequestFor, runFill } from '../../../../packages/layout/test/fillHarness';
import { FILL_MENU_BLACK } from '../../../../packages/layout/test/fillMenu';
import { renderFillSvg } from '../../../../packages/layout/test/fillRender';

/**
 * Not a check: draws the fill harness's runs so they can be looked at. Off unless FILL_RENDERS=1 (CI draws nothing).
 * Writes `<wall>-<style>-<pref>-<seed>.svg` for every harness wall, size preference and pool entry 0 to 3 (seeds 0 to 3)
 * into FILL_RENDERS_DIR, default docs/spikes/fill. Task 16 commits the chosen pictures; nothing here does.
 */
const DIR = process.env.FILL_RENDERS_DIR ?? fileURLToPath(new URL('../../../../docs/spikes/fill', import.meta.url));

describe('fill renders', () => {
  it.skipIf(process.env.FILL_RENDERS !== '1')('writes an SVG for every harness run', { timeout: 300_000 }, () => {
    mkdirSync(DIR, { recursive: true });
    for (const wall of FILL_WALLS) {
      for (const pref of ['smaller', 'medium', 'larger'] as const) {
        for (let seed = 0; seed < 4; seed++) {
          const { req, result } = runFill(fillRequestFor(wall, 'mosaic', pref, FILL_MENU_BLACK, seed));
          writeFileSync(`${DIR}/${wall.name}-mosaic-${pref}-${seed}.svg`, renderFillSvg(req, result, `${wall.name} ${pref}, seed ${seed}`));
        }
      }
    }
  });
});
