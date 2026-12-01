import type { Obstacle } from './keepout';
import { rect, type Rect } from './rect';
import { inches, type Sx } from './units';

/** Below this width or height the centerline-symmetric zone is too small to be useful (A-6). */
export const MIN_SYMMETRIC_ZONE: Sx = inches(24);

/** Internal working shape: edges instead of corner + size. Plain integers throughout. */
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * The default layout zone for a wall (A-6).
 *
 * `blockers` are only the things the zone must avoid entirely: openings (doors, windows)
 * and trim. Small fixtures are not passed; they stay inside the zone as obstacles for the
 * layout engine. Each blocker is avoided by its rect inflated by its `clearance`. The zone
 * also stays `edgeMargin` inside the wall on the left, right and top, and `edgeMargin`
 * above the floor unless a blocker (the baseboard) already covers the floor across the
 * whole usable width.
 *
 * Approach: deliberately brute force, because there are only a handful of blockers.
 * A largest empty rectangle can always be grown until each side rests on a blocker edge
 * or on the margin-inset wall, so the only x and y values worth trying are those edges.
 *
 *  1. Primary: for every candidate (x0, x1) pair, find the tallest clear span that is
 *     vertically symmetric about `centerline` and keep the best rectangle.
 *  2. Fallback, when that rectangle does not exist or is under 24" wide or tall: try every
 *     candidate (x0, x1, y0, y1) and keep the best clear rectangle whose vertical span
 *     contains the centerline; if there is none, the best clear rectangle anywhere.
 *  3. `null` when nothing is clear.
 *
 * "Best" is: larger area, then horizontal center closer to the wall's horizontal center,
 * then smaller x (then smaller y, then wider, purely so the result is deterministic).
 *
 * Coordinates and the centerline are whole sixteenths, so a symmetric span
 * [centerline - half, centerline + half] is always whole too; no rounding is needed.
 */
export function defaultZone(
  wall: Rect,
  blockers: readonly Obstacle[],
  centerline: Sx,
  edgeMargin: Sx,
): Rect | null {
  // Inflated blockers; one with no area blocks nothing.
  const inflated: Box[] = blockers
    .map((b) => ({
      x0: b.rect.x - b.clearance,
      y0: b.rect.y - b.clearance,
      x1: b.rect.x + b.rect.w + b.clearance,
      y1: b.rect.y + b.rect.h + b.clearance,
    }))
    .filter((b) => b.x1 > b.x0 && b.y1 > b.y0);

  const x0 = wall.x + edgeMargin;
  const x1 = wall.x + wall.w - edgeMargin;
  const y1 = wall.y + wall.h - edgeMargin;
  const floorCovered = inflated.some((b) => b.y0 <= wall.y && b.y1 > wall.y && b.x0 <= x0 && b.x1 >= x1);
  const y0 = floorCovered ? wall.y : wall.y + edgeMargin;
  if (x1 <= x0 || y1 <= y0) return null;
  const bounds: Box = { x0, y0, x1, y1 };

  const xs = candidates(bounds.x0, bounds.x1, inflated.flatMap((b) => [b.x0, b.x1]));
  const ys = candidates(bounds.y0, bounds.y1, inflated.flatMap((b) => [b.y0, b.y1]));
  const wallCenterX2 = 2 * wall.x + wall.w;
  const pick = (a: Box | null, b: Box): Box => (a === null || better(b, a, wallCenterX2) ? b : a);

  // 1. Symmetric about the centerline.
  let symmetric: Box | null = null;
  for (const [l, r] of pairs(xs)) {
    const half = symmetricHalfHeight(l, r, bounds, inflated, centerline);
    if (half > 0) symmetric = pick(symmetric, { x0: l, x1: r, y0: centerline - half, y1: centerline + half });
  }
  if (
    symmetric !== null &&
    symmetric.x1 - symmetric.x0 >= MIN_SYMMETRIC_ZONE &&
    symmetric.y1 - symmetric.y0 >= MIN_SYMMETRIC_ZONE
  ) {
    return toRect(symmetric);
  }

  // 2. Fallback: any clear rectangle, preferring those that span the centerline.
  let spanning: Box | null = null;
  let anywhere: Box | null = null;
  for (const [l, r] of pairs(xs)) {
    for (const [b, t] of pairs(ys)) {
      const box: Box = { x0: l, x1: r, y0: b, y1: t };
      if (inflated.some((k) => intersects(k, box))) continue;
      anywhere = pick(anywhere, box);
      if (b <= centerline && centerline <= t) spanning = pick(spanning, box);
    }
  }
  const found = spanning ?? anywhere;
  return found === null ? null : toRect(found);
}

/** Sorted, de-duplicated candidate edges: both bounds plus every blocker edge strictly between them. */
function candidates(lo: number, hi: number, edges: readonly number[]): number[] {
  const inside = edges.filter((e) => e > lo && e < hi);
  return [...new Set([lo, hi, ...inside])].sort((a, b) => a - b);
}

/** Every (lower, higher) pair from a sorted list. */
function pairs(sorted: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  sorted.forEach((a, i) => {
    for (const b of sorted.slice(i + 1)) out.push([a, b]);
  });
  return out;
}

/** True when the two boxes share interior area; touching edges do not count. */
function intersects(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

/**
 * Half the height of the tallest clear span over [x0, x1] that is centered on the
 * centerline, or 0 when the centerline itself is blocked or outside the bounds.
 */
function symmetricHalfHeight(
  x0: number,
  x1: number,
  bounds: Box,
  blockers: readonly Box[],
  centerline: number,
): number {
  let lo = bounds.y0;
  let hi = bounds.y1;
  for (const b of blockers) {
    if (b.x0 >= x1 || b.x1 <= x0) continue;
    if (b.y1 <= centerline) lo = Math.max(lo, b.y1);
    else if (b.y0 >= centerline) hi = Math.min(hi, b.y0);
    else return 0;
  }
  return Math.max(0, Math.min(centerline - lo, hi - centerline));
}

/** Tie-break order, most significant first. Lower key wins. */
function better(a: Box, b: Box, wallCenterX2: number): boolean {
  const key = (k: Box): number[] => [
    -(k.x1 - k.x0) * (k.y1 - k.y0),
    Math.abs(k.x0 + k.x1 - wallCenterX2),
    k.x0,
    k.y0,
    -(k.x1 - k.x0),
  ];
  const ka = key(a);
  const kb = key(b);
  for (const [i, va] of ka.entries()) {
    const vb = kb[i] ?? va;
    if (va !== vb) return va < vb;
  }
  return false;
}

function toRect(b: Box): Rect {
  return rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
}
