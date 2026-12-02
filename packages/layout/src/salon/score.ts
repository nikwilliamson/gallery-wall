/**
 * The score that ranks finished layouts: seed 0 is the highest-scored one.
 *
 * Eleven terms, each from 0 to 1 with higher better; the total is their
 * weighted mean (weights in tuning.ts). In order of weight:
 *
 *  - fill: frame area, each frame with half a gap around it, over the cluster's
 *    bounding box. Keep-outs inside the box are counted as filled: a switch the
 *    cluster wraps around is not a hole.
 *  - edge: the share of the bounding box's outline that has a frame edge on it
 *    (or an obstacle crossing it), averaged over the four sides.
 *  - attached: per frame, sides covered by neighbours at the gap, where two
 *    full sides score 1; the mean over the frames.
 *  - straggler: the same measure for the worst frame, where one full side
 *    scores 1. One dangling frame spoils a layout, so it gets its own term.
 *  - height: the bounding box's center against the plan's anchor height.
 *  - anchor: the largest frame near the middle of the cluster. Around a
 *    centerpiece the obstacle is the middle, so this is always 1.
 *  - center: the bounding box centered on the plan's axis.
 *  - aspect: the bounding box between 0.9:1 and 2.2:1, unless the region or a
 *    centerpiece forces its shape.
 *  - balance: frame mass left and right of the axis.
 *  - alignment: the share of frame edges on a line shared with another frame.
 *  - gaps: of the facing neighbours within three gaps, the share at exactly
 *    the gap.
 *
 * Floats are fine here: the score only orders layouts that are already valid.
 */
import { boundsOf, clamp, grow, overlapArea, right, top, type Box } from './box';
import type { Env, Plan } from './plan';
import { ASPECT_FORCED, ASPECT_RANGE, GAPS_NEAR, SCORE_WEIGHTS } from './tuning';

export type ScoreTerm = keyof typeof SCORE_WEIGHTS;
export type Score = { readonly [K in ScoreTerm]: number } & { readonly total: number };

export const SCORE_TERMS = Object.keys(SCORE_WEIGHTS) as ScoreTerm[];

const unit = (v: number): number => clamp(v, 0, 1);
/** `a / b`, with a zero-size denominator treated as one sixteenth. */
const over = (a: number, b: number): number => a / Math.max(1, b);

function weighted(parts: { readonly [K in ScoreTerm]: number }): Score {
  let sum = 0;
  let weights = 0;
  for (const k of SCORE_TERMS) {
    sum += SCORE_WEIGHTS[k] * parts[k];
    weights += SCORE_WEIGHTS[k];
  }
  return { ...parts, total: sum / weights };
}

const PERFECT: Score = weighted({
  fill: 1,
  edge: 1,
  attached: 1,
  straggler: 1,
  height: 1,
  anchor: 1,
  center: 1,
  aspect: 1,
  balance: 1,
  alignment: 1,
  gaps: 1,
});

/** Scores the frames of one layout. Fewer than two frames is a perfect score: there is nothing to judge. */
export function scoreLayout(frames: readonly Box[], env: Env, plan: Plan): Score {
  const bb = boundsOf(frames);
  if (bb === null || frames.length < 2) return PERFECT;
  const { gap, q } = env;
  const bx1 = right(bb);
  const by1 = top(bb);
  const n = frames.length;

  let area = 0;
  let halo = 0;
  let mx = 0;
  let largest = frames[0]!;
  for (const b of frames) {
    const a = b.w * b.h;
    area += a;
    halo += (b.w + gap) * (b.h + gap);
    mx += a * (b.x + b.w / 2);
    if (a > largest.w * largest.h) largest = b;
  }

  // Length of each side of the outline that is accounted for: left, right, bottom, top.
  let onL = 0;
  let onR = 0;
  let onB = 0;
  let onT = 0;
  // Keep-outs the cluster wraps are not holes, and where one crosses the outline the outline is not ragged.
  let swallowed = 0;
  for (const f of env.fixtures) {
    const k = grow(f.box, f.clearance);
    const shared = overlapArea(k, bb);
    // A void is a hole the user asked for: it is neither filled nor part of the outline.
    if (shared === 0 || f.void) continue;
    swallowed += shared;
    const spanX = Math.min(bx1, right(k)) - Math.max(bb.x, k.x);
    const spanY = Math.min(by1, top(k)) - Math.max(bb.y, k.y);
    if (k.x <= bb.x) onL += spanY;
    if (right(k) >= bx1) onR += spanY;
    if (k.y <= bb.y) onB += spanX;
    if (top(k) >= by1) onT += spanX;
  }
  const fill = unit(over(halo + swallowed, (bb.w + gap) * (bb.h + gap)));

  const tally = (pick: (b: Box) => number): Map<number, number> => {
    const m = new Map<number, number>();
    for (const b of frames) m.set(pick(b), (m.get(pick(b)) ?? 0) + 1);
    return m;
  };
  const lefts = tally((b) => b.x);
  const rights = tally(right);
  const bottoms = tally((b) => b.y);
  const tops = tally(top);

  let sharedEdges = 0;
  let heldSum = 0;
  let worst = 1;
  let exact = 0;
  let loose = 0;
  const touch = [0, 0, 0, 0];
  const near = [0, 0, 0, 0];
  for (const b of frames) {
    if (lefts.get(b.x)! > 1) sharedEdges++;
    if (rights.get(right(b))! > 1) sharedEdges++;
    if (bottoms.get(b.y)! > 1) sharedEdges++;
    if (tops.get(top(b))! > 1) sharedEdges++;
    if (b.x === bb.x) onL += b.h;
    if (right(b) === bx1) onR += b.h;
    if (b.y === bb.y) onB += b.w;
    if (top(b) === by1) onT += b.w;

    // Per side (left, right, bottom, top): length covered by neighbours at `need`, and the nearest facing frame.
    touch.fill(0);
    near.fill(Infinity);
    const face = (o: Box, need: number, isFrame: boolean): void => {
      const gx = Math.max(b.x - right(o), o.x - right(b));
      const gy = Math.max(b.y - top(o), o.y - top(b));
      if (gy < 0 && gx >= 0) {
        const side = o.x > b.x ? 1 : 0;
        if (gx < need + q) touch[side]! += Math.min(top(b), top(o)) - Math.max(b.y, o.y);
        if (isFrame) near[side] = Math.min(near[side]!, gx);
      } else if (gx < 0 && gy >= 0) {
        const side = o.y > b.y ? 3 : 2;
        if (gy < need + q) touch[side]! += Math.min(right(b), right(o)) - Math.max(b.x, o.x);
        if (isFrame) near[side] = Math.min(near[side]!, gy);
      }
    };
    for (const o of frames) if (o !== b) face(o, gap, true);
    // Besides other frames, only the centerpiece holds a frame.
    if (plan.center !== null) face(plan.center.box, plan.center.clearance, false);
    const held =
      unit(over(touch[0]!, b.h)) + unit(over(touch[1]!, b.h)) + unit(over(touch[2]!, b.w)) + unit(over(touch[3]!, b.w));
    heldSum += Math.min(1, held / 2);
    worst = Math.min(worst, held);
    for (const d of near) {
      if (d < gap + q) exact++;
      else if (d <= GAPS_NEAR * gap) loose++;
    }
  }

  const attached = heldSum / n;
  const straggler = unit(worst);
  const alignment = sharedEdges / (4 * n);
  const edge = (unit(over(onL, bb.h)) + unit(over(onR, bb.h)) + unit(over(onB, bb.w)) + unit(over(onT, bb.w))) / 4;
  const gaps = exact + loose === 0 ? 1 : exact / (exact + loose);
  const balance = unit(1 - over(Math.abs(over(mx, area) - plan.axisX), bb.w / 4));
  const height = unit(1 - over(Math.abs(bb.y + bb.h / 2 - plan.anchorY), env.zone.h / 4));

  const centerpiece = plan.center !== null;
  const center = centerpiece
    ? unit(1 - over(Math.abs(plan.axisX - bb.x - (bx1 - plan.axisX)), bb.w))
    : unit(1 - over(Math.abs(bb.x + bb.w / 2 - plan.axisX), plan.region.w / 4));
  const anchor = centerpiece
    ? 1
    : unit(
        1 -
          Math.max(
            over(Math.abs(largest.x + largest.w / 2 - (bb.x + bb.w / 2)), bb.w / 2),
            over(Math.abs(largest.y + largest.h / 2 - (bb.y + bb.h / 2)), bb.h / 2),
          ),
      );
  const ratio = over(bb.w, bb.h);
  const forced = centerpiece || bb.w >= ASPECT_FORCED * plan.region.w || bb.h >= ASPECT_FORCED * plan.region.h;
  const [lo, hi] = ASPECT_RANGE;
  const aspect = forced ? 1 : unit(1 - Math.abs(Math.log2(ratio / clamp(ratio, lo, hi))));

  return weighted({ fill, edge, attached, straggler, height, anchor, center, aspect, balance, alignment, gaps });
}
