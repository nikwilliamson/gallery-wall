/**
 * The fill harness (Task 10): seven fixture walls (fillHarness.ts) filled by the mosaic generator at each size
 * preference with the black family's menu (fillMenu.ts), seed 0, measured by fillMetrics.ts. Every run sends what the
 * app sends by default: floor to ceiling with up to 500 additions (the example room as one space, its whole layout
 * area); each wall is also run once at medium with the floor line at 24" and at most 40 additions ("held", the setup
 * step's other choices), printed so the difference stays visible. The example room is also run with the all-families
 * menu. A run must be ok and pass `validateFill` (the only strict assertions); the other bounds are loose, at the
 * measured values with headroom, and Task 16 tightens them.
 *
 * Baseline after whole-wall fills (the commit that updated this table: no frame limit or floor line by default, 12
 * panels down to 8"), black menu, seed 0, gap 2", centreline 58", no budget. cover = share of capacity covered (above
 * the floor line when there is one); spread" = largest less smallest facing separation; <40" and <20" = frames centred
 * below 40" and 20" from the floor (owned frames included); low" = lowest bottom; edge" = left/right margin difference
 * (worst space); sizes = distinct sizes added; ms = this machine, one run (varies by about 20%).
 *
 *   run                                     adds   cover   cost$ spread"    <40"    <20"    low"   edge"   sizes   valid      ms
 *   example-room mosaic smaller              122    0.56    1373     0.7      32      11     9.6     0.0      16    100%     685
 *   example-room mosaic medium                83    0.69    3082     0.4      26      12     9.0     0.8      18    100%     362
 *   example-room mosaic larger                59    0.65    1439     0.4      16       7     9.0     2.0      16    100%     234
 *   example-room mosaic medium, held          40    0.39     594     0.4       7       0    29.3     0.3      15    100%     245
 *   blank mosaic smaller                      93    0.69    2037     0.3      32      11     6.5     0.0       7    100%     241
 *   blank mosaic medium                       42    0.80    1966     0.0      19       9     6.0     0.0      12    100%     148
 *   blank mosaic larger                       16    0.82    1968     0.3       8       2    11.0     0.0       5    100%      89
 *   blank mosaic medium, held                 33    0.76    1316     0.0       9       0    28.0     0.0       8    100%     103
 *   sofa mosaic smaller                       63    0.70    1063     0.4      17       7     5.3     0.0      10    100%     230
 *   sofa mosaic medium                        23    0.81    1489     0.4       8       4     5.0     0.0       7    100%     124
 *   sofa mosaic larger                        15    0.77     622     0.3       8       4    10.0     0.0       7    100%      90
 *   sofa mosaic medium, held                  27    0.79    1207     0.3      12       0    24.0     0.0       6    100%      91
 *   window mosaic smaller                     83    0.65    1726     1.0      36      28     5.3     0.1      15    100%     328
 *   window mosaic medium                      51    0.75    1665     0.0      22      15     5.3     0.0      14    100%     149
 *   window mosaic larger                      20    0.80     592     0.3      11       6     7.3     0.0       5    100%     100
 *   window mosaic medium, held                23    0.72     992     0.0       6       0    29.0     0.0       8    100%     102
 *   narrow mosaic smaller                     31    0.69     775     0.3      14       5     8.3     0.0      10    100%     181
 *   narrow mosaic medium                      20    0.80     512     0.0       9       6     5.3     0.0       8    100%     108
 *   narrow mosaic larger                       5    0.91     708     0.0       3       1     6.8     0.0       3    100%      70
 *   narrow mosaic medium, held                16    0.78     266     0.1       6       0    26.3     0.0       8    100%      85
 *   owned mosaic smaller                      70    0.72    1719     3.0      25      11     6.3     0.0      16    100%     396
 *   owned mosaic medium                       35    0.80    1758     3.0      17       9     6.3     0.0       9    100%     346
 *   owned mosaic larger                       16    0.86    2544     3.0       7       5     6.8     0.0       5    100%     311
 *   owned mosaic medium, held                 26    0.80    1309     3.4       9       0    25.3     0.0      13    100%     288
 *   kept mosaic smaller                       78    0.67    1754     0.3      38      16     5.6     0.0      15    100%     279
 *   kept mosaic medium                        53    0.75    1892     0.4      28       8     5.5     0.0      12    100%     128
 *   kept mosaic larger                        23    0.81    2082     0.4       8       2     8.0     0.0       8    100%      74
 *   kept mosaic medium, held                  33    0.73    1547     0.3      16       0    24.0     0.0      10    100%     129
 *   example-room all-families medium          86    0.66    1952     0.4      28      14    10.5     0.0      25    100%     458
 *
 * The bounds below: coverage >= 0.5 on blank, sofa and window (measured 0.65 at least) and >= 0.4 everywhere (0.56 at
 * least); spread <= 6" (3.0" at most); edge difference <= 2" (2.0" at most: the example room at larger, where the strip
 * left of the double doors takes a column); lowest bottom >= 3" (5" at least); at least 2 sizes (3 at least). Time is
 * bounded at 20 s per run, a sanity bound for a slow runner. The time budget is fill.timing.test.ts's (1000 ms on a
 * developer machine for the example room, mosaic, medium).
 */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_ALL, FILL_MENU_BLACK } from './fillMenu';
import { formatFillTable, measureFillResult, type FillMetrics } from './fillMetrics';
import { renderFillSvg } from './fillRender';
import { fill, gridness, type FillLook, type FillRequest, type SizePreference } from '../src';

declare const console: { log(...args: unknown[]): void };

const PREFS: readonly SizePreference[] = ['smaller', 'medium', 'larger'];
const LOOSE: readonly FillLook[] = ['mixed', 'organic'];

/** `req` asking for `look`. */
const looking = (req: FillRequest, look: FillLook): FillRequest => ({ ...req, options: { ...req.options, look } });

/** How much of a grid the fill of `req` is (`gridness` over the frames it adds). */
function gridnessOf(req: FillRequest): number {
  const result = fill(req);
  if (!result.ok) throw new Error(result.reason);
  return gridness(result.additions, req.options.gap);
}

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
    expect(m.coverage).toBeGreaterThanOrEqual(0.4);
    expect(m.gapSpread).toBeLessThanOrEqual(6 * 16);
    expect(m.edgeGap).toBeLessThanOrEqual(2 * 16);
    expect(m.lowest).toBeGreaterThanOrEqual(3 * 16);
    expect(m.distinctSizes).toBeGreaterThanOrEqual(2);
    expect(m.additions).toBeLessThanOrEqual(500);
    expect(run.ms).toBeLessThan(20_000); // a sanity bound for a slow runner; the time budget is in fill.timing.test.ts
  });

  it('mosaic, medium, above 24" with up to 40: valid (printed so the limits stay visible)', () => {
    const run = runFill(fillRequestFor(wall, 'mosaic', 'medium', FILL_MENU_BLACK, 0, 'held'));
    expect(run.result.ok).toBe(true);
    if (!run.result.ok) return;
    expect(run.violations).toEqual([]);
    rows.push({ label: `${wall.name} mosaic medium, held`, m: measureFillResult(run.req, run.result), valid: true, ms: run.ms });
  });

  it.each(LOOSE.flatMap((look) => PREFS.map((pref) => [look, pref] as const)))('%s, %s: valid, and the wall still filled', (look, pref) => {
    const run = runFill(looking(fillRequestFor(wall, 'mosaic', pref, FILL_MENU_BLACK), look));
    expect(run.result.ok).toBe(true);
    if (!run.result.ok) return;
    expect(run.violations).toEqual([]);
    const m = measureFillResult(run.req, run.result);
    rows.push({ label: `${wall.name} ${look} ${pref}`, m, valid: true, ms: run.ms });
    expect(m.additions).toBeGreaterThan(0);
    expect(m.coverage).toBeGreaterThanOrEqual(0.4);
    expect(m.gapSpread).toBeLessThanOrEqual(6 * 16);
  });

  it.each(LOOSE)('%s, medium, above 24" with up to 40: valid', (look) => {
    const run = runFill(looking(fillRequestFor(wall, 'mosaic', 'medium', FILL_MENU_BLACK, 0, 'held'), look));
    expect(run.result.ok).toBe(true);
    if (run.result.ok) expect(run.violations).toEqual([]);
  });

  it('prints its rows', () => {
    console.log(`\n${formatFillTable(rows)}`);
  });
});

describe('fill density', () => {
  // The gaps the app's densities send: Packed 2", Balanced 4", Airy 6".
  const GAPS = [32, 64, 96] as const;
  const LOOKS: readonly FillLook[] = ['grid', 'mixed', 'organic'];

  it.each(LOOKS)('%s on the example room: valid at each gap, and a wider gap shows more wall without leaving it bare', (look) => {
    const lines: string[] = [];
    const cover = GAPS.map((gap) => {
      const base = looking(fillRequestFor(FILL_WALLS[0]!, 'mosaic', 'larger', FILL_MENU_BLACK), look);
      const run = runFill({ ...base, options: { ...base.options, gap: sx(gap) } });
      if (!run.result.ok) throw new Error(run.result.reason);
      expect(run.violations).toEqual([]);
      const m = measureFillResult(run.req, run.result);
      lines.push(`${look} gap ${gap / 16}": ${m.additions} frames, cover ${m.coverage.toFixed(2)}, ${run.ms.toFixed(0)} ms`);
      return m.coverage;
    });
    console.log(`\n${lines.join('\n')}`);
    expect(cover[1]!).toBeLessThan(cover[0]!);
    expect(cover[2]!).toBeLessThan(cover[1]!);
    // The strips beside and above the doors still take frames at 6" (0.42 to 0.44 when they did not).
    expect(cover[2]!).toBeGreaterThanOrEqual(0.5);
  });
});

describe('fill look', () => {
  const room = fillRequestFor(FILL_WALLS[0]!, 'mosaic', 'medium', FILL_MENU_BLACK);

  it('fills as it always did when no look is asked for, which is the grid look', () => {
    expect(fill(looking(room, 'grid'))).toEqual(fill(room));
  });

  it('is less of a grid from grid to mixed to organic on the example room', () => {
    const grid = gridnessOf(room);
    const mixed = gridnessOf(looking(room, 'mixed'));
    const organic = gridnessOf(looking(room, 'organic'));
    console.log(`\ngridness on the example room: grid ${grid.toFixed(3)}, mixed ${mixed.toFixed(3)}, organic ${organic.toFixed(3)}`);
    expect(mixed).toBeLessThan(0.7 * grid);
    expect(organic).toBeLessThan(0.5 * grid);
  });

  it('gives each look a pool of different fills to shuffle through', () => {
    for (const look of LOOSE) {
      const first = fill(looking(room, look));
      const next = fill({ ...looking(room, look), options: { ...looking(room, look).options, seed: 1 } });
      expect(first.ok && next.ok).toBe(true);
      if (!first.ok || !next.ok) return;
      expect(first.variants.count).toBeGreaterThan(1);
      expect(next.additions).not.toEqual(first.additions);
    }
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
