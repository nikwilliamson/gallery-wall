/**
 * Row mode: every item on one horizontal line, in input order, left to right.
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
 *    in Grid. Otherwise the reason is 'overflow': `overflowW` is sum(widths) +
 *    gaps - zone width when that is positive; otherwise (grid rounding is to
 *    blame) it is how far the left-edge pass ran past the zone's right edge. `unplaced` lists
 *    the items of that pass that ended past the edge (or, for a height failure,
 *    the items that are too tall). `gapThatFits` is found by binary search over
 *    smaller grid gaps with the same left-edge pass, which is valid because a
 *    smaller gap never moves any item right.
 *
 * `opts.seed` is unused: Row is deterministic by construction.
 */
import { sx, type Rect } from '@salon/geometry';
import type { LayoutFailure, LayoutFn, LayoutItem, LayoutWarning, Obstacle, Placement } from './types';

const DEFAULT_QUANTUM = 2;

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

/** sum(widths) + gaps between neighbours, with no obstacles and no grid. */
function packedWidth(items: readonly LayoutItem[], gap: number): number {
  let total = Math.max(0, items.length - 1) * gap;
  for (const item of items) total += item.w;
  return total;
}

interface Vertical {
  readonly rows: { readonly item: LayoutItem; readonly y: number }[];
  readonly clamped: boolean;
  /** Largest amount by which an item cannot be fitted into the zone's height. */
  readonly overflowH: number;
  readonly tooTall: string[];
}

function placeVertically(
  items: readonly LayoutItem[],
  zone: Rect,
  align: Align,
  anchorY: number | undefined,
  q: number,
): Vertical {
  let bandH = 0;
  for (const item of items) bandH = Math.max(bandH, item.h);
  const zoneTop = zone.y + zone.h;

  // Doubled coordinates keep half-sixteenths exact.
  const wantCenter2 = anchorY !== undefined ? 2 * anchorY : 2 * zone.y + zone.h;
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
      // Taller than the zone: the plain excess. Otherwise only the grid is in the way.
      const excess = item.h > zone.h ? item.h - zone.h : yMin + item.h - zoneTop;
      overflowH = Math.max(overflowH, excess);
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
  return { rows, clamped, overflowH, tooTall };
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

/** Largest grid gap below `gap` at which the left-edge run fits, or null. */
function largestFittingGap(slots: readonly Slot[], zone: Rect, gap: number, q: number): number | null {
  const zoneRight = zone.x + zone.w;
  const left = ceilTo(zone.x, q);
  const fits = (g: number): boolean => greedyRun(slots, left, g, q).end <= zoneRight;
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

function failure(
  overflowW: number,
  overflowH: number,
  unplaced: string[],
  gapThatFits: number | null,
  reason: LayoutFailure['reason'] = 'overflow',
): LayoutFailure {
  return {
    ok: false,
    reason,
    overflowW: sx(overflowW),
    overflowH: sx(overflowH),
    unplaced,
    suggestion: {
      gapThatFits: gapThatFits === null ? null : sx(gapThatFits),
      zoneGrowth: { w: sx(overflowW), h: sx(overflowH) },
    },
  };
}

export const layoutRow: LayoutFn = (items, obstacles, zone, opts) => {
  if (items.length === 0) return { ok: true, placements: [], warnings: [] };

  const q = Math.max(1, opts.quantum ?? DEFAULT_QUANTUM);
  const gap = Math.max(0, opts.gap);
  const align: Align = opts.rowAlign ?? 'center';
  const plainOverflowW = Math.max(0, packedWidth(items, gap) - zone.w);

  const vertical = placeVertically(items, zone, align, opts.anchorY, q);
  if (vertical.overflowH > 0) {
    // No gap can fix a height problem.
    return failure(plainOverflowW, vertical.overflowH, vertical.tooTall, null);
  }

  const slots = toSlots(vertical.rows, obstacles);
  const run = bestRun(slots, zone, gap, q);
  if (run === null) {
    const zoneRight = zone.x + zone.w;
    const tightest = greedyRun(slots, ceilTo(zone.x, q), gap, q);
    const unplaced = tightest.placed.filter((p) => p.x + p.slot.item.w > zoneRight).map((p) => p.slot.item.id);
    const fitting = largestFittingGap(slots, zone, gap, q);
    // The same row fits the zone when nothing is in it: only the obstacles are in the way.
    if (bestRun(toSlots(vertical.rows, []), zone, gap, q) !== null) {
      return failure(0, 0, unplaced, fitting, 'blocked');
    }
    const overflowW = plainOverflowW > 0 ? plainOverflowW : tightest.end - zoneRight;
    return failure(overflowW, 0, unplaced, fitting);
  }

  const placements: Placement[] = run.placed.map((p) => ({ id: p.slot.item.id, x: sx(p.x), y: sx(p.slot.y) }));
  const warnings: LayoutWarning[] = vertical.clamped
    ? [{ code: 'off-centerline', detail: 'The row was moved off the requested centerline to stay inside the zone.' }]
    : [];
  return { ok: true, placements, warnings };
};
