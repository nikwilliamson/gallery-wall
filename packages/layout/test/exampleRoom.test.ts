/**
 * The example-room harness (docs/superpowers/plans/2026-12-02-salon-arrange-quality.md, Task 1): the
 * default room, its two layout areas and the locked TV, Salon, four mixes per frame count (the fixed one and
 * three random ones), every layout of each area's pool measured (metrics.ts). Later tasks tighten the bounds
 * below as the engine improves; these are the numbers on the engine as it was at 35bcfb1, with the bounds
 * left loose on purpose.
 *
 * Baseline (printed by the "prints the baseline" tests, whole-wall numbers; areas are "between-doors" = doors,
 * "right-of-door" = TV; centre offsets count the TV as part of the group):
 *
 *   frames                                   12       18       24
 *   mean frames centred below 40"           1.40     4.08     7.19
 *   layouts with none below 40"             0.41     0.03     0
 *   layouts with an accidental bottom run   0.14     0.25     0.16
 *   mean frames cut off from their cluster  0.11     0.53     1.33    (max 2 / 3 / 8)
 *   lowest bottom, fixed mix                17"      13"      9"
 *   structure at seed 0                     0.75     0.38     0.43
 *   banded share of the pool   doors / TV   0.04/0.66  0/0.18   0/0.49
 *   centre within 1"           doors / TV   0.25/0      0.28/0   0.53/0
 *   centre within 3"           doors / TV   0.63/0.03   0.67/0.05 0.81/0.04
 *   distinct layouts (smallest over mixes)  7 / 4     6 / 3    5 / 1   (doors / TV; pool sizes are the same)
 *
 * Need against clear wall at or above 34" (centreline - 24"), square inches, "need" being the frames with
 * half a gap around each. Clear wall is 3,367 (doors) and 3,409 (TV), 6,776 together.
 *
 *   12 frames  doors 1,500-1,655   TV 1,428-2,024
 *   18 frames  doors 2,177-2,711   TV 2,608-3,244
 *   24 frames  doors 2,487-3,405   TV 3,004-3,852   (the fixed 24-frame mix needs more than the clear wall in both areas)
 *
 * One 24-frame random mix (index 3) cannot be arranged by the app at all today (the TV area is blocked), so it is
 * left out of the 24-frame numbers; `UNARRANGEABLE` below may shrink, never grow. No bound was exceeded, so none was
 * raised.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { sx } from '@salon/geometry';
import { distributeAreas, validatePlacements, type Placement } from '../src';
import { separation } from '../src/salon/box';
import { haloArea } from '../src/salon/targets';
import { coveredArea, keepOuts } from '../src/areas/room';
import {
  EXAMPLE_MIXES,
  EXAMPLE_OPTS,
  EXAMPLE_SPECS,
  ArrangeFailure,
  EXAMPLE_OBSTACLES,
  exampleItems,
  exampleRuns,
  FRAME_SIZES,
  readingOrderOf,
  type AreaRun,
} from './exampleRoom';
import { boxesOf, distinctCount, formatSummary, measureLayout, sameLayout, summarise } from './metrics';

declare const console: { log(...args: unknown[]): void };

const IN = 16;
const GAP = 2 * IN;
const ANCHOR = 58 * IN;
const box = (x: number, y: number, w: number, h: number) => ({ x: x * IN, y: y * IN, w: w * IN, h: h * IN });
const ctx = { gap: GAP, anchorY: ANCHOR, focal: null };

describe('example room: the harness is faithful to what the app sends', () => {
  it('has the sizes, mixes and items the plan names', () => {
    expect(FRAME_SIZES).toEqual(['5x7', '8x10', '11x14', '12x12', '12x16', '16x20', '18x24', '20x24', '24x30', '24x36']);
    for (const n of [12, 18, 24] as const) {
      expect(EXAMPLE_MIXES[n]).toHaveLength(4);
      for (const mix of EXAMPLE_MIXES[n]) expect(exampleItems(mix)).toHaveLength(n);
    }
    const items = exampleItems(EXAMPLE_MIXES[12][0]!);
    expect(items.slice(0, 3).map((it) => [it.id, it.w / IN, it.h / IN])).toEqual([
      ['f01', 5, 7],
      ['f02', 5, 7],
      ['f03', 8, 10],
    ]);
    expect(() => exampleItems({ '9x9': 1 })).toThrow();
  });

  it('keeps the two areas so far apart that pieces placed in one never reach the other', () => {
    // distributeAreas gives each area the other's pieces as obstacles, but only those whose keep-out reaches
    // into it. The harness leaves them out, which is exact while the areas are further apart than a keep-out is deep.
    const [a, b] = EXAMPLE_SPECS;
    expect(separation(a!.rect, b!.rect)).toBe(42 * IN);
    expect(separation(a!.rect, b!.rect)).toBeGreaterThan(EXAMPLE_OPTS.gap);
  });

  it.each([12, 18, 24] as const)('%i frames: the harness pools are the pools distributeAreas builds', { timeout: 300_000 }, (n) => {
    const items = exampleItems(EXAMPLE_MIXES[n][0]!);
    const runs = exampleRuns(items);
    for (const seed of [0, 1, 2]) {
      const real = distributeAreas(items, EXAMPLE_OBSTACLES, EXAMPLE_SPECS.map((s) => ({ ...s, seed })), { ...EXAMPLE_OPTS, seed });
      if (!real.ok) throw new Error('distributeAreas failed');
      const at = new Map(real.placements.map((p) => [p.id, p]));
      for (const run of runs) {
        const summary = real.areas.find((area) => area.id === run.id)!;
        const count = run.pool.layouts.length;
        expect(summary.itemIds).toEqual(run.items.map((it) => it.id));
        expect(summary.variants).toEqual({ index: seed % count, count });
        const chosen = new Map(run.pool.layouts[seed % count]!.frames.map((f) => [f.item.id, f]));
        for (const it of run.items) expect([at.get(it.id)!.x, at.get(it.id)!.y]).toEqual([chosen.get(it.id)!.x, chosen.get(it.id)!.y]);
      }
    }
  });
});

describe('example room: metric definitions', () => {
  it('counts frames centred below the low line (anchor - 18") and bottoms below 20"', () => {
    // Centres at 39.9", 40" and 40.1" (a 10" frame, bottoms 34.9, 35, 35.1).
    const m = measureLayout([box(0, 34.9, 8, 10), box(20, 35, 8, 10), box(40, 35.1, 8, 10), box(60, 19.9, 8, 10), box(80, 20, 8, 10)], ctx);
    expect(m.centreBelow40).toBe(1 + 2); // 39.9" below; the two at 19.9" and 20" bottoms centre at 24.9" and 25"
    expect(m.bottomBelow20).toBe(1);
    expect(m.lowest).toBe(19.9 * IN);
  });

  it('measures the low line from the anchor it is given', () => {
    // Anchor 63": the low line is at 45".
    expect(measureLayout([box(0, 40, 10, 10)], { ...ctx, anchorY: 63 * IN }).centreBelow40).toBe(0); // centre 45"
    expect(measureLayout([box(0, 39.875, 10, 10)], { ...ctx, anchorY: 63 * IN }).centreBelow40).toBe(1); // centre 44.875"
  });

  it('cutOff: frames outside the largest group, where facing within 3 gaps joins two frames', () => {
    // Two frames 6" apart facing: joined. A third 6.1" from the second: cut off. A fourth far away: cut off.
    const joined = measureLayout([box(0, 40, 10, 10), box(16, 40, 10, 10), box(32.1, 40, 10, 10), box(100, 40, 10, 10)], ctx);
    expect(joined.cutOff).toBe(2);
    // Overlapping only diagonally is not facing.
    expect(measureLayout([box(0, 40, 10, 10), box(12, 52, 10, 10)], ctx).cutOff).toBe(1);
    // The largest group is by frame area, not by count.
    expect(measureLayout([box(0, 40, 30, 30), box(100, 40, 5, 5), box(106, 40, 5, 5), box(112, 40, 5, 5)], ctx).cutOff).toBe(3);
    expect(measureLayout([], ctx).cutOff).toBe(0);
  });

  it('cutOff: a focal staying piece is a node, adjacent within its clearance + 3 gaps', () => {
    const tv = { box: box(0, 28, 40, 28), clearance: 6 * IN }; // top at 56"; reach is 6" + 3 x 2" = 12"
    // Two frames 12" above the TV, 12" apart from each other: joined through the TV.
    const above = [box(2, 68, 10, 10), box(24, 68, 10, 10)];
    expect(measureLayout(above, { ...ctx, focal: tv }).cutOff).toBe(0);
    expect(measureLayout(above, ctx).cutOff).toBe(1); // without the piece they are two groups
    // 12.1" above the TV is out of reach: that frame (the smaller) is cut off.
    expect(measureLayout([box(2, 68, 10, 10), box(30, 68.0625, 10, 8)], { ...ctx, focal: tv }).cutOff).toBe(1);
    // One frame above and one below are one group through the piece.
    expect(measureLayout([box(2, 68, 10, 10), box(2, 20, 10, 6)], { ...ctx, focal: tv }).cutOff).toBe(0);
  });

  it('accidentalRuns: three or more frames on one bottom line, all different heights, not a through-line', () => {
    const cluster = box(0, 60, 100, 10); // sets the cluster width to 100"
    const run = [box(0, 30, 6, 8), box(10, 30, 6, 10), box(20, 30, 6, 12)];
    expect(measureLayout([...run, cluster], ctx).accidentalRuns).toBe(1);
    // Two of the frames share a top: not accidental.
    expect(measureLayout([box(0, 30, 6, 8), box(10, 30, 6, 10), box(20, 30, 6, 10), cluster], ctx).accidentalRuns).toBe(0);
    // Only two frames.
    expect(measureLayout([box(0, 30, 6, 8), box(10, 30, 6, 10), cluster], ctx).accidentalRuns).toBe(0);
    // A run covering 80% of the cluster or more is a through-line.
    expect(measureLayout([box(0, 30, 6, 8), box(40, 30, 6, 10), box(80, 30, 6, 12), cluster], ctx).accidentalRuns).toBe(0);
    expect(measureLayout([box(0, 30, 6, 8), box(30, 30, 6, 10), box(60, 30, 6, 12), cluster], ctx).accidentalRuns).toBe(1);
  });

  it('centreOffset: area-weighted centre of the frames and the focal staying piece, less the anchor', () => {
    // One 10" square at centre 60": 2" above the anchor.
    expect(measureLayout([box(0, 55, 10, 10)], ctx).centreOffset).toBe(2 * IN);
    // A TV of the same area with its centre at 40" pulls the centre down to 50".
    const tv = { box: box(20, 35, 10, 10), clearance: GAP };
    expect(measureLayout([box(0, 55, 10, 10)], { ...ctx, focal: tv }).centreOffset).toBe(-8 * IN);
  });

  it('structure is the engine\'s rows-and-columns measure on the cluster box', () => {
    const rows = [box(0, 0, 10, 10), box(12, 0, 10, 10), box(0, 12, 10, 10), box(12, 12, 10, 10)];
    expect(measureLayout(rows, ctx).structure).toBe(1);
  });

  it('sameLayout: every piece within the tolerance of a distinct piece of its size', () => {
    const a = [box(0, 0, 8, 10), box(10, 0, 8, 10), box(20, 0, 5, 7)];
    expect(sameLayout(a, a)).toBe(true);
    expect(sameLayout(a, [box(0 + 1, 0, 8, 10), box(10, 0 - 1, 8, 10), box(20, 0, 5, 7)])).toBe(true); // 1" is the tolerance
    expect(sameLayout(a, [box(1.1, 0, 8, 10), box(10, 0, 8, 10), box(20, 0, 5, 7)])).toBe(false);
    expect(sameLayout(a, [box(0, 0, 8, 10), box(10, 0, 8, 10), box(20, 0, 7, 5)])).toBe(false); // same place, other size
    expect(sameLayout(a, a.slice(0, 2))).toBe(false);
    // Two pieces of one size cannot both be matched to the same twin.
    expect(sameLayout([box(0, 0, 8, 10), box(0.5, 0, 8, 10)], [box(0, 0, 8, 10), box(30, 0, 8, 10)])).toBe(false);
    // The tolerance is an argument.
    expect(sameLayout(a, [box(3, 0, 8, 10), box(10, 0, 8, 10), box(20, 0, 5, 7)], 3 * IN)).toBe(true);
  });

  it('distinctCount: how many layouts are pairwise different', () => {
    const a = [box(0, 0, 8, 10)];
    const b = [box(0.5, 0, 8, 10)];
    const c = [box(30, 0, 8, 10)];
    expect(distinctCount([a, b, c])).toBe(2);
    expect(distinctCount([])).toBe(0);
  });

  it('readingOrderOf lists the pieces as the app does: top to bottom by centre, rows left to right, ties by id', () => {
    const items = exampleItems({ '5x7': 2, '8x10': 2 }); // f01, f02 5x7; f03, f04 8x10
    const at = (id: string, x: number, y: number): Placement => ({ id, x: sx(x * IN), y: sx(y * IN) });
    // f03 and f01 are in the top row (centres within the height of the row's first piece); f04 below; f02 on the left, lowest.
    const placements = [at('f01', 40, 60), at('f02', 0, 20), at('f03', 0, 60), at('f04', 20, 40)];
    expect(readingOrderOf(items, placements).map((it) => it.id)).toEqual(['f03', 'f01', 'f04', 'f02']);
  });
});

/**
 * Mixes the app itself cannot arrange today (all-or-nothing: the person gets a failure message), by
 * frame count and index in `EXAMPLE_MIXES`. They are left out of the numbers. A task may shrink this list
 * (arranging more mixes); it must never grow.
 */
const UNARRANGEABLE: Record<12 | 18 | 24, readonly number[]> = { 12: [], 18: [], 24: [3] };

describe.each([12, 18, 24] as const)('example room, %i frames', (n) => {
  const runsPerMix: AreaRun[][] = [];
  const failed: number[] = [];
  const mixOf: number[] = []; // the index in EXAMPLE_MIXES of each entry of runsPerMix
  beforeAll(() => {
    EXAMPLE_MIXES[n].forEach((mix, m) => {
      try {
        runsPerMix.push(exampleRuns(exampleItems(mix)));
        mixOf.push(m);
      } catch (e) {
        if (!(e instanceof ArrangeFailure)) throw e;
        failed.push(m);
      }
    });
  }, 300_000);

  it('arranges every mix the app can arrange today', () => {
    expect(failed.filter((m) => !UNARRANGEABLE[n].includes(m))).toEqual([]);
    expect(runsPerMix.length).toBeGreaterThanOrEqual(1);
  });

  it('every layout of every pool is valid inside its area', { timeout: 300_000 }, () => {
    for (const runs of runsPerMix) {
      for (const run of runs) {
        const spec = EXAMPLE_SPECS.find((s) => s.id === run.id)!;
        for (const layout of run.pool.layouts) {
          const placements = layout.frames.map((f) => ({ id: f.item.id, x: sx(f.x), y: sx(f.y) }));
          expect(validatePlacements(run.items, placements, EXAMPLE_OBSTACLES, spec.rect, EXAMPLE_OPTS.gap)).toEqual([]);
        }
      }
    }
  });

  it('prints the baseline and stays within its loose bounds', { timeout: 300_000 }, () => {
    const s = summarise(runsPerMix);
    const lines = [`example room, ${n} frames (fixed mix + 3 random mixes${failed.length === 0 ? '' : `; the app cannot arrange mix ${failed.join(', ')}, left out`})`, formatSummary(s)];
    runsPerMix.forEach((runs, k) => {
      for (const run of runs) {
        const spec = EXAMPLE_SPECS.find((a) => a.id === run.id)!;
        // The frames' area, each with half a gap around it, against the clear wall at or above 34" (centreline - 24").
        const need = haloArea(run.items, EXAMPLE_OPTS.gap) / (IN * IN);
        const eye = { x: spec.rect.x, y: 34 * IN, w: spec.rect.w, h: spec.rect.y + spec.rect.h - 34 * IN };
        const clear = (eye.w * eye.h - coveredArea(eye, keepOuts(EXAMPLE_OBSTACLES))) / (IN * IN);
        lines.push(
          `  mix ${mixOf[k]} ${run.id}: ${run.items.length} frames, plan ${run.plan.mode}${run.plan.center === null ? '' : ` (${run.plan.center.id})`}, pool ${run.pool.layouts.length}, need ${Math.round(need)} sq in vs clear wall above 34" ${Math.round(clear)} sq in`,
        );
      }
    });
    console.log(lines.join('\n'));

    expect(s.meanCentreBelow40).toBeLessThanOrEqual({ 12: 3, 18: 6, 24: 9 }[n]);
    expect(s.accidentalShare).toBeLessThanOrEqual(1);
    expect(s.meanCutOff).toBeLessThanOrEqual({ 12: 6, 18: 8, 24: 10 }[n]);
    expect(Object.values(s.poolSize).every((p) => p >= 1)).toBe(true);
    // Layouts are measured on the boxes the pool holds.
    expect(boxesOf(runsPerMix[0]![0]!.pool.layouts[0]!)).toHaveLength(runsPerMix[0]![0]!.items.length);
  });
});
