/**
 * The score that ranks the valid arrangements; seed 0 is the highest.
 *
 * It starts from fill, the share of the arrangement's bounding box that is
 * covered by pieces (and by the centerpiece), and takes off four penalties:
 * a shape far from 1.6 wide to 1 high, a center of mass off the anchor height,
 * an axis further down the list of candidates, and side columns that rise past
 * the center column or the centerpiece. The weights are in tuning.ts.
 */
import { boundsOf, top, type Box } from '../salon/box';
import type { Env } from '../salon/plan';
import type { AxisCandidate } from './axis';
import { SCORE_WEIGHTS, TARGET_ASPECT } from './tuning';

/**
 * `frames` must not be empty. `rank` is the axis candidate's place in the list, 0 first.
 * `reference` is the height the side columns are meant to be level with (the center column's,
 * or the centerpiece's; 0 for none) and `tallest` the tallest side column's.
 */
export function scoreArrangement(frames: readonly Box[], env: Env, axis: AxisCandidate, rank: number, reference: number, tallest: number): number {
  const boxes = axis.center === null ? frames : [...frames, axis.center.box];
  const bounds = boundsOf(boxes)!;
  let area = 0;
  let moment = 0;
  for (const f of frames) {
    area += f.w * f.h;
    moment += f.w * f.h * (f.y + f.h / 2);
  }
  const covered = boxes.reduce((sum, b) => sum + b.w * b.h, 0);
  // Zero-size pieces have no box to fill and no weight: they score as a full box at the anchor height.
  const fill = covered / Math.max(1, bounds.w * bounds.h);
  const aspect = Math.abs(Math.log(Math.max(1, bounds.w) / Math.max(1, bounds.h) / TARGET_ASPECT));
  const height = Math.abs((area > 0 ? moment / area : env.anchorY) - env.anchorY) / Math.max(1, top(env.zone) - env.zone.y);
  const overhang = reference > 0 ? Math.max(0, tallest - reference) / reference : 0;
  return fill - SCORE_WEIGHTS.aspect * aspect - SCORE_WEIGHTS.height * height - SCORE_WEIGHTS.axis * rank - SCORE_WEIGHTS.overhang * overhang;
}
