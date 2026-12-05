/**
 * How far a layout follows Fill's rules, as a person sees them: neighbours share an edge. Fill closes every cut, so
 * frames side by side share their top or bottom (a stack beside a large frame shares its top at the top and its bottom
 * at the bottom), and frames one above another share their left or right side. Both engines are held to it (look.continuity.test.ts).
 */
import { LOOSE_RAGGED } from '../src/fill/tuning';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Of the pairs of neighbours (side by side, or one above another, at most 1.5 gaps apart and overlapping by half the
 * smaller), the share that share an edge across the gap: top or bottom for side by side, left or right for one above
 * another, within LOOSE_RAGGED (a frame centred short of its slot is still in line). 1 when there are no pairs.
 */
export function sharedEdges(boxes: readonly Box[], gap: number): number {
  let pairs = 0;
  let shared = 0;
  const near = (d: number): boolean => d >= 0 && d <= 1.5 * gap;
  const lapped = (a0: number, a1: number, b0: number, b1: number): boolean => Math.min(a1, b1) - Math.max(a0, b0) >= 0.5 * Math.min(a1 - a0, b1 - b0);
  const inLine = (u: number, v: number): boolean => Math.abs(u - v) <= LOOSE_RAGGED;
  for (const a of boxes)
    for (const b of boxes) {
      if (a === b) continue;
      if (near(b.x - (a.x + a.w)) && lapped(a.y, a.y + a.h, b.y, b.y + b.h)) {
        pairs++;
        if (inLine(a.y, b.y) || inLine(a.y + a.h, b.y + b.h)) shared++;
      }
      if (near(b.y - (a.y + a.h)) && lapped(a.x, a.x + a.w, b.x, b.x + b.w)) {
        pairs++;
        if (inLine(a.x, b.x) || inLine(a.x + a.w, b.x + b.w)) shared++;
      }
    }
  return pairs === 0 ? 1 : shared / pairs;
}
