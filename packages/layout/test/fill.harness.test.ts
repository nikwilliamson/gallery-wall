/**
 * The fill harness (Task 10): seven fixture walls (fillHarness.ts) filled by the mosaic generator at each size
 * preference with the black family's menu (fillMenu.ts), seed 0, measured by fillMetrics.ts. Every run sends what the
 * app sends: the floor line at 24" and at most 40 additions; each wall is also run once at medium floor to ceiling
 * with up to 500 ("no limits"), printed so the difference stays visible. The example room is also run with the
 * all-families menu. A run must be ok and pass `validateFill` (the only strict assertions); the other bounds are
 * loose, at the measured values with headroom, and Task 16 tightens them.
 *
 * Baseline after the mosaic fix round (the commit that updated this table), black menu, seed 0, gap 2", centreline 58",
 * no budget. cover = share of capacity covered (above the floor line when there is one); spread" = largest less
 * smallest facing separation; <40" and <20" = frames centred below 40" and 20" from the floor (owned frames included);
 * low" = lowest bottom; edge" = left/right margin difference (worst space); sizes = distinct sizes added; ms = this
 * machine, one run (varies by about 20%).
 *
 *   run                                     adds   cover   cost$ spread"    <40"    <20"    low"   edge"   sizes   valid      ms
 *   example-room mosaic smaller               40    0.60     940     0.7       4       0    30.5     0.5       9    100%     377
 *   example-room mosaic medium                29    0.67     889     0.4       6       0    26.0     0.5      11    100%     171
 *   example-room mosaic larger                24    0.77     915     0.4       3       0    24.8     0.0       5    100%     165
 *   example-room mosaic medium, no limits     40    0.67    1004     0.8      11       4    10.0     0.1       9    100%     241
 *   blank mosaic smaller                      40    0.66    1625     0.0      10       0    31.9     0.0      10    100%     138
 *   blank mosaic medium                       33    0.76    1316     0.0       9       0    28.0     0.0       8    100%      95
 *   blank mosaic larger                       11    0.84    2111     0.3       1       0    28.8     0.0       5    100%      66
 *   blank mosaic medium, no limits            42    0.80    1966     0.0      19       9     6.0     0.0      12    100%     135
 *   sofa mosaic smaller                       31    0.57     836     0.3       0       0    39.0     0.0       4    100%     107
 *   sofa mosaic medium                        15    0.72    1189     0.0       0       0    39.0     0.0       5    100%      74
 *   sofa mosaic larger                        13    0.79     815     0.0       0       0    39.0     0.0       3    100%      54
 *   sofa mosaic medium, no limits             23    0.81    1489     0.4       8       4     5.0     0.0       7    100%     112
 *   window mosaic smaller                     33    0.59     829     0.1       8       0    33.1     0.0       6    100%     183
 *   window mosaic medium                      23    0.72     992     0.0       6       0    29.0     0.0       8    100%      91
 *   window mosaic larger                      12    0.79    1199     0.0       0       0    28.0     0.0       7    100%      63
 *   window mosaic medium, no limits           51    0.75    1665     0.0      22      15     5.3     0.0      14    100%     141
 *   narrow mosaic smaller                     29    0.70     686     0.3      10       0    24.4     0.0       7    100%     123
 *   narrow mosaic medium                      16    0.78     266     0.1       6       0    26.3     0.0       8    100%      81
 *   narrow mosaic larger                       7    0.80     269     0.0       0       0    30.0     0.0       3    100%      52
 *   narrow mosaic medium, no limits           20    0.80     512     0.0       9       6     5.3     0.0       8    100%      98
 *   owned mosaic smaller                      39    0.74    1677     3.0      10       0    26.9     0.0       8    100%     302
 *   owned mosaic medium                       26    0.80    1309     3.4       9       0    25.3     0.0      13    100%     271
 *   owned mosaic larger                       10    0.76    1532     3.0       1       0    32.0     0.0       4    100%     255
 *   owned mosaic medium, no limits            35    0.80    1758     3.0      17       9     6.3     0.0       9    100%     312
 *   kept mosaic smaller                       32    0.44     669     0.3       4       0    30.0     0.0       9    100%     243
 *   kept mosaic medium                        29    0.65    1270     0.3      16       0    24.0     0.0      10    100%     104
 *   kept mosaic larger                        22    0.68    1285     0.0      11       0    24.0     0.0       8    100%      76
 *   kept mosaic medium, no limits             58    0.66    1321     0.4      34      14     6.4     0.0      12    100%     127
 *   example-room all-families medium          38    0.64     753     0.3       8       0    29.3     0.0      18    100%     236
 *
 * The bounds below: coverage >= 0.5 on blank, sofa and window (measured 0.57 at least) and >= 0.4 everywhere (0.44 at
 * least; it was 0.45 before the 40-frame cap, which at smaller takes whole bands off); spread <= 6" (3.4" at most); edge difference <= 1" (0.5" at most); lowest bottom
 * >= 3" (24" at least under the floor line); at least 2 sizes (3 at least). Time is bounded at 20 s per run, a sanity
 * bound for a slow runner. The time budget is fill.timing.test.ts's (1000 ms on a developer machine for the example
 * room, mosaic, medium).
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
    expect(m.coverage).toBeGreaterThanOrEqual(0.4); // 0.45 before the 40-frame cap: at smaller it takes whole bands off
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
