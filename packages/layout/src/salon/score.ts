/**
 * The score that ranks finished layouts: seed 0 is the highest-scored one.
 *
 * Seventeen terms, each from 0 to 1 with higher better; the total is their
 * weighted mean (weights in tuning.ts).
 *
 *  - fill: frame area, each frame with half a gap around it, over the cluster's
 *    bounding box. Keep-outs inside the box are counted as filled, except a keep-clear
 *    void: that is a hole the user asked for, so it counts as empty wall.
 *  - clear: no small obstacle (a switch) inside the bounding box. A keep-clear void is
 *    not an obstacle here: one inside the box is the hole the user asked for, not a
 *    switch the cluster failed to avoid, so it never lowers `clear`. Nor does it cover
 *    the rim for `outline` or `edge`: it is not part of the cluster's outline.
 *  - tidy, outline, structure, mirror: the cluster's shape as a whole; see
 *    shape.ts. Around a centerpiece `structure` judges the left block, the
 *    right block and the rest separately.
 *  - edge: the share of the bounding box's outline that has a frame edge on it
 *    (or an obstacle crossing it), averaged over the four sides.
 *  - attached: per frame, sides covered by neighbours at the gap or up to
 *    `HELD_SLACK` gaps further, where two full sides score 1; the mean.
 *  - straggler: the same measure for the worst frame, full marks from
 *    `STRAGGLER_SIDES` of one side.
 *  - height: in a region plan, the frames' visual centre against the centerline
 *    (centre.ts), nothing at `CENTRE_REACH` off. Beside a staying piece the same
 *    centre, nothing at `BESIDE_HEIGHT_REACH` of the zone's height off, with
 *    frames under the piece left out of it and scored as off by the full reach
 *    (`besideHeight`). Around a
 *    centerpiece, still the bounding box's center against the plan's anchor
 *    height, nothing at `FOCAL_HEIGHT_REACH` of the zone's height off.
 *  - anchor: a largest frame near the middle of the cluster. Around a
 *    centerpiece the obstacle is the middle, so this is always 1.
 *  - center: the bounding box centered on the plan's axis.
 *  - aspect: the bounding box between 0.8:1 and 2.2:1, unless a centerpiece
 *    sets its shape, or it is too tall with no room to be wider (or too wide
 *    with no room to be taller).
 *  - balance: frame mass left and right of the axis.
 *  - lines: lines that run through (shape.ts `lines`): per frame and axis, a
 *    through-line or an outer edge scores 1, a short run its span squared and
 *    an accidental bottom run of mixed heights -1. A row standing on the focal
 *    staying piece's keep-out (centre.ts `focalObject`) is meant, not an accident.
 *  - gaps: of the facing neighbours within three gaps, the share at exactly
 *    the gap.
 *  - low: 1 less the share of frames centred below the low line (`LOW_REACH`
 *    under the wall's centerline) over `LOW_SHARE_ZERO`: nothing once half of
 *    them are. The frames alone, in every plan kind (beside a piece at half
 *    weight: tuning.ts).
 *
 * Beside a staying piece there are two more, `relation` and `together`, and
 * several of the terms above are taken on the piece and the frames as one: see
 * `scoreLayout`.
 *
 * Floats are fine here: the score only orders layouts that are already valid.
 */
import { boundsOf, clamp, grow, overlapArea, right, separation, top, underPiece, type Box } from './box';
import { centreTarget, compositionCentreY, focalObject } from './centre';
import type { Env, Fixture, Plan } from './plan';
import { evenness, lines as linesOf, mirror as mirrorOf, structure as structureOf, tidiness } from './shape';
import {
  CENTERPIECE_WEIGHTS,
  CENTRE_REACH,
  FOCAL_HEIGHT_REACH,
  HELD_SLACK,
  LOW_REACH,
  LOW_SHARE_ZERO,
  STRAGGLER_SIDES,
  ASPECT_FORCED,
  ASPECT_RANGE,
  BESIDE_HEIGHT_REACH,
  BESIDE_OUTLINE_DEPTH,
  BESIDE_WEIGHTS,
  GAPS_NEAR,
  RELATION_REACH,
  SCORE_WEIGHTS,
  STRUCTURE_CUTS,
} from './tuning';

/** The terms every layout is scored on. */
export type ScoreTerm = keyof typeof SCORE_WEIGHTS;
/** Those and `relation` and `together`, which only a layout beside a staying piece is scored on (1 for the others). */
export type Score = { readonly [K in keyof typeof BESIDE_WEIGHTS]: number } & { readonly total: number };

export const SCORE_TERMS = Object.keys(SCORE_WEIGHTS) as ScoreTerm[];
const BESIDE_TERMS = Object.keys(BESIDE_WEIGHTS) as Array<keyof typeof BESIDE_WEIGHTS>;

/**
 * The terms `LayoutOptions.lineWeight` scales: `lines` (lines that run through) and `structure` (rows and columns that
 * straight cuts take apart, the long straight gaps between them). Scaling `lines` alone barely changed which layouts
 * lead (pool.ts `rankFactors`).
 */
export const LINE_TERMS: readonly string[] = ['lines', 'structure'];

const unit = (v: number): number => clamp(v, 0, 1);
/** `a / b`, with a zero-size denominator treated as one sixteenth. */
const over = (a: number, b: number): number => a / Math.max(1, b);

/**
 * The weighted mean of the parts: over `SCORE_WEIGHTS` in a region plan, `CENTERPIECE_WEIGHTS` around a
 * centerpiece, or beside a piece over `BESIDE_WEIGHTS`, with the weights of the straight-line terms (`LINE_TERMS`)
 * times `lineWeight` (`Env.lineWeight`; at 1 every table is as it is, so every total is the same to the bit).
 */
function weighted(parts: Omit<Score, 'total'>, mode: Plan['mode'] = 'region', lineWeight = 1): Score {
  const scale = (k: string, w: number): number => (LINE_TERMS.includes(k) ? w * lineWeight : w);
  let sum = 0;
  let weights = 0;
  if (mode === 'beside') {
    for (const k of BESIDE_TERMS) {
      const w = scale(k, BESIDE_WEIGHTS[k]);
      sum += w * parts[k];
      weights += w;
    }
  } else {
    const table = mode === 'centerpiece' ? CENTERPIECE_WEIGHTS : SCORE_WEIGHTS;
    for (const k of SCORE_TERMS) {
      const w = scale(k, table[k]);
      sum += w * parts[k];
      weights += w;
    }
  }
  return { ...parts, total: sum / weights };
}

/**
 * The share of frame area in the largest group of frames that hold together: two frames are in one
 * group when they are no further apart than `reach`. 1 for a single cluster. A `connector` (a staying
 * piece's keep-out, so its clearance is counted in) has no area of its own: it joins every group with a
 * frame no further than `reach` from it, so it can join groups but never be the largest.
 */
export function together(frames: readonly Box[], reach: number, connector?: Box): number {
  const n = frames.length;
  // Node n is the connector.
  const group = Array.from({ length: n + 1 }, (_, i) => i);
  const root = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!;
    return i;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) if (separation(frames[i]!, frames[j]!) <= reach) group[root(i)] = root(j);
    if (connector !== undefined && separation(frames[i]!, connector) <= reach) group[root(i)] = root(n);
  }
  const area = new Map<number, number>();
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = frames[i]!.w * frames[i]!.h;
    total += a;
    area.set(root(i), (area.get(root(i)) ?? 0) + a);
  }
  return total === 0 ? 1 : Math.max(...area.values()) / total;
}

/**
 * Beside a piece: whether the frames beside it (not above or below it) stand against it and share a
 * line with it. 1 when the nearest is at exactly its clearance and their block's bottom, middle or
 * top is on the piece's, or, under a row standing on the keep-out over the piece, its top a gap under that row
 * (Task 8), each falling to nothing at `RELATION_REACH` gaps off. 0 with no frame beside the piece.
 */
export function relation(frames: readonly Box[], piece: Fixture, side: -1 | 1, gap: number): number {
  const p = piece.box;
  const k = grow(p, piece.clearance);
  const beside = frames.filter((b) => (side > 0 ? b.x >= right(k) : right(b) <= k.x));
  const bb = boundsOf(beside);
  if (bb === null) return 0;
  const reach = Math.max(1, RELATION_REACH * gap);
  const off = side > 0 ? bb.x - right(k) : k.x - right(bb);
  let line = Math.min(Math.abs(bb.y - p.y), Math.abs(top(bb) - top(p)), Math.abs(2 * bb.y + bb.h - 2 * p.y - p.h) / 2);
  // Under a row standing on the keep-out over the piece, the block may end a gap under the row instead (Task 8's capped
  // shape): it shares the row's bottom line, as the piece's top shares the keep-out's.
  const rowOver = frames.some((b) => b.x < right(p) && right(b) > p.x && Math.abs(b.y - top(k)) <= gap);
  if (rowOver) line = Math.min(line, Math.abs(top(bb) - (top(k) - gap)));
  return unit(1 - off / reach) * unit(1 - line / reach);
}

/**
 * `height` beside a staying piece: the visual centre of the frames that are not under the piece against the
 * centerline, nothing at `BESIDE_HEIGHT_REACH` of the zone's height off, times their share of the frame area. A frame
 * under the piece (within its width, below its top) is scored as off by the full reach: frames hung under a TV would
 * otherwise pull a group that is too high back onto the line and be paid for it.
 */
function besideHeight(frames: readonly Box[], p: Box, env: Env, plan: Plan): number {
  const shown = frames.filter((f) => !underPiece(f, p));
  if (shown.length === 0) return 0;
  let all = 0;
  let part = 0;
  for (const f of frames) all += f.w * f.h;
  for (const f of shown) part += f.w * f.h;
  const off = Math.abs(compositionCentreY(shown) - centreTarget(env, plan));
  return over(part, all) * unit(1 - over(off, env.zone.h * BESIDE_HEIGHT_REACH));
}

const PERFECT: Score = weighted({
  fill: 1,
  clear: 1,
  tidy: 1,
  outline: 1,
  structure: 1,
  mirror: 1,
  edge: 1,
  attached: 1,
  straggler: 1,
  height: 1,
  anchor: 1,
  center: 1,
  aspect: 1,
  balance: 1,
  lines: 1,
  gaps: 1,
  low: 1,
  relation: 1,
  together: 1,
});

/**
 * Scores the frames of one layout. Fewer than two frames is a perfect score: there is nothing to judge.
 *
 * Beside a staying piece (plan mode 'beside') the piece and the frames are one composition, so the
 * bounding box is theirs together: fill, outline, edge, height and aspect see the piece as part of
 * the shape (its keep-out covers the rim the way a TV's does in a centerpiece plan). `center` is that
 * box against the zone's middle, `balance` its mass (the piece's included) against its own middle,
 * `anchor` and `mirror` are 1 (the piece is the anchor; there is one side), `relation` scores
 * the frames beside the piece standing against it and sharing its line, and `together` the frames
 * holding together as one group without the piece's help.
 */
export function scoreLayout(frames: readonly Box[], env: Env, plan: Plan): Score {
  const piece = plan.mode === 'beside' ? plan.center : null;
  const bb = boundsOf(piece === null ? frames : [...frames, piece.box]);
  if (bb === null || frames.length < 2) return PERFECT;
  const { gap, q } = env;
  const bx1 = right(bb);
  const by1 = top(bb);
  const n = frames.length;

  let area = 0;
  let halo = 0;
  let mx = 0;
  let lows = 0;
  const lowLine = env.anchorY - LOW_REACH;
  let largest = frames[0]!;
  for (const b of frames) {
    const a = b.w * b.h;
    if (b.y + b.h / 2 < lowLine) lows++;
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
  let wrapped = 0;
  const covers: Box[] = [];
  for (const f of env.fixtures) {
    const k = grow(f.box, f.clearance);
    const shared = overlapArea(k, bb);
    // A void is a hole the user asked for: it is neither filled nor part of the outline.
    if (shared === 0 || f.void) continue;
    swallowed += shared;
    if (!f.large) wrapped = Math.max(wrapped, over(shared, k.w * k.h));
    const cx = Math.max(bb.x, k.x);
    const cy = Math.max(bb.y, k.y);
    covers.push({ x: cx, y: cy, w: Math.min(bx1, right(k)) - cx, h: Math.min(by1, top(k)) - cy });
    const spanX = Math.min(bx1, right(k)) - Math.max(bb.x, k.x);
    const spanY = Math.min(by1, top(k)) - Math.max(bb.y, k.y);
    if (k.x <= bb.x) onL += spanY;
    if (right(k) >= bx1) onR += spanY;
    if (k.y <= bb.y) onB += spanX;
    if (top(k) >= by1) onT += spanX;
  }
  const fill = unit(over(halo + swallowed, (bb.w + gap) * (bb.h + gap)));

  let heldSum = 0;
  let worst = 1;
  let exact = 0;
  let loose = 0;
  const slack = q + HELD_SLACK * gap;
  const touch = [0, 0, 0, 0];
  const near = [0, 0, 0, 0];
  for (const b of frames) {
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
        if (gx < need + slack) touch[side]! += Math.min(top(b), top(o)) - Math.max(b.y, o.y);
        if (isFrame) near[side] = Math.min(near[side]!, gx);
      } else if (gx < 0 && gy >= 0) {
        const side = o.y > b.y ? 3 : 2;
        if (gy < need + slack) touch[side]! += Math.min(right(b), right(o)) - Math.max(b.x, o.x);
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
  const straggler = unit(worst / STRAGGLER_SIDES);
  const focal = focalObject(env, plan, frames);
  const lines = linesOf(frames, gap, q, focal === null ? null : top(focal.box) + focal.clearance);
  const edge = (unit(over(onL, bb.h)) + unit(over(onR, bb.h)) + unit(over(onB, bb.w)) + unit(over(onT, bb.w))) / 4;
  const gaps = exact + loose === 0 ? 1 : exact / (exact + loose);
  const low = unit(1 - lows / n / LOW_SHARE_ZERO);
  let balance = unit(1 - over(Math.abs(over(mx, area) - plan.axisX), bb.w / 4));
  // The frames' visual centre goes on the line in a region plan, and beside a piece (where one of the levels a block is
  // seated at puts it there); around a centerpiece the piece is the base and the box's centre is measured.
  const height =
    plan.mode === 'region'
      ? unit(1 - Math.abs(compositionCentreY(frames) - centreTarget(env, plan)) / CENTRE_REACH)
      : piece !== null
        ? besideHeight(frames, piece.box, env, plan)
        : unit(1 - over(Math.abs(bb.y + bb.h / 2 - plan.anchorY), env.zone.h * FOCAL_HEIGHT_REACH));

  const centerpiece = plan.mode === 'centerpiece';
  let center = centerpiece
    ? unit(1 - over(Math.abs(plan.axisX - bb.x - (bx1 - plan.axisX)), bb.w))
    : unit(1 - over(Math.abs(bb.x + bb.w / 2 - plan.axisX), plan.region.w / 4));
  if (piece !== null) {
    const p = piece.box;
    const pieceArea = p.w * p.h;
    const middle = bb.x + bb.w / 2;
    balance = unit(1 - over(Math.abs(over(mx + pieceArea * (p.x + p.w / 2), area + pieceArea) - middle), bb.w / 4));
    center = unit(1 - over(Math.abs(middle - (env.zone.x + env.zone.w / 2)), env.zone.w / 4));
  }
  // With several frames of the largest size, the one nearest the middle is the anchor. Around or beside a piece, the piece is.
  let anchor = 1;
  if (plan.center === null) {
    const most = largest.w * largest.h;
    anchor = 0;
    for (const b of frames) {
      if (b.w * b.h < most) continue;
      const off = Math.max(
        over(Math.abs(b.x + b.w / 2 - (bb.x + bb.w / 2)), bb.w / 2),
        over(Math.abs(b.y + b.h / 2 - (bb.y + bb.h / 2)), bb.h / 2),
      );
      anchor = Math.max(anchor, unit(1 - off));
    }
  }
  // Too tall is excused only when the cluster could not have been wider, and too wide only when it could not have been taller.
  const ratio = over(bb.w, bb.h);
  const [lo, hi] = ASPECT_RANGE;
  const proportion = (r: number): number => unit(1 - Math.abs(Math.log2(r / clamp(r, lo, hi))));
  const forced =
    centerpiece ||
    (piece === null && ratio < lo && bb.w >= ASPECT_FORCED * plan.region.w) ||
    (piece === null && ratio > hi && bb.h >= ASPECT_FORCED * plan.region.h);
  let aspect = forced ? 1 : proportion(ratio);
  if (piece !== null) {
    // Beside a piece the frames' own block is judged too: a tower beside a wide TV makes a fine rectangle with it, but is still a tower.
    const own = boundsOf(frames)!;
    aspect = Math.min(aspect, proportion(over(own.w, own.h)));
  }

  // Beside a piece the outline is the piece's and the frames' together; how deep the space left above or beside the piece goes counts further.
  const outline = piece === null ? evenness(frames, covers, bb) : evenness(frames, covers, bb, BESIDE_OUTLINE_DEPTH);
  // Around a centerpiece the left block, the right block and the rest are judged as three clusters.
  let structure = structureOf(frames, bb, STRUCTURE_CUTS);
  if (plan.center !== null) {
    const c = plan.center.box;
    const groups = [frames.filter((b) => right(b) <= c.x), frames.filter((b) => b.x >= right(c))];
    groups.push(frames.filter((b) => !groups[0]!.includes(b) && !groups[1]!.includes(b)));
    structure = 0;
    for (const g of groups) {
      let part = 0;
      for (const b of g) part += b.w * b.h;
      if (g.length > 0) structure += over(part, area) * structureOf(g, boundsOf(g)!, STRUCTURE_CUTS);
    }
  }
  const mirror = !centerpiece || plan.center === null ? 1 : mirrorOf(frames, plan.center.box);

  const clear = 1 - unit(wrapped);

  const tidy = tidiness(frames, gap, q);

  const related = piece === null ? 1 : relation(frames, piece, plan.side!, gap);
  // Frames above the piece and frames beside it that do not meet read as two groups, whatever the piece does between them.
  const whole = piece === null ? 1 : together(frames, gap + HELD_SLACK * gap + q);

  return weighted(
    { fill, clear, tidy, outline, structure, mirror, edge, attached, straggler, height, anchor, center, aspect, balance, lines, gaps, low, relation: related, together: whole },
    plan.mode,
    env.lineWeight,
  );
}
