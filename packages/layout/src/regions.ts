/**
 * Clear-region search, shared by Row and Grid.
 *
 * The zone is the whole usable wall and the obstacles (doors, windows, switches, vents, locked
 * pieces) sit inside it. A piece is allowed wherever it is inside the zone and at least
 * `clearance` from every obstacle, which is the same as: it does not overlap the interior of any
 * obstacle grown by its clearance. A "clear region" is a maximal rectangle of the zone that
 * overlaps no such interior, so:
 *
 *   a rectangle is a legal place for a piece  <=>  it lies inside at least one clear region.
 *
 * Regions have positive width and height, so this holds for pieces of positive size. A zero-width
 * or zero-height piece may also be legal on a line squeezed between two keep-outs, where there is
 * no region; Row and Grid do not look for such places.
 *
 * Regions overlap each other (the space beside a door and the space above it share a corner).
 *
 * The search starts from the zone and, for each grown obstacle, replaces every region it cuts by
 * the up-to-four full-size slabs left, right, below and above it, then drops any region contained
 * in another. What is left after the last obstacle is exactly the set of maximal rectangles.
 *
 * Order is deterministic: largest area first, then leftmost, then lowest, then widest.
 */
import { sx, type Rect } from '@salon/geometry';
import type { Obstacle } from './types';

interface Span {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const inside = (a: Span, b: Span): boolean => a.x0 >= b.x0 && a.y0 >= b.y0 && a.x1 <= b.x1 && a.y1 <= b.y1;

/** Drops every span that lies inside another one; of two identical spans the first is kept. */
function maximal(spans: readonly Span[]): Span[] {
  return spans.filter((a, i) => !spans.some((b, j) => j !== i && inside(a, b) && (!inside(b, a) || j < i)));
}

/** The maximal clear rectangles of `zone`, each at least `clearance` from every obstacle. */
export function clearRegions(zone: Rect, obstacles: readonly Obstacle[]): Rect[] {
  let free: Span[] = [{ x0: zone.x, y0: zone.y, x1: zone.x + zone.w, y1: zone.y + zone.h }];
  for (const o of obstacles) {
    const k: Span = {
      x0: o.rect.x - o.clearance,
      y0: o.rect.y - o.clearance,
      x1: o.rect.x + o.rect.w + o.clearance,
      y1: o.rect.y + o.rect.h + o.clearance,
    };
    const next: Span[] = [];
    let cut = false;
    for (const r of free) {
      if (!(k.x0 < r.x1 && k.x1 > r.x0 && k.y0 < r.y1 && k.y1 > r.y0)) {
        next.push(r);
        continue;
      }
      cut = true;
      if (k.x0 > r.x0) next.push({ ...r, x1: k.x0 });
      if (k.x1 < r.x1) next.push({ ...r, x0: k.x1 });
      if (k.y0 > r.y0) next.push({ ...r, y1: k.y0 });
      if (k.y1 < r.y1) next.push({ ...r, y0: k.y1 });
    }
    if (cut) free = maximal(next);
  }
  return free
    .map((r) => ({ x: sx(r.x0), y: sx(r.y0), w: sx(r.x1 - r.x0), h: sx(r.y1 - r.y0) }))
    .sort((a, b) => b.w * b.h - a.w * a.h || a.x - b.x || a.y - b.y || b.w - a.w);
}

/** Size of the largest clear region (the first one), or 0 x 0 when nothing is clear. */
export function largestClear(regions: readonly Rect[]): { w: Rect['w']; h: Rect['h'] } {
  const first = regions[0];
  return first === undefined ? { w: sx(0), h: sx(0) } : { w: first.w, h: first.h };
}

/** A length in sixteenths as inches for a message: `33 1/2"`, `8"`, `1/8"`. */
export function inchesText(sixteenths: number): string {
  const v = Math.abs(sixteenths);
  const whole = Math.floor(v / 16);
  let num = v % 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  if (num === 0) return `${whole}"`;
  return whole === 0 ? `${num}/${den}"` : `${whole} ${num}/${den}"`;
}
