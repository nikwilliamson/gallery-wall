/**
 * The height a Salon arrangement is centred at, and how its centre is measured.
 *
 * "58 on centre" means the arrangement's visual centre is on the centerline (`opts.anchorY`, 58" by
 * default). The visual centre is the area-weighted centre of the frames, not the middle of their bounding
 * box: one small frame low down barely moves it, where it would drag the box's middle a long way.
 *
 * A focal staying object (a staying gallery piece, or a TV-like short centerpiece; never a door) could
 * count toward it at `FOCAL_PIECE_WEIGHT` times its area. That weight is 0 by owner-level ruling: the
 * centre is the frames'. In region plans the score's `height` term, the greedy balance, `recenter`, the
 * re-pack in pack.ts and banded `seat` all aim the visual centre at `centreTarget`, and a finished layout
 * further than `CENTRE_WARN` off the centerline carries an `off-centerline` warning (layout.ts). Beside a
 * staying piece a block is also seated with its visual centre on the line (`seatBeside` level 2), the score's
 * `height` measures the frames' visual centre there too (over a longer reach), and a layout warns only when
 * no layout in its pool is within `CENTRE_WARN`. Around a centerpiece the piece is the base: `height` keeps
 * its box-centre form there.
 *
 * Every caller sums the frames in the order it holds them, which is the pool's frame order, so the
 * score and the clean-up passes add the same numbers in the same order.
 */
import type { Box } from './box';
import { isShortCenter, type Env, type Fixture, type Plan } from './plan';
import { FOCAL_PIECE_WEIGHT } from './tuning';

/**
 * The staying object the cluster is composed with: the plan's piece when it is a gallery piece that
 * stays (`piece`), or a short centerpiece such as a TV (`isShortCenter`). Null in a region plan, and
 * for a tall centerpiece such as a door.
 */
export function focalObject(env: Env, plan: Plan, items: readonly { readonly h: number }[]): Fixture | null {
  const c = plan.center;
  if (c === null || c.void) return null;
  return c.piece === true || isShortCenter(env, c, items) ? c : null;
}

/**
 * Σ area · centre y / Σ area over the frames, the focal object counted at `weight` times its area.
 * Frames that all have no area are centred at the plain mean of their centres.
 */
export function compositionCentreY(frames: readonly Box[], focal: Fixture | null, weight: number = FOCAL_PIECE_WEIGHT): number {
  let area = 0;
  let moment = 0;
  let plain = 0;
  for (const f of frames) {
    const a = f.w * f.h;
    const cy = f.y + f.h / 2;
    area += a;
    moment += a * cy;
    plain += cy;
  }
  if (focal !== null && weight > 0) {
    const a = weight * focal.box.w * focal.box.h;
    area += a;
    moment += a * (focal.box.y + focal.box.h / 2);
  }
  return area > 0 ? moment / area : plain / frames.length;
}

/**
 * The height the visual centre aims for: in a region plan the plan's anchor height (the centerline,
 * clamped into the region only when the region does not span it); around or beside a staying object the
 * centerline itself, not the object's own height.
 */
export function centreTarget(env: Env, plan: Plan): number {
  return plan.mode === 'region' ? plan.anchorY : env.anchorY;
}
