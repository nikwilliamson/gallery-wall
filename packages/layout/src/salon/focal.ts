/**
 * The focal piece: the base a greedy cluster grows from.
 *
 * Every cluster has one. Where it is depends on the plan:
 *
 *  - Region plan: the largest frame. It goes down first (variants.ts puts it first in every region order),
 *    with its centre on the focal point, the plan's axis at the anchor height (the centerline), clamped into
 *    the target box (one variant in `FOCAL_SWING_EVERY` starts it a little to one side, for variety). It is
 *    `board.placed[0]` from then on.
 *  - Around or beside a staying object: that object, when it is one a composition can be built on, the same
 *    test centre.ts makes for the visual centre (`focalObject`: a staying gallery piece, or a TV-like short
 *    centerpiece). A door never is. Distance out is measured from the keep-out of `plan.center` either way
 *    (the cluster wraps a door too).
 *
 * So "focal" means two things that must not be confused. `focalObject` (centre.ts) is a staying object
 * outside the run; it is what the visual centre may count. The focal frame of a region plan is one of the
 * frames being arranged; it moves with the cluster when `recenter` slides it, and it is never counted twice.
 * This module holds the focal point and how a neighbour relates to the focal piece.
 *
 * Gravity (cost.ts `reachParts`): placement cost rises with distance from the focal piece, `GRAVITY_BELOW`
 * times more steeply below it than above or beside it, so clusters build up and out from the base. In a
 * region plan a frame that touches the focal frame and shares one of its edges, or its centre line, earns
 * `COST_FOCAL_ALIGNED` per line (board.ts `probe` counts them into `board.alignedFocal`). A staying piece
 * earns no such bonus: its edges already count in `aligned` at `COST_ALIGNED`, and on top of that they
 * outweighed the uniform gap round a TV (salon.walls: TV at center, frames beside a staying TV).
 */
import type { Box } from './box';
import { clamp, right, top } from './box';
import type { Plan } from './plan';
import { FOCAL_SWING } from './tuning';
import type { Variant } from './variants';

/**
 * The focal point of a region plan: the plan's axis (moved `FOCAL_SWING` of the target's width to the variant's
 * `swing` side) at its anchor height plus the variant's lift, clamped into the target.
 */
export function focalPoint(plan: Plan, variant: Variant): { x: number; y: number } {
  const t = variant.targets[0]!;
  return {
    x: clamp(plan.axisX + variant.swing * FOCAL_SWING * t.w, t.x, right(t)),
    y: clamp(plan.anchorY + variant.lift, t.y, top(t)),
  };
}

/**
 * Lines a piece at (x, y), `w` x `h`, shares with the focal frame `f` it touches: side by side (`side`), its
 * bottom, top and centre line against `f`'s; stacked, its left, right and centre line. Frames sit on the
 * grid, so the lines are compared exactly.
 */
export function sharedLines(f: Box, x: number, y: number, w: number, h: number, side: boolean): number {
  if (side) return (y === f.y ? 1 : 0) + (y + h === top(f) ? 1 : 0) + (2 * y + h === 2 * f.y + f.h ? 1 : 0);
  return (x === f.x ? 1 : 0) + (x + w === right(f) ? 1 : 0) + (2 * x + w === 2 * f.x + f.w ? 1 : 0);
}
