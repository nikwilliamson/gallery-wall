/**
 * The fill harness (Task 10): seven fixture walls (fillHarness.ts) filled by the mosaic generator at each size
 * preference with the black family's menu (fillMenu.ts), seed 0, measured by fillMetrics.ts. The example room is also
 * run with the all-families menu. A run must be ok and pass `validateFill` (the only strict assertions); the other
 * bounds are loose, at the measured values with headroom, and Task 16 tightens them.
 *
 * Baseline on the generator of commit 9968a2f (Task 9), black menu, seed 0, gap 2", centreline 58", no budget, up to 500
 * additions. cover = share of capacity covered; spread" = largest less smallest facing separation; <40" and <20" = frames
 * centred below 40" and 20" from the floor (owned frames included); low" = lowest bottom; edge" = left/right margin
 * difference (worst space); sizes = distinct sizes added; ms = this machine, one run (varies by about 20%).
 *
 *   run                              adds   cover   cost$ spread"    <40"    <20"    low"   edge"   sizes   valid      ms
 *   example-room mosaic smaller        75    0.58    1135     0.6      23       9     9.8     0.1      11    100%     480
 *   example-room mosaic medium         55    0.64    1375     0.4      17       6     9.6     0.1      17    100%     228
 *   example-room mosaic larger         33    0.68     922     3.4       9       3     9.3     0.0       8    100%     165
 *   blank mosaic smaller               93    0.69    2037     0.3      32      11     6.5     0.0       7    100%     208
 *   blank mosaic medium                42    0.80    1966     0.0      19       9     6.0     0.0      12    100%     132
 *   blank mosaic larger                16    0.82    1968     0.3       8       2    11.0     0.0       5    100%      81
 *   sofa mosaic smaller                83    0.65    1149     0.4      19      11     5.1     0.0      12    100%     191
 *   sofa mosaic medium                 28    0.76    1108     0.3      10       4     7.6     0.0      14    100%     100
 *   sofa mosaic larger                 21    0.83     911     0.1       8       4    11.9     0.0       5    100%      69
 *   window mosaic smaller              83    0.65    1726     1.0      36      28     5.3     0.1      15    100%     307
 *   window mosaic medium               51    0.75    1665     0.0      22      15     5.3     0.0      14    100%     140
 *   window mosaic larger               20    0.80     592     0.3      11       6     7.3     0.0       5    100%      89
 *   narrow mosaic smaller              31    0.69     775     0.3      14       5     8.3     0.0      10    100%     168
 *   narrow mosaic medium               20    0.80     512     0.0       9       6     5.3     0.0       8    100%      99
 *   narrow mosaic larger                5    0.91     708     0.0       3       1     6.8     0.0       3    100%      64
 *   owned mosaic smaller               70    0.72    1719     0.3      25      11     6.3     0.0      16    100%     167
 *   owned mosaic medium                35    0.80    1758     0.4      17       9     6.3     0.0       9    100%     121
 *   owned mosaic larger                16    0.86    2544     0.3       7       5     6.8     0.0       5    100%      94
 *   kept mosaic smaller                70    0.61    1758     0.4      37      24     5.5     0.0      14    100%     244
 *   kept mosaic medium                 39    0.69    1643     0.3      24       8     5.5     0.0      12    100%     105
 *   kept mosaic larger                 12    0.72     969     0.3       5       0     6.1     0.0       4    100%      64
 *   example-room all-families medium   57    0.63    1812     0.9      20       6    10.6     0.0      32    100%     304
 *
 * The bounds below: coverage >= 0.5 on blank, sofa and window (measured 0.65 at least) and >= 0.45 everywhere (0.58 at
 * least); spread <= 6" (3.4" at most); edge difference <= 1" (0.1" at most); lowest bottom >= 3" (5.1" at least); at
 * least 2 sizes (3 at least). Time is bounded at 20 s per run, a sanity bound for a slow runner. The time budget is
 * fill.timing.test.ts's (1000 ms on a developer machine for the example room, mosaic, medium).
 */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_ALL, FILL_MENU_BLACK } from './fillMenu';
import { formatFillTable, measureFillResult, type FillMetrics } from './fillMetrics';
import { renderFillSvg } from './fillRender';
import type { SizePreference } from '../src';

declare const console: { log(...args: unknown[]): void };

const PREFS: readonly SizePreference[] = ['smaller', 'medium', 'larger'];

describe.each(FILL_WALLS)('fill harness: $name', (wall) => {
  const rows: { label: string; m: FillMetrics; valid: boolean; ms: number }[] = [];

  it.each(PREFS)('mosaic, %s: valid, and measured', (pref) => {
    const run = runFill(fillRequestFor(wall, 'mosaic', pref, FILL_MENU_BLACK));
    expect(run.result.ok).toBe(true);
    if (!run.result.ok) return;
    expect(run.violations).toEqual([]);
    const m = measureFillResult(run.req, run.result);
    rows.push({ label: `${wall.name} mosaic ${pref}`, m, valid: true, ms: run.ms });
    expect(m.additions).toBeGreaterThan(0);
    if (['blank', 'sofa', 'window'].includes(wall.name)) expect(m.coverage).toBeGreaterThanOrEqual(0.5);
    // Loose, at the measured values with headroom (Task 16 tightens them). lowFrames and lowFramesFloor are printed only.
    expect(m.coverage).toBeGreaterThanOrEqual(0.45);
    expect(m.gapSpread).toBeLessThanOrEqual(6 * 16);
    expect(m.edgeGap).toBeLessThanOrEqual(16);
    expect(m.lowest).toBeGreaterThanOrEqual(3 * 16);
    expect(m.distinctSizes).toBeGreaterThanOrEqual(2);
    expect(m.additions).toBeLessThanOrEqual(500);
    expect(run.ms).toBeLessThan(20_000); // a sanity bound for a slow runner; the time budget is in fill.timing.test.ts
  });

  it('mosaic, medium, floor to ceiling with no cap: valid (printed so the limits stay visible)', () => {
    const run = runFill(fillRequestFor(wall, 'mosaic', 'medium', FILL_MENU_BLACK, 0, 'none'));
    expect(run.result.ok).toBe(true);
    if (!run.result.ok) return;
    expect(run.violations).toEqual([]);
    rows.push({ label: `${wall.name} mosaic medium, no limits`, m: measureFillResult(run.req, run.result), valid: true, ms: run.ms });
  });

  it('prints its rows', () => {
    console.log(`\n${formatFillTable(rows)}`);
  });
});

describe('fill harness: the example room with every family', () => {
  it('mosaic, medium: valid', () => {
    const pref = 'medium';
    const run = runFill(fillRequestFor(FILL_WALLS[0]!, 'mosaic', pref, FILL_MENU_ALL));
    expect(run.result.ok).toBe(true);
    if (!run.result.ok) return;
    expect(run.violations).toEqual([]);
    const m = measureFillResult(run.req, run.result);
    console.log(`\n${formatFillTable([{ label: `example-room all-families ${pref}`, m, valid: true, ms: run.ms }])}`);
    expect(run.ms).toBeLessThan(20_000);
  });
});

describe('fill render', () => {
  it('draws one rect per space, obstacle and frame', () => {
    const wall = FILL_WALLS.find((w) => w.name === 'owned')!;
    const run = runFill(fillRequestFor({ ...wall, obstacles: [{ id: 'sofa', rect: rect(0, 80, 160, 160), clearance: sx(0), role: 'void' }] }, 'mosaic', 'medium', FILL_MENU_BLACK));
    if (!run.result.ok) throw new Error(`fill failed: ${run.result.reason}`);
    const svg = renderFillSvg(run.req, run.result, 'owned');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.match(/<rect/g)).toHaveLength(run.req.spaces.length + run.req.obstacles.length + run.req.mustUse.length + run.result.additions.length);
  });
});
