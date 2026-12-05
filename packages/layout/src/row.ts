/**
 * Row mode: every item on one horizontal line, left to right: in input order at seed 0 (steps 1-6), in other orders
 * at other seeds (step 7).
 *
 * All arithmetic is in integer sixteenths and every placement lands on the
 * quantum grid (multiples of `opts.quantum`, default 2), so nothing is rounded
 * after the fact.
 *
 * 1. Vertical. The row's band is as tall as the tallest item. It is centered on
 *    `anchorY` (or the zone's vertical center) and clamped into the zone; a
 *    clamp adds an `off-centerline` warning. Each item's y then follows from
 *    `rowAlign` (shared center line, shared top edge or shared bottom edge),
 *    snapped to the nearest grid line that keeps the item inside the zone. An
 *    item with no such grid line (taller than the zone) is a fit failure with
 *    `overflowH`.
 *
 * 2. Blocked intervals. With every y fixed, an obstacle matters to an item only
 *    if their vertical gap is below the obstacle's clearance. Each such
 *    obstacle forbids the item's left edge from the open interval
 *    (obstacle.left - clearance - item.w, obstacle.right + clearance). This is
 *    the validator's `separation` rule solved for x.
 *
 * 3. Greedy pass from a start x. The cursor starts at the start x. Each item
 *    takes the first grid x at or after the cursor that is outside all of its
 *    blocked intervals (jumping to obstacle.right + clearance when blocked),
 *    then the cursor moves to item.right + gap. Each item gets the earliest x
 *    its predecessor allows, so the pass from the zone's left edge is the
 *    tightest in-order row there is: if that one runs past the zone's right
 *    edge, nothing fits and the result is a failure.
 *
 * 4. Centering. The pass is repeated from every grid x, left to right, until a
 *    start no longer fits (later starts only push items further right). The run
 *    kept is the one whose span (first item's left to last item's right) is
 *    closest to centered in the zone; ties go to the shorter span, then to the
 *    leftmost start. With nothing in the way this is the packed row centered in
 *    the zone with gaps of exactly `gap` (rounded up to the grid when `gap` is
 *    not a multiple of the quantum).
 *
 * 5. Failure. When the same items fit the zone with no obstacles in it (the
 *    tallest fits and the packed row is no wider than the zone), obstacles
 *    alone are to blame: the reason is 'blocked' and the overflow is 0/0, as
 *    in Grid. Otherwise the reason is 'overflow': `overflowW` is how far the
 *    left-edge pass WITH NO OBSTACLES runs past the zone's right edge. That is
 *    never less than sum(widths) + gaps - zone width, and it counts what the
 *    grid costs (a width off the grid pushes the next item to the next grid
 *    line), so a zone made wider by `overflowW`, and taller by `overflowH`,
 *    holds the row when nothing else is in the way. `unplaced` lists
 *    the items of that pass that ended past the edge (or, for a height failure,
 *    the items that are too tall). `gapThatFits` is found by binary search over
 *    smaller grid gaps with the same left-edge pass, which is valid because a
 *    smaller gap never moves any item right.
 *
 * 6. Clear-region fallback. Steps 1-4 are the first choice and are kept whenever they give one
 *    unbroken row, or an acceptable split (below). Otherwise the row is tried UNBROKEN inside a
 *    clear region of the zone (regions.ts), in this order:
 *      (a) at the first choice's own heights, inside the widest clear region that the row's band
 *          passes through (ties: larger region, then leftmost), centered in that region;
 *      (b) inside the clear region that lets the row sit nearest the centerline: the band is
 *          centered on `anchorY` clamped into the region. Ties go to a row above the centerline
 *          before one below it, then to the region whose own vertical center is nearest `anchorY`,
 *          then the larger region, then the leftmost. The result
 *          carries an `off-centerline` warning with the distance.
 *    A split row is acceptable when it has at most MAX_RUNS runs, no run shorter than
 *    MIN_RUN_PIECES and no two runs further apart than 1/MAX_RUN_SEPARATION_DIVISOR of the zone's
 *    width. An unacceptable split is still returned when no clear region holds the whole row.
 *    A failure therefore means: the row does not flow along the centerline AND no clear region
 *    holds it unbroken. `gapThatFits` counts a gap at which either becomes true, and the failure
 *    carries `largestClear` and `needed` (the packed row: its width on the grid by the tallest item).
 *
 * 7. Pool (look/grid.ts `pooledRow`). Steps 1-6, in input order, are today's layout, and seed 0 always gives it. The
 *    same steps run again on seeded orders that alternate larger and smaller pieces; the valid, distinct results are
 *    scored (look/score.ts `scoreLook`) and walked after today's. The result carries `variants`, and `seed mod count`
 *    picks the layout. A failure is today's: no other order is tried. `opts.spread` is ignored.
 *
 * Deterministic by construction.
 */
import { sx, type Rect } from '@salon/geometry';
import { pooledRow } from './look/grid';
import { clearRegions, inchesText, largestClear } from './regions';
import type { LayoutFailure, LayoutFn, LayoutItem, LayoutWarning, Obstacle, Placement } from './types';

const DEFAULT_QUANTUM = 2;

/** A row that obstacles split into more runs than this is tried unbroken in a clear region instead. */
export const MAX_RUNS = 2;
/** A split is poor when it leaves a run of fewer pieces than this (a piece on its own beside an obstacle). */
export const MIN_RUN_PIECES = 2;
/** A split is poor when two runs are further apart than the zone's width divided by this (a third of it). */
export const MAX_RUN_SEPARATION_DIVISOR = 3;

type Align = 'center' | 'top' | 'bottom';

/** Left-edge x values strictly between `lo` and `hi` are too close to an obstacle. */
interface Blocked {
  readonly lo: number;
  readonly hi: number;
}

/** One item with its settled y and the x intervals its left edge must avoid. */
interface Slot {
  readonly item: LayoutItem;
  readonly y: number;
  readonly blocked: Blocked[];
}

interface Run {
  readonly placed: { readonly slot: Slot; readonly x: number }[];
  /** Left edge of the first item and right edge of the furthest-right item. */
  readonly first: number;
  readonly end: number;
}

// `+ 0` turns a -0 from Math.ceil/floor into 0 so results compare equal.
const ceilTo = (v: number, q: number): number => Math.ceil(v / q) * q + 0;
const floorTo = (v: number, q: number): number => Math.floor(v / q) * q + 0;

interface Vertical {
  readonly rows: { readonly item: LayoutItem; readonly y: number }[];
  readonly clamped: boolean;
  /** Twice the band's vertical center after the clamp, before any snapping to the grid. */
  readonly center2: number;
  /** Largest amount by which an item cannot be fitted into the zone's height. */
  readonly overflowH: number;
  readonly tooTall: string[];
}

function placeVertically(
  items: readonly LayoutItem[],
  zone: Rect,
  align: Align,
  wantCenter2: number,
  q: number,
): Vertical {
  let bandH = 0;
  for (const item of items) bandH = Math.max(bandH, item.h);
  const zoneTop = zone.y + zone.h;

  // Doubled coordinates keep half-sixteenths exact.
  const wantBottom2 = wantCenter2 - bandH;
  const minBottom2 = 2 * zone.y;
  const maxBottom2 = 2 * (zoneTop - bandH);
  const bandBottom2 = Math.max(minBottom2, Math.min(maxBottom2, wantBottom2));
  const clamped = bandBottom2 !== wantBottom2;

  const yMin = ceilTo(zone.y, q);
  const rows: { item: LayoutItem; y: number }[] = [];
  const tooTall: string[] = [];
  let overflowH = 0;
  for (const item of items) {
    const yMax = floorTo(zoneTop - item.h, q);
    if (yMax < yMin) {
      tooTall.push(item.id);
      // How far past the zone's top the item reaches from the lowest grid line in it: its
      // excess height, plus what an off-grid bottom edge costs. A zone that much taller holds it.
      overflowH = Math.max(overflowH, yMin + item.h - zoneTop);
      continue;
    }
    const ideal2 =
      align === 'bottom'
        ? bandBottom2
        : align === 'top'
          ? bandBottom2 + 2 * (bandH - item.h)
          : bandBottom2 + bandH - item.h;
    // Nearest grid line, halves rounding up.
    const snapped = Math.floor((ideal2 + q) / (2 * q)) * q + 0;
    rows.push({ item, y: Math.max(yMin, Math.min(yMax, snapped)) });
  }
  return { rows, clamped, center2: bandBottom2 + bandH, overflowH, tooTall };
}

function toSlots(rows: Vertical['rows'], obstacles: readonly Obstacle[]): Slot[] {
  return rows.map(({ item, y }) => {
    const blocked: Blocked[] = [];
    for (const o of obstacles) {
      const gapY = Math.max(y - (o.rect.y + o.rect.h), o.rect.y - (y + item.h));
      if (gapY >= o.clearance) continue; // far enough vertically at any x
      const lo = o.rect.x - o.clearance - item.w;
      const hi = o.rect.x + o.rect.w + o.clearance;
      if (lo < hi) blocked.push({ lo, hi });
    }
    return { item, y, blocked };
  });
}

/** Step 3: earliest in-order positions with the first item at or after `start`. Ignores the zone's right edge. */
function greedyRun(slots: readonly Slot[], start: number, gap: number, q: number): Run {
  const placed: Run['placed'] = [];
  let cursor = start;
  let first = start;
  let end = start;
  for (const slot of slots) {
    const { item, blocked } = slot;
    let x = ceilTo(cursor, q);
    // Every jump lands at or past one interval's end, so this settles within blocked.length rounds.
    for (let moved = true; moved; ) {
      moved = false;
      for (const b of blocked) {
        if (x > b.lo && x < b.hi) {
          x = ceilTo(b.hi, q);
          moved = true;
        }
      }
    }
    if (placed.length === 0) first = x;
    placed.push({ slot, x });
    end = Math.max(end, x + item.w);
    cursor = x + item.w + gap;
  }
  return { placed, first, end };
}

/** Step 4: the fitting run whose span is closest to centered, or null when even the left-edge run overflows. */
function bestRun(slots: readonly Slot[], zone: Rect, gap: number, q: number): Run | null {
  const zoneRight = zone.x + zone.w;
  const zoneCenter2 = 2 * zone.x + zone.w;
  let best: Run | null = null;
  let bestOff = 0;
  let bestSpan = 0;
  for (let start = ceilTo(zone.x, q); ; start += q) {
    const run = greedyRun(slots, start, gap, q);
    if (run.end > zoneRight) break;
    const off = Math.abs(run.first + run.end - zoneCenter2);
    const span = run.end - run.first;
    if (best === null || off < bestOff || (off === bestOff && span < bestSpan)) {
      best = run;
      bestOff = off;
      bestSpan = span;
    }
  }
  return best;
}

/**
 * Largest grid gap below `gap` at which `fits` holds, or null. `fits` must be monotone: a smaller
 * gap never moves any item right, in the zone or in a clear region.
 */
function largestFittingGap(gap: number, q: number, fits: (g: number) => boolean): number | null {
  let hi = Math.ceil(gap / q) - 1; // largest k with k * q < gap
  if (hi < 0 || !fits(0)) return null;
  let lo = 0; // fits(lo * q) holds throughout
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid * q)) lo = mid;
    else hi = mid - 1;
  }
  return lo * q;
}

/** True when the run is broken into too many runs, leaves a short run, or has runs too far apart. */
function poorSplit(run: Run, zone: Rect, gap: number, q: number): boolean {
  let runs = 1;
  let pieces = 0;
  for (const [i, p] of run.placed.entries()) {
    const prev = run.placed[i - 1];
    pieces += 1;
    if (prev === undefined) continue;
    const prevRight = prev.x + prev.slot.item.w;
    if (p.x <= ceilTo(prevRight + gap, q)) continue;
    // An obstacle pushed this item along: a new run starts here.
    runs += 1;
    if (pieces - 1 < MIN_RUN_PIECES) return true;
    if ((p.x - prevRight) * MAX_RUN_SEPARATION_DIVISOR > zone.w) return true;
    pieces = 1;
  }
  if (runs === 1) return false;
  return runs > MAX_RUNS || pieces < MIN_RUN_PIECES;
}

const unblocked = (rows: Vertical['rows']): Slot[] => rows.map(({ item, y }) => ({ item, y, blocked: [] }));

/** True when the packed row is no wider than the region. Nothing is in its way inside a clear region. */
function holdsWidth(slots: readonly Slot[], region: Rect, gap: number, q: number): boolean {
  return greedyRun(slots, ceilTo(region.x, q), gap, q).end <= region.x + region.w;
}

/** A clear region that is tall enough for the row, with the heights the items would get in it. */
interface Home {
  readonly region: Rect;
  readonly slots: Slot[];
  /** Twice the distance of the row's vertical center from the wanted one, signed (positive: above). */
  readonly off2: number;
}

function homes(
  items: readonly LayoutItem[],
  regions: readonly Rect[],
  align: Align,
  wantCenter2: number,
  q: number,
): Home[] {
  const out: Home[] = [];
  for (const region of regions) {
    const v = placeVertically(items, region, align, wantCenter2, q);
    if (v.overflowH > 0) continue;
    out.push({ region, slots: unblocked(v.rows), off2: v.center2 - wantCenter2 });
  }
  return out;
}

/** Step 6 (a): the widest clear region holding the row at the first choice's heights. */
function regionOnBand(vertical: Vertical, regions: readonly Rect[], gap: number, q: number): Home | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of vertical.rows) {
    lo = Math.min(lo, r.y);
    hi = Math.max(hi, r.y + r.item.h);
  }
  const slots = unblocked(vertical.rows);
  let best: Rect | null = null;
  for (const region of regions) {
    if (region.y > lo || region.y + region.h < hi || !holdsWidth(slots, region, gap, q)) continue;
    // Regions come largest first, then leftmost, so a strict comparison keeps those tie-breaks.
    if (best === null || region.w > best.w) best = region;
  }
  return best === null ? null : { region: best, slots, off2: 0 };
}

/** Step 6 (b): the clear region that holds the row nearest the centerline. */
function regionNearest(all: readonly Home[], wantCenter2: number, gap: number, q: number): Home | null {
  let best: Home | null = null;
  let bestKey: readonly number[] = [];
  for (const home of all) {
    if (!holdsWidth(home.slots, home.region, gap, q)) continue;
    // Distance from the centerline; above before below; the region's own center nearest the centerline.
    const key = [
      Math.abs(home.off2),
      home.off2 > 0 ? 0 : 1,
      Math.abs(2 * home.region.y + home.region.h - wantCenter2),
    ];
    // Regions come largest first, then leftmost: only a strictly better key replaces the best.
    const diff = key.map((k, i) => k - (bestKey[i] ?? 0)).find((d) => d !== 0) ?? 0;
    if (best === null || diff < 0) {
      best = home;
      bestKey = key;
    }
  }
  return best;
}

function offCenterline(off2: number): LayoutWarning {
  const distance = Math.trunc(off2 / 2);
  return {
    code: 'off-centerline',
    detail: `The row is ${inchesText(distance)} ${off2 > 0 ? 'above' : 'below'} the requested centerline, in the nearest clear space that holds it unbroken.`,
    distance: sx(distance),
  };
}

/** Steps 1-6 for the pieces in the order given: today's row, which the pool builds on. */
const rowOnce: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [] };

  const q = Math.max(1, opts.quantum ?? DEFAULT_QUANTUM);
  const gap = Math.max(0, opts.gap);
  const align: Align = opts.rowAlign ?? 'center';
  const wantCenter2 = opts.anchorY !== undefined ? 2 * opts.anchorY : 2 * zone.y + zone.h;

  const vertical = placeVertically(items, zone, align, wantCenter2, q);
  const zoneRight = zone.x + zone.w;
  // The tightest row there is with nothing in its way: on the grid, so never narrower than
  // sum(widths) + gaps, and wider when a width is off the grid. What the zone is short of it by.
  const clear = greedyRun(
    items.map((item) => ({ item, y: 0, blocked: [] })),
    ceilTo(zone.x, q),
    gap,
    q,
  );
  const overflowW = Math.max(0, clear.end - zoneRight);
  const regions = clearRegions(zone, obstacles);
  const fail = (
    overW: number,
    overH: number,
    unplaced: string[],
    gapThatFits: number | null,
    reason: LayoutFailure['reason'],
  ): LayoutFailure => ({
    ok: false,
    reason,
    overflowW: sx(overW),
    overflowH: sx(overH),
    unplaced,
    suggestion: {
      gapThatFits: gapThatFits === null ? null : sx(gapThatFits),
      zoneGrowth: { w: sx(overW), h: sx(overH) },
    },
    largestClear: largestClear(regions),
    needed: {
      w: sx(clear.end - clear.first),
      h: sx(items.reduce((m, i) => Math.max(m, i.h), 0)),
    },
  });
  if (vertical.overflowH > 0) {
    // No gap can fix a height problem.
    return fail(overflowW, vertical.overflowH, vertical.tooTall, null, 'overflow');
  }

  const toPlacements = (run: Run): Placement[] =>
    run.placed.map((p) => ({ id: p.slot.item.id, x: sx(p.x), y: sx(p.slot.y) }));
  const clampWarning: LayoutWarning[] = vertical.clamped
    ? [
        {
          code: 'off-centerline',
          detail: 'The row was moved off the requested centerline to stay inside the zone.',
          distance: sx(Math.trunc((vertical.center2 - wantCenter2) / 2)),
        },
      ]
    : [];

  const slots = toSlots(vertical.rows, obstacles);
  const run = bestRun(slots, zone, gap, q);
  if (run !== null && !poorSplit(run, zone, gap, q)) {
    return { ok: true, placements: toPlacements(run), warnings: clampWarning };
  }

  // Step 6: the whole row, unbroken, in a clear region.
  const all = homes(items, regions, align, wantCenter2, q);
  const onBand = regionOnBand(vertical, regions, gap, q);
  const home = onBand ?? regionNearest(all, wantCenter2, gap, q);
  // A region that holds the packed row has a fitting run: `bestRun` centers it there.
  const moved = home === null ? null : bestRun(home.slots, home.region, gap, q);
  if (home !== null && moved !== null) {
    return {
      ok: true,
      placements: toPlacements(moved),
      warnings: home === onBand ? clampWarning : [offCenterline(home.off2)],
    };
  }
  if (run !== null) return { ok: true, placements: toPlacements(run), warnings: clampWarning };

  const tightest = greedyRun(slots, ceilTo(zone.x, q), gap, q);
  const unplaced = tightest.placed.filter((p) => p.x + p.slot.item.w > zoneRight).map((p) => p.slot.item.id);
  const fitting = largestFittingGap(gap, q, (g) => {
    if (greedyRun(slots, ceilTo(zone.x, q), g, q).end <= zoneRight) return true;
    return all.some((h) => holdsWidth(h.slots, h.region, g, q));
  });
  // The same row fits the zone when nothing is in it: only the obstacles are in the way.
  return fail(overflowW, 0, unplaced, fitting, overflowW === 0 ? 'blocked' : 'overflow');
};

/** Row mode: the pool of step 7. No pieces: an empty success with no `variants`. Row never spreads. */
export const layoutRow: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [] };
  return pooledRow(items, obstacles, zone, opts, rowOnce);
};
