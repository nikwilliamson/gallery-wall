/**
 * The example-room harness (docs/superpowers/plans/2026-12-02-salon-arrange-quality.md, Task 1): the
 * default room, its two layout areas and the locked TV, Salon, four mixes per frame count (the fixed one and
 * three random ones), every layout of each area's pool measured (metrics.ts). Later tasks tighten the bounds
 * below as the engine improves; these are the numbers on the engine after Task 11 step 3 (after the first layout, a
 * centred one with a frame under the low line moves behind the last centred one without, once look-alikes are cut: it
 * reorders pools, so no number below moves; between the doors at 18 frames the fixed mix's entries 2 and 3 go to 5 and
 * 6), and so after Task 11 step 2 (beside or around a staying
 * object, a layout with a frame standing apart is dropped while three looks that hold together are left: right of the
 * door 12 mix 0 6 -> 5, mix 3 10 -> 8, 18 mix 0 9 -> 8, 24 mix 1 16 -> 7). Before it, after step 1, the table read as
 * below except: at 12 frames below 40" 0.62, none below 40" 0.71, banded TV 0.63, TV within 1" 0.66, TV within 3" 0.70;
 * at 18 none below 40" 0.18, banded TV 0.21, TV within 1" 0.19, TV within 3" 0.73; at 24 below 40" 5.18, accidental
 * 0.04, TV within 1" 0.10, TV within 3" 0.50. Step 1 was Task 11's pool extension (a pool with fewer
 * than 8 looks packs as many variants again, ranked behind the first: four random-mix pools gain one or two layouts,
 * 18 mix 1, 2 and 3 right of the door and 24 mix 1 between the doors; no first layout moves). Before it, after Task 9,
 * the table read as below except, at 18 frames, below 40" 1.80, none below 40" 0.19, banded TV 0.24, TV within 1"
 * 0.24, TV within 3" 0.71, distinct TV 3, and at 24 frames below 40" 5.16, cut off 0.63. Task 9: (Salon values a region by whether the
 * frames fit it, which changes no plan here; beside or around a staying piece a layout with a frame under the piece is
 * offered only when the pool has no other, which shrinks the 18-frame mix 1 pool right of the door from 7 to 3). After
 * Task 8 the table read as below except, at 18 frames, below 40" 2.08, none below 40" 0.14, TV within 1" 0.38. Task 8:
 * (a banded cluster on a switch slides
 * up or down, or sideways when neither is clear, and may overflow its region by 4"; one that only clears the switch
 * sideways lifts up to 3" clear of the low line; the largest frame's band goes as near the middle as the widths allow;
 * beside a staying piece a capped shape, columns no taller than the keep-out under one or two rows, and columns that may
 * end level with the longest or under the row). After Task 7 (beside a staying piece a block is
 * also seated with the frames' visual centre on the centreline and the score chooses the level, `height` there measures
 * the frames' visual centre, `low` has its full weight, the row above a TV is laid bottom-aligned and centred, and a
 * beside shape whose columns fall short of its row is dropped) the table read, 12/18/24 (re-measured at the start of
 * Task 8, agreeing): below 40" 0.79/2.09/5.18, none below 40" 0.63/0.14/0.01, accidental 0.08/0.11/0.04, structure
 * 0.46/0.35/0.28, banded doors 0.06/0/0, banded TV 0.61/0.15/0.35, doors within 1" 0.59/0.59/0.61, doors within 3"
 * 0.73/0.85/0.67, TV within 1" 0.66/0.40/0.10, TV within 3" 0.66/0.72/0.50, distinct doors 8/6/3; the rest as below.
 * After Task 6 (the score's `lines` credits lines that
 * run through and counts an accidental bottom run, along the bottom only, against all its frames; centre lines within
 * a quantum count as aligned in placement; bottom and top shelf credits go only to pieces of the most common height)
 * the table read, 12/18/24 (re-measured at the start of Task 7, agreeing): below 40" 0.93/1.99/5.10, none below 40"
 * 0.51/0.14/0.01, accidental 0.08/0.11/0.08, banded TV 0.63/0.15/0.38, TV within 1" 0.47/0.35/0.02, TV within 3"
 * 0.56/0.67/0.42, distinct TV 4/3/1; the rest as below. After Task 5 (clusters grow from a focal
 * frame on the centerline, more reluctantly downward; no low-start variants; the clean-up passes charge for low frames;
 * the focal frame starts clear of small fixtures; up to two re-packs) the table read, 12/18/24 (re-measured in Task 6:
 * the table recorded then disagreed with the harness at 18 and 24): below 40" 0.89/2.29/5.51, none below 40"
 * 0.53/0.10/0, accidental 0.11/0.13/0.24, cut off 0.14/0.55/0.72 (max 2/3/2), lowest 17/13/11", structure
 * 0.66/0.37/0.28, doors within 1" 0.51/0.62/0.54, doors within 3" 0.72/0.83/0.79, TV within 1" 0.43/0.20/0.35, TV
 * within 3" 0.52/0.46/0.44, distinct doors/TV 7/4, 8/5, 3/1. As Task 5 was
 * first committed (before its focal frame started clear of the switch) the table read, 12/18/24: below 40"
 * 1.09/2.29/5.40, none below 40" 0.45/0.09/0, accidental 0.08/0.12/0.25, cut off 0.15/0.53/0.48, structure
 * 0.79/0.39/0.38, doors within 1" 0.52/0.56/0.60, doors within 3" 0.77/0.84/0.82, distinct doors 8/9/3. After
 * Task 4 (a soft cost and a score term for frames centred under the low line, 40" for a 58" centreline) the table read,
 * 12/18/24: below 40" 1.22/3.40/5.72, none below 40" 0.44/0.04/0, accidental 0.10/0.09/0.34, cut off 0.12/0.47/0.94,
 * structure 0.79/0.38/0.37, doors within 1" 0.46/0.52/0.66, doors within 3" 0.80/0.88/0.88, TV within 3"
 * 0.55/0.37/0.47, distinct doors 5/9/4. After Task 3 (region plans centre the frames' visual
 * centre on the line) the table read, 12/18/24: below 40" 1.34/4.03/7.17, none below 40" 0.39/0.03/0, accidental
 * 0.08/0.10/0.32, cut off 0.15/0.40/1.06, lowest 17/13/10.75", structure 0.81/0.37/0.60, banded TV 0.66/0.13/0.38, doors
 * within 1" 0.49/0.49/0.72, TV within 3" 0.48/0.63/0.21, distinct doors 6/10/4. Before Task 3 the table read,
 * 12/18/24: below 40" 1.38/4.13/7.42, accidental 0.14/0.11/0.34, cut off 0.13/0.45/1.13, structure 0.75/0.38/0.60, doors within 1" 0.22/0.33/0.52, doors within 3"
 * 0.58/0.66/0.77, distinct doors 7/8/5. (After Task 1, before Task 2: below 40" 1.40/4.08/7.19, accidental
 * 0.14/0.04/0.36, cut off 0.11/0.53/1.33, structure 0.75/0.38/0.43, lowest 17/13/9".)
 *
 * Task 13 re-measured the tree: the table below agrees with it (accidental at 18 frames is 0.098, shown as 0.10), and every
 * assertion in "prints the baseline" is now within 0.01 of the measured value, except two with no headroom (accidental at
 * 24 frames at most 0.05, measured 0.0476; below 40" at 18 frames at most 1.85, measured 1.84). The plan's final targets,
 * met or not, are in docs/spikes/salon-arrange-quality.md. The final review's clean-up (tie-breaks, one helper for "under
 * the piece", the pool memo, the focal-piece weight removed) changed no layout: every pool and every number is the same.
 *
 * Final review, Part B: `cleanFirst` holds an off-centre layout with a low frame to the same rule as a centred one, judges
 * "centred" against the plan's clamped anchor, and the thin-pool extension is removed. No first three layouts of any pool
 * and no Salon fixture's seeds 0-4 changed; between the doors at 12 frames mix 0 swaps its last two entries; six pools
 * lose their extension layouts (18 mix 1, 2, 3 right of the door 4 -> 3, 7 -> 6, 4 -> 3; 24 mix 1 between the doors 7 -> 5
 * and right of the door 7 -> 6). Numbers moved, old -> new: at 18 frames below 40" 1.8419 -> 1.7972, none below 40"
 * 0.1953 -> 0.1977, accidental 0.0982 -> 0.1042, banded TV 0.2232 -> 0.25, TV within 1" 0.1607 -> 0.2083, TV within 3"
 * 0.7054 -> 0.6875, distinct TV 4 -> 3, with-TV within 3" 0.11 -> 0.13; at 24 frames below 40" 4.8810 -> 4.8778, none
 * below 40" 0.0136 -> 0.0222, accidental 0.0476 -> 0.0556, cut off 0.5952 -> 0.6333, TV within 1" 0.1905 -> 0.1667, TV
 * within 3" 0.5238 -> 0.50, with-TV within 3" 0.05 -> 0.06. The table below is after Part B.
 *
 * Baseline (printed by the "prints the baseline" tests, whole-wall numbers; areas are "between-doors" = doors,
 * "right-of-door" = TV). The centre is measured on the frames alone, by the controller's ruling, which deviates from
 * Part 1 "Centre" of the plan (it counts the TV); the with-TV numbers are printed as well, and no assertion uses them:
 *
 *   frames                                   12       18       24
 *   mean frames centred below 40"           0.66     1.80     4.88
 *   layouts with none below 40"             0.72     0.20     0.02
 *   layouts with an accidental bottom run   0.06     0.10     0.06    (18: 0.104)
 *   mean frames cut off from their cluster  0.02     0.39     0.63    (max 1 / 3 / 5)
 *   lowest bottom, fixed mix                17"      13"      11"
 *   structure at seed 0                     0.46     0.35     0.28
 *   banded share of the pool   doors / TV   0.18/0.71  0/0.25   0/0.33
 *   centre of frames within 1" doors / TV   0.59/0.65   0.59/0.21 0.61/0.17
 *   centre of frames within 3" doors / TV   0.76/0.68   0.85/0.69 0.67/0.50
 *   (with the TV counted, reported only)
 *   centre within 1"           doors / TV   0.59/0.03   0.59/0.04 0.61/0
 *   centre within 3"           doors / TV   0.76/0.06   0.85/0.13 0.67/0.06
 *   distinct layouts (smallest over mixes)  10 / 3    6 / 3    3 / 1   (doors / TV; pool sizes are the same)
 *   right of the door, 18 frames only: within 3" over the first three of each pool 0.67 (8 of 12); layouts within 1"
 *   over the four mixes 3
 *   (between the doors, the box off the plan's axis, horizontally; printed only, added after the final review)
 *   seed 0 per mix                          13.1/3.3/0.3/13.6"  3.8/3.1/1.0/0.1"  0.0/0.8/0.0"
 *   pool mean                               4.5"     1.7"     0.4"
 *   pool within 3"                          0.40     0.76     1.00
 *   (the plan's base, between the doors at 12: seed 0 3.6/0.0/0.0/0.1", mean 2.2", within 3" 0.57. Right of the door the
 *   axis is the TV's centre line, which the frames stand beside: printed, but no centring measure.)
 *
 * Need against clear wall at or above 34" (centreline - 24"), square inches, "need" being the frames with
 * half a gap around each. Clear wall is 3,367 (doors) and 3,409 (TV), 6,776 together.
 *
 *   12 frames  doors 1,500-1,655   TV 1,428-2,024
 *   18 frames  doors 2,177-2,711   TV 2,608-3,244
 *   24 frames  doors 2,487-3,405   TV 3,004-3,852   (the fixed 24-frame mix needs more than the clear wall in both areas)
 *
 * 24 frames exceed the room's eye-level wall: the fixed mix needs 7,257 sq in against 6,776 of clear wall at or above
 * 34", so its 24-frame targets are not reachable here by any split or plan (accepted in Task 9; do not chase them).
 *
 * One 24-frame random mix (index 3) cannot be arranged by the app at all today (the TV area is blocked; it needs 106% of
 * the room's eye-level wall, 7,179 of 6,776 sq in), so it is
 * left out of the 24-frame numbers; `UNARRANGEABLE` below may shrink, never grow. No bound was exceeded, so none was
 * raised. A test asserts that mix still fails, so a mix that starts to arrange must be taken off the list on purpose.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { sx } from '@salon/geometry';
import { distribute, distributeAreas, validatePlacements, type LayoutItem, type Placement } from '../src';
import { boundsOf, separation, type Box } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { lines } from '../src/salon/shape';
import { CENTRE_WARN } from '../src/salon/tuning';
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
  randomMix,
  readingOrderOf,
  repairNeeded,
  type AreaRun,
} from './exampleRoom';
import { boxesOf, distinctCount, formatSummary, measureLayout, sameLayout, summarise, type MeasureContext } from './metrics';

declare const console: { log(...args: unknown[]): void };

const IN = 16;
const GAP = 2 * IN;
const ANCHOR = 58 * IN;
const box = (x: number, y: number, w: number, h: number) => ({ x: x * IN, y: y * IN, w: w * IN, h: h * IN });
const Q = 2; // the app's quantum: 1/8"
const ctx: MeasureContext = { gap: GAP, q: Q, anchorY: ANCHOR, focal: null };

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

  /** The harness's pools are the ones distributeAreas picks from, for seeds 0 to 2: same items, same count, same placements. */
  function expectPoolsEqualDistributeAreas(items: ReturnType<typeof exampleItems>): void {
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
  }

  it.each([12, 18, 24] as const)('%i frames: the harness pools are the pools distributeAreas builds', { timeout: 300_000 }, (n) => {
    expectPoolsEqualDistributeAreas(exampleItems(EXAMPLE_MIXES[n][0]!));
  });

  it('a mix whose first split leaves an area without a layout is repaired as distributeAreas repairs it', { timeout: 300_000 }, () => {
    // 24 frames from randomMix(24, 24101): the split's first try fails in one area, a piece moves to the other, and it arranges.
    // (A salon area fails only when its pool is empty, so a non-empty pool in every area means distributeAreas succeeds too.)
    const items = exampleItems(randomMix(24, 24101));
    expect(repairNeeded(items)).toBe(true);
    expectPoolsEqualDistributeAreas(items);
  });
});

describe('example room: Shuffle', () => {
  it('walks one pool when the app re-orders the pieces between runs', { timeout: 300_000 }, () => {
    // Each area as a single zone, as the app runs it after the first arrange: before every Shuffle the pieces are
    // handed over in reading order of where they hang now.
    for (const mix of EXAMPLE_MIXES[12]) {
      for (const { id, items } of exampleRuns(exampleItems(mix))) {
        const spec = EXAMPLE_SPECS.find((s) => s.id === id)!;
        const run = (order: LayoutItem[], seed: number) => {
          const r = distribute(order, EXAMPLE_OBSTACLES, spec.rect, { ...EXAMPLE_OPTS, anchorY: spec.anchorY, seed });
          if (!r.ok) throw new Error('expected a success');
          return r;
        };
        let order = items;
        const first = run(order, 0);
        const count = first.variants!.count;
        const layouts: Box[][] = [];
        for (let s = 0; s < count; s++) {
          const r = s === 0 ? first : run(order, s);
          expect(r.variants!.count, `${id} seed ${s}`).toBe(count);
          const at = new Map(r.placements.map((p) => [p.id, p]));
          layouts.push(items.map((it) => ({ x: at.get(it.id)!.x, y: at.get(it.id)!.y, w: it.w, h: it.h })));
          order = readingOrderOf(order, r.placements);
        }
        expect(distinctCount(layouts), id).toBe(count);
        for (let i = 1; i < layouts.length; i++) expect(sameLayout(layouts[i - 1]!, layouts[i]!), `${id} ${i}`).toBe(false);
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

  describe('accidentalRuns', () => {
    // A chain: frames side by side on one bottom line, each facing the next within 3 gaps (6"); here 2" apart.
    const row = (y: number, sizes: ReadonlyArray<readonly [number, number]>, x0 = 0) => {
      let x = x0;
      return sizes.map(([w, h]) => {
        const b = box(x, y, w, h);
        x += w + 2;
        return b;
      });
    };
    const cluster = box(0, 60, 100, 10); // sets the layout's width to 100"
    const count = (frames: ReturnType<typeof box>[], c = ctx) => measureLayout([...frames, cluster], c).accidentalRuns;

    it('counts the owner\'s example: 16x20, 18x24, 20x24 on one bottom line (two share a height)', () => {
      expect(count(row(30, [[16, 20], [18, 24], [20, 24]]))).toBe(1);
    });

    it('counts 5x7, 5x7, 11x14 side by side', () => {
      expect(count(row(30, [[5, 7], [5, 7], [11, 14]]))).toBe(1);
    });

    it('does not count three frames of one height, or only two frames', () => {
      expect(count(row(30, [[8, 10], [8, 10], [8, 10]]))).toBe(0);
      expect(count(row(30, [[8, 10], [8, 12]]))).toBe(0);
    });

    it('does not count scattered frames that share a bottom line but do not face each other', () => {
      expect(count([box(0, 30, 6, 8), box(30, 30, 6, 10), box(60, 30, 6, 12)])).toBe(0);
    });

    it('breaks a line into chains and judges each: two frames, a gap, then three', () => {
      const frames = [...row(30, [[6, 8], [6, 10]]), ...row(30, [[6, 8], [6, 10], [6, 12]], 40)];
      expect(count(frames)).toBe(1);
    });

    it('does not count a row resting on the focal piece\'s keep-out top (piece top 56" + clearance 6" = 62")', () => {
      const tv = { box: box(0, 28, 40, 28), clearance: 6 * IN };
      const rest = row(62, [[6, 8], [6, 10], [6, 12]]);
      expect(count(rest, { ...ctx, focal: tv })).toBe(0);
      expect(count(rest)).toBe(1); // the same row with nothing under it is an accident
      expect(count(row(63, [[6, 8], [6, 10], [6, 12]]), { ...ctx, focal: tv })).toBe(1); // 1" above the keep-out: not resting on it
    });

    it('does not count a symmetric row: 8x10, 12x12, 12x12, 8x10', () => {
      expect(count(row(30, [[8, 10], [12, 12], [12, 12], [8, 10]]))).toBe(0);
      expect(count(row(30, [[8, 10], [12, 12], [12, 12], [8, 12]]))).toBe(1); // one frame taller: no longer symmetric
    });

    it('does not count a chain spanning 0.8 of the layout\'s width or more', () => {
      // Three 28" frames and two 2" gaps span 88" of 100".
      expect(count(row(30, [[28, 8], [28, 10], [28, 12]]))).toBe(0);
      // 76" is under 0.8.
      expect(count(row(30, [[24, 8], [24, 10], [24, 12]]))).toBe(1);
    });

    it('puts bottoms one quantum apart on one line and two quanta apart on different lines', () => {
      const at = (dy: number) => {
        const [a, b, c] = row(30, [[6, 8], [6, 10], [6, 12]]);
        return [a!, { ...b!, y: b!.y + dy }, c!];
      };
      expect(count(at(Q))).toBe(1);
      expect(count(at(2 * Q))).toBe(0);
    });
  });

  it('centreOffset is the area-weighted centre of the frames alone, less the anchor; the focal piece only moves centreOffsetWithFocal', () => {
    // One 10" square at centre 60": 2" above the anchor.
    const one = measureLayout([box(0, 55, 10, 10)], ctx);
    expect(one.centreOffset).toBe(2 * IN);
    expect(one.centreOffsetWithFocal).toBe(2 * IN);
    // Two frames, areas 100 and 300 sq in, at centres 50" and 70": (5000 + 21000) / 400 = 65" -> 7" above.
    expect(measureLayout([box(0, 45, 10, 10), box(20, 65, 30, 10)], ctx).centreOffset).toBe(7 * IN);
    // A TV of the same area with its centre at 40" does not change centreOffset; counted, it pulls the centre down to 50".
    const tv = { box: box(20, 35, 10, 10), clearance: GAP };
    const withTv = measureLayout([box(0, 55, 10, 10)], { ...ctx, focal: tv });
    expect(withTv.centreOffset).toBe(2 * IN);
    expect(withTv.centreOffsetWithFocal).toBe(-8 * IN);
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
 * (arranging more mixes); it must never grow. 24 frames, mix 3 (three 24x30s, six 16x20s, six 11x14s and smaller): its
 * frames need 7,179 sq in, 106% of the room's 6,776 sq in of eye-level wall, and the TV area's share has no layout.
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

  it('every mix listed as unarrangeable still fails', () => {
    const arranges = UNARRANGEABLE[n].filter((m) => !failed.includes(m));
    expect(arranges, `mix ${arranges.join(', ')} now arranges: remove it from UNARRANGEABLE on purpose, so it joins the numbers knowingly`).toEqual([]);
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

  it('scores the lines of every layout as it scores the layout mirrored left to right', () => {
    // An accident is only along the bottom: nothing in `lines` may tell left from right.
    for (const runs of runsPerMix) {
      for (const run of runs) {
        for (const layout of run.pool.layouts) {
          const frames = boxesOf(layout);
          const mirrored = frames.map((f) => ({ ...f, x: -f.x - f.w }));
          expect(lines(mirrored, run.env.gap, run.env.q)).toBe(lines(frames, run.env.gap, run.env.q));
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
    // The owner's "edge gaps the same": how far each layout's box sits off the plan's axis, printed, not asserted. Right
    // of the door the axis is the TV's centre line (the frames stand beside it), so there it is no centring measure.
    for (const id of EXAMPLE_SPECS.map((s) => s.id)) {
      const areaRuns = runsPerMix.map((runs) => runs.find((r) => r.id === id)).filter((r) => r !== undefined);
      const offOf = (run: AreaRun, l: AreaRun['pool']['layouts'][number]): number => {
        const bb = boundsOf(l.frames)!;
        return Math.abs(bb.x + bb.w / 2 - run.plan.axisX) / IN;
      };
      const seed0 = areaRuns.map((run) => offOf(run, run.pool.layouts[0]!).toFixed(1));
      const all = areaRuns.flatMap((run) => run.pool.layouts.map((l) => offOf(run, l)));
      const meanOff = all.reduce((a, b) => a + b, 0) / all.length;
      const within3 = all.filter((o) => o <= 3).length / all.length;
      lines.push(`  ${id}, box off the plan's axis: seed 0 per mix ${seed0.join(' / ')}"; pool mean ${meanOff.toFixed(1)}", within 3" ${within3.toFixed(2)}`);
    }
    console.log(lines.join('\n'));

    // Task 13: every bound below is the value measured, rounded to 0.01 (ceilings up, floors down), unless a comment
    // says it is looser; the plan's final target for each is named beside it and set out in docs/spikes/salon-arrange-quality.md.
    // Mean frames centred below 40": the targets are at most 1.5 at 18 frames and 4 at 24 (not met: 1.80 and 4.88).
    // After the final review (thin-pool extension removed) 1.7972 and 4.8778, pinned at 1.80 and 4.88 (were 1.85, 4.89).
    expect(s.meanCentreBelow40).toBeLessThanOrEqual({ 12: 0.66, 18: 1.8, 24: 4.88 }[n]);
    // Task 5: the focal frame and gravity. The brief's target is a mean of at most 1.5 frames centred below 40" at 18
    // frames; this is the bound measured after Task 5 (2.29, rounded up to 2.5; it was 3.40). Task 7 measured 2.09 (1.99
    // after Task 6): at 18 frames right of the door the pools are greedy layouts and blocks too tall to centre beside the
    // TV, which the beside levels do not lift; Task 9 (fit) owns the rest. Task 9 measured 1.80 (layouts with frames
    // under the TV are dropped from a pool that has others: mix 1 right of the door), asserted at 1.85. Task 11's pool
    // extension measured 1.84 (the layouts it adds at the end of three thin pools right of the door hang lower); the
    // final review removed the extension, and it is 1.80 again (1.7972).
    // Task 9: plan by fit. The brief's targets are no frame's bottom under 20" in any layout of the fixed 18-frame mix, and
    // a mean of at most 4 frames centred below 40" at 24 frames. Task 9 committed only Salon's region choice by fit, which
    // changes no plan on the example room; sharing pieces between areas by eye-level wall moved both numbers the wrong way
    // (lowest 10", 8.17 below 40" at 24: the fixed 24-frame mix needs 7,257 sq in against 6,776 of eye-level wall, so
    // whichever area gets more overflows, and between the doors it fails and repair moves three frames beside the TV).
    // These are the values measured (13" and 5.16, rounded). The 24-frame target is accepted as unreachable in this room
    // (see the header); the split by eye-level wall stays out.
    if (n === 18) expect(s.lowestBottomFixed).toBeGreaterThanOrEqual(13 * IN);
    // Task 11 measured 4.88 (beside the TV, layouts with a frame standing apart are dropped when three looks hold
    // together: random mix 1 right of the door 16 -> 7), asserted at 4.9 then, 4.89 in Task 13 (in the line above).
    // Task 4, then Task 5, then Task 7: the brief's target is no frame centred below 40" in 90% of wall layouts at 12
    // frames; this is the floor measured after Task 7 (0.63, rounded down to 0.60; 0.51 after Task 6, 0.53 after Task 5's
    // fix round, 0.44 after Task 4). Right of the door the low layouts left are greedy ones and blocks too tall to
    // centre; between the doors Task 8 (banded share) and Task 9 (fit) own the rest.
    // Task 8 measured 0.71 (banded clusters beside the switch lift clear of the low line; columns beside the TV may end
    // under the row above instead of standing on the TV's bottom line), asserted at 0.70; 0.71 in Task 13 (measured
    // 0.7152). The target of 0.9 is not met.
    if (n === 12) expect(s.shareNoLow).toBeGreaterThanOrEqual(0.71);
    // Task 6: lines that run through, not accidental ones. The brief's target is at most 0.10 of wall layouts with an
    // accidental bottom run at every frame count; these are the ceilings measured after Task 6, rounded up (0.08, 0.11
    // and 0.08; they were 0.11, 0.13 and 0.24), at 24 frames tightened to Task 7's 0.04 (blocks beside the TV no longer
    // stand on its bottom line). Task 8 (banded share: lined layouts in every pool; the runs left are greedy top rows
    // of small frames resting on the base) owns the rest.
    // Task 8 measured 0.06, 0.104 and 0.04; at 18 frames the ceiling was 0.11, short of the target 0.10 by one layout in
    // 96. Task 11's pools measure 0.098 there, so Task 13 pins the target, 0.10, at 18 frames (0.06 at 12, measured
    // 0.056). At 24 frames 0.05 is the target and the value was 0.0476.
    // Final review: the thin-pool extension is removed (its ruling: the layouts it added were mostly ones nobody would
    // hang). Its layouts had no accidental run, so with them gone the share of layouts with one rises: 0.098 -> 0.104 at
    // 18 (18 mix 1, 2, 3 right of the door lose a layout each) and 0.0476 -> 0.0556 at 24 (24 mix 1 loses two between the
    // doors and one right of the door). Both targets are now missed by those fractions; no first three layouts changed.
    expect(s.accidentalShare).toBeLessThanOrEqual({ 12: 0.06, 18: 0.11, 24: 0.06 }[n]);
    // Frames cut off from their cluster: the targets are none in any layout at 12 frames (not met: one layout has one,
    // max 1) and a mean of at most 1 at 18 (met: 0.39). At 24, 0.5952 -> 0.6333 after the final review removed the
    // extension (its layouts in 24 mix 1 had few or none cut off), pinned at 0.64 (was 0.6).
    expect(s.meanCutOff).toBeLessThanOrEqual({ 12: 0.02, 18: 0.4, 24: 0.64 }[n]);
    expect(s.maxCutOff).toBeLessThanOrEqual({ 12: 1, 18: 3, 24: 5 }[n]);
    expect(Object.values(s.poolSize).every((p) => p >= 1)).toBe(true);
    // Layouts are measured on the boxes the pool holds.
    expect(boxesOf(runsPerMix[0]![0]!.pool.layouts[0]!)).toHaveLength(runsPerMix[0]![0]!.items.length);
    // Task 3: between the doors (a region plan) the frames' visual centre is on the centreline. These are the floors
    // measured after Task 3, rounded down (within 3" 0.75 at 12 and 0.85 at 18, within 1" 0.49 at both); Task 8 owns the
    // higher targets (within 3" 0.85, within 1" 0.8).
    // At 24 frames, by explicit ruling in Task 6 an exception to "never below the previous assertion" (0.70): the
    // between-the-doors pool is over capacity there (its layouts fill the area from its top down to 14-20"), so whether
    // the third look of a pool of three ends 2.97" or 3.41" low decides the share. Task 6 measured 0.67; Task 9 (plan by
    // fit) owns getting it back.
    // Task 8 (banded clusters slide sideways past the switch, or lift up to 3" clear of the low line) re-measured them:
    // within 3" 0.76 and 0.85, within 1" 0.59 and 0.59 at 12 and 18, asserted rounded down. The brief's 0.8 within 1"
    // is not reached: between the doors a banded cluster on the line fits only left of the switch, and at 18 frames none
    // fits at all (9 frames need about 62" of height in the 38.75" left of the switch); Task 9 (fit) and Task 13 own it.
    // Task 13: within 3" at 12, 18 and 24 frames is asserted at 0.76, 0.85 and 0.66 (measured 0.7608, 0.8528, 0.6667), within
    // 1" at 12 and 18 at 0.59 and 0.58 (0.5912, 0.5882). The targets are within 1" in 80% at 12 and 18 (not met) and
    // within 3" in 70% at 24 (not met).
    if (n === 24) expect(s.within3['between-doors']).toBeGreaterThanOrEqual(0.66);
    else {
      expect(s.within3['between-doors']).toBeGreaterThanOrEqual({ 12: 0.76, 18: 0.85 }[n]);
      expect(s.within1['between-doors']).toBeGreaterThanOrEqual({ 12: 0.59, 18: 0.58 }[n]);
    }
    // Task 8: banded layouts in both areas' pools at 12 frames, and structure at seed 0. The brief's targets are a banded
    // share of 0.25 in each area and structure 0.5. Measured 0.18 between the doors (0.06 before), 0.59 right of the
    // door; asserted rounded down. Between the doors the 7-frame mixes have at most one
    // banded layout that clears the switch without hanging a frame at knee height; Task 11 (pool diversity) owns the rest.
    if (n === 12) {
      // Task 13: 0.18 and 0.71 (measured 0.1838 and 0.7125); the target 0.25 is not met between the doors.
      expect(s.bandedShare['between-doors']).toBeGreaterThanOrEqual(0.18);
      expect(s.bandedShare['right-of-door']).toBeGreaterThanOrEqual(0.71);
      // By the Task 8 review's explicit ruling (centred beats lined) structure at seed 0 is asserted at its measured 0.46,
      // rounded down, under the brief's 0.5: a banded layout slid more than 3" further off the axis than the best greedy
      // one no longer leads (`centredFirst`), and on random mix 1 that puts a less structured greedy layout at seed 0.
      expect(s.structureSeed0).toBeGreaterThanOrEqual(0.46); // Task 13: measured 0.4639
      // Task 11: a thin pool packs as many variants again. The brief's target is at least 8 distinct layouts in every area
      // pool at 12 frames, and lined and organic layouts in each. Between the doors the smallest pool is 10. Right of the
      // door it is 3 (random mix 2: three 8x10s and two 24x30s, which no greedy variant fits beside the TV, first or
      // extended; the banded shapes give three): asserted at that. Task 13: not met beside the TV, and in that pool (mix 2)
      // every layout is banded, so lined and organic layouts are not both there; at wall level (the product of the two
      // areas' pools) the smallest is 16 x 3 = 48 layouts, over the fallback's 8. Between the doors 10 is measured.
      expect(s.distinct['between-doors']).toBeGreaterThanOrEqual(10);
      expect(s.distinct['right-of-door']).toBeGreaterThanOrEqual(3);
      for (const share of Object.values(s.bandedShare)) expect(share).toBeLessThan(1);
    }
    // Task 7: right of the door (beside the TV) a block is also tried with the frames' visual centre on the centreline,
    // and the row above the TV centred as well as bottom-aligned; the score chooses. The brief's target is within 3" in
    // 60% of the area's layouts at 12 and 18 frames, measured on the frames alone; these are the floors measured after
    // Task 7's fix round, rounded down to 0.05 (0.66 and 0.72); Task 13 asserts 0.67 and 0.70 (measured 0.6792, 0.7054):
    // the target is met. Final review: with the extension removed 0.7054 -> 0.6875 at 18 (the three layouts it added
    // right of the door were all within 3"), pinned at 0.68; the target, 0.6, is still met.
    if (n !== 24) expect(s.within3['right-of-door']).toBeGreaterThanOrEqual({ 12: 0.67, 18: 0.68 }[n]);
    // Task 11 review: pool rules beside the TV (heldTogether, cleanFirst; the extension's tail until the final review)
    // must not quietly take centring away there. At 18 frames: within 1" over every layout, within 3" over the first three
    // of each pool (a share of 12), and layouts within 1" counted over the four mixes. Floors at the values measured after
    // Task 11; within 1" tightened after the final review (0.1607 -> 0.2083: the extension's layouts were none within 1").
    if (n === 18) {
      const tvRuns = runsPerMix.map((runs) => runs.find((r) => r.id === 'right-of-door')).filter((r) => r !== undefined);
      const off = (run: AreaRun, l: AreaRun['pool']['layouts'][number]): number => Math.abs(compositionCentreY(boxesOf(l)) - run.env.anchorY);
      const firstThree = tvRuns.flatMap((run) => run.pool.layouts.slice(0, 3).map((l) => off(run, l)));
      const all = tvRuns.flatMap((run) => run.pool.layouts.map((l) => off(run, l)));
      const firstThreeWithin3 = firstThree.filter((o) => o <= 3 * IN).length / 12;
      const within1Count = all.filter((o) => o <= IN).length;
      console.log(`  right of the door: within 3" over the first three of each pool ${firstThreeWithin3.toFixed(2)}; layouts within 1" ${within1Count}`);
      expect(s.within1['right-of-door']).toBeGreaterThanOrEqual(0.2); // final review: measured 0.2083 (Task 13: 0.1607)
      expect(firstThreeWithin3).toBeGreaterThanOrEqual(0.66); // Task 13: measured 0.6667 (8 of 12)
      expect(within1Count).toBeGreaterThanOrEqual(3);
    }
  });

  it('right of the door (a plan beside the TV): warns off-centerline only when no layout in the pool is centred', { timeout: 300_000 }, () => {
    // Task 7: beside the TV one of the levels a block is tried at puts the frames' visual centre on the line, so a pool
    // with a layout centred within 3" never warns, whichever layout the seed picks (the chosen one may relate to the TV
    // instead). Only a pool with no centred layout warns, every seed, by the chosen layout's own distance.
    runsPerMix.forEach((runs, k) => {
      const tv = runs.find((r) => r.id === 'right-of-door');
      if (tv === undefined) return;
      expect(tv.plan.mode).toBe('beside');
      const offsets = tv.pool.layouts.map((l) => compositionCentreY(boxesOf(l)) - tv.env.anchorY);
      const centred = offsets.some((o) => Math.abs(o) <= CENTRE_WARN);
      const items = exampleItems(EXAMPLE_MIXES[n][mixOf[k]!]!);
      const count = tv.pool.layouts.length;
      for (let seed = 0; seed < count; seed++) {
        const real = distributeAreas(items, EXAMPLE_OBSTACLES, EXAMPLE_SPECS.map((spec) => ({ ...spec, seed })), { ...EXAMPLE_OPTS, seed });
        if (!real.ok) throw new Error('distributeAreas failed');
        const area = real.areas.find((a) => a.id === tv.id)!;
        expect(area.variants).toEqual({ index: seed, count });
        const codes = area.warnings.map((w) => w.code);
        expect(codes, `mix ${mixOf[k]} seed ${seed}`).toEqual(centred ? [] : ['off-centerline']);
      }
    });
  });
});
