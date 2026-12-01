import type { Rect } from './rect';
import { sx, type Sx } from './units';

/** Horizontal gap between two rects. Negative when their x-ranges overlap. */
export function gapX(a: Rect, b: Rect): Sx {
  return sx(Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
}

/** Vertical gap between two rects. Negative when their y-ranges overlap. */
export function gapY(a: Rect, b: Rect): Sx {
  return sx(Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
}

/**
 * The one definition of "how far apart" used by the engine, the validator and the UI:
 * the larger of the two axis gaps.
 *   < 0   the rects overlap
 *   = 0   they touch
 *   < g   they are closer than a required gap g
 * Two rects are at least g apart exactly when growing each by g/2 leaves them non-overlapping.
 */
export function separation(a: Rect, b: Rect): Sx {
  return sx(Math.max(gapX(a, b), gapY(a, b)));
}

export function overlaps(a: Rect, b: Rect): boolean {
  return separation(a, b) < 0;
}
