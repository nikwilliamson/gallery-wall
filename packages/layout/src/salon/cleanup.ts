/**
 * Clean-up passes, run in this order on a finished greedy packing. Each one
 * only ever moves a piece to a position that passes `probe`, so the layout
 * stays valid throughout.
 *
 * 1. Pocket fill. The greedy pass places each piece knowing only the pieces
 *    before it, so late small pieces can end up hanging off a corner while a
 *    pocket that formed afterwards sits empty. Smallest first, each piece in
 *    the smaller half, and any piece with less than one full side covered, is
 *    tried at every candidate position and moved to where the most of its
 *    sides are covered, less a charge for sticking out past the other pieces
 *    or the target. A piece already covered on two sides and inside the rest
 *    of the cluster is left alone. A move must be clearly better (0.3 of a
 *    side), which also keeps the pass from shuffling pieces back and forth.
 *    A seat whose frames are centred under the low line pays for it too
 *    (`POCKET_LOW`), frame by frame, so a pocket at knee height is no free
 *    home for a small frame.
 *
 * 2. Justify. A rim piece that stops a little short of the cluster's outer
 *    edge (within 3") moves out to it, so the outline is a straight line. This
 *    opens the gap behind the piece, and the product's rule is one gap
 *    everywhere, so the move is allowed only when nobody is left hanging: the
 *    piece itself must still have a side and a half covered by neighbours at
 *    exactly the gap, and every neighbour it faced before must still face
 *    someone at exactly the gap afterwards.
 *
 * 3. Recenter (region plans). The whole cluster is slid so its bounding box is
 *    centered on the plan's axis and its visual centre (the frames' area-weighted
 *    centre, centre.ts) is at the anchor height. A slide down that would put
 *    frames under the low line pays `COST_LOW` per sixteenth per frame against
 *    `COST_BALANCE` per sixteenth left off the line, so it stops where the
 *    first frame would cross (`slideDown`). If the full move would
 *    hit an obstacle or leave the region, shorter moves and single-axis moves
 *    are tried in turn.
 */
import { hold, probe, type Board, type Placed } from './board';
import { framesOf } from './blocks';
import { candidates } from './candidates';
import { centreTarget, compositionCentreY, focalObject } from './centre';
import { lowCost, outside, pieceLowCost, reach } from './cost';
import { boundsOf, clamp, inside, right, top, truncQ, type Box } from './box';
import type { Env, Plan } from './plan';
import {
  COST_BALANCE,
  COST_LOW,
  JUSTIFY_HOLD,
  JUSTIFY_REACH,
  LOW_REACH,
  POCKET_GAIN,
  POCKET_LOW,
  POCKET_OUTSIDE,
  POCKET_PASSES,
  POCKET_POKE,
  POCKET_REACH,
  POCKET_SHARE,
} from './tuning';

const areaOf = (b: Box): number => b.w * b.h;

/** How far a `w` x `h` piece at (x, y) sticks out of `box`, summed over the four sides. */
const poke = (box: Box, x: number, y: number, w: number, h: number): number =>
  Math.max(0, box.x - x) + Math.max(0, x + w - right(box)) + Math.max(0, box.y - y) + Math.max(0, y + h - top(box));

export function pocketFill(board: Board): void {
  const { placed } = board;
  if (placed.length < 2) return;
  const t = board.variant.targets[0]!;
  const scale = (t.w + t.h) / 4;
  const byArea = placed.map((_, i) => i).sort((i, j) => areaOf(placed[i]!) - areaOf(placed[j]!) || i - j);
  const small = new Set(byArea.slice(0, Math.ceil(placed.length * POCKET_SHARE)));

  for (let pass = 0; pass < POCKET_PASSES; pass++) {
    let moved = false;
    for (const i of byArea) {
      const b = placed[i]!;
      probe(board, b.x, b.y, b.w, b.h, i);
      const held = hold(board, b.w, b.h);
      if (!small.has(i) && held >= 1) continue;
      const rest = boundsOf(placed.filter((_, j) => j !== i))!;
      if (held >= 2 && inside(b, rest)) continue;
      // How good a seat (x, y) is, in sides covered. Reads the last probe.
      const seat = (x: number, y: number): number =>
        hold(board, b.w, b.h) -
        poke(rest, x, y, b.w, b.h) / POCKET_POKE -
        outside(board, x, y, b.w, b.h) / POCKET_OUTSIDE -
        reach(board, x, y, b.w, b.h) / (POCKET_REACH * scale) -
        pieceLowCost(board.env, y, b.h, b.piece.members) / (COST_LOW * POCKET_LOW);
      let best = seat(b.x, b.y) + POCKET_GAIN;
      let nx = b.x;
      let ny = b.y;
      const list = candidates(board, b.w, b.h, i, false);
      for (let k = 0; k < list.length; k += 2) {
        if (board.evaluations <= 0) return;
        board.evaluations--;
        const x = list[k]!;
        const y = list[k + 1]!;
        if (!probe(board, x, y, b.w, b.h, i)) continue;
        const s = seat(x, y);
        if (s > best) {
          best = s;
          nx = x;
          ny = y;
        }
      }
      if (nx !== b.x || ny !== b.y) {
        placed[i] = { ...b, x: nx, y: ny };
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Indices of the pieces that face piece `i` at exactly the gap. */
function touching(board: Board, i: number): number[] {
  const { placed } = board;
  const { gap, q } = board.env;
  const a = placed[i]!;
  const out: number[] = [];
  for (let j = 0; j < placed.length; j++) {
    if (j === i) continue;
    const b = placed[j]!;
    const gx = Math.max(a.x - right(b), b.x - right(a));
    const gy = Math.max(a.y - top(b), b.y - top(a));
    if ((gx >= gap && gx < gap + q && gy < 0) || (gy >= gap && gy < gap + q && gx < 0)) out.push(j);
  }
  return out;
}

export function justify(board: Board): void {
  const { placed } = board;
  const { q } = board.env;
  if (placed.length === 0) return;
  const all = boundsOf(placed)!;
  for (let i = 0; i < placed.length; i++) {
    const b = placed[i]!;
    const moves: ReadonlyArray<readonly [number, number]> = [
      [all.x - b.x, 0],
      [right(all) - right(b), 0],
      [0, all.y - b.y],
      [0, top(all) - top(b)],
    ];
    for (const [mx, my] of moves) {
      // Whole quanta only: with odd-sized frames the outer edge can be off the grid.
      const dx = truncQ(mx, q);
      const dy = truncQ(my, q);
      const d = Math.abs(dx) + Math.abs(dy);
      if (d === 0 || d > JUSTIFY_REACH) continue;
      const cur = placed[i]!;
      const next: Placed = { ...cur, x: cur.x + dx, y: cur.y + dy };
      // Never down into knee height, nor further into it: the outline is not worth a low frame.
      const lower = pieceLowCost(board.env, next.y, next.h, next.piece.members) > pieceLowCost(board.env, cur.y, cur.h, cur.piece.members);
      if (dy < 0 && lower) continue;
      if (!probe(board, next.x, next.y, next.w, next.h, i) || hold(board, next.w, next.h) < JUSTIFY_HOLD) continue;
      const neighbours = touching(board, i);
      placed[i] = next;
      const stranded = neighbours.some((j) => touching(board, j).length === 0);
      if (stranded) placed[i] = cur;
    }
  }
}

/**
 * How far down (a negative `dy`, at most `want` down) to slide `frames` whose visual centre is that far above
 * its target. Sliding pays `COST_BALANCE` per sixteenth the centre is left off the target and `COST_LOW` per
 * sixteenth per frame for what the slide adds under the low line (`lowCost`; frames already under it pay only
 * for going further). Up slides add nothing under the line, so `want` up comes back as it is. The cost is
 * piecewise linear and convex in the slide, so its least is at `want`, at 0, or where a frame's centre meets
 * the low line; ties go to the shorter slide.
 */
export function slideDown(env: Env, frames: readonly Box[], want: number): number {
  if (want >= 0) return want;
  const added = (dy: number): number => {
    let sum = 0;
    for (const f of frames) sum += lowCost(env, f.y + dy, f.h) - lowCost(env, f.y, f.h);
    return sum;
  };
  const cost = (dy: number): number => COST_BALANCE * (dy - want) + added(dy);
  let best = 0;
  let least = cost(0);
  const stops = [want];
  for (const f of frames) {
    const meet = env.anchorY - LOW_REACH - (f.y + f.h / 2);
    if (meet < 0 && meet > want) stops.push(meet);
  }
  for (const dy of stops) {
    const c = cost(dy);
    if (c < least || (c === least && dy > best)) {
      least = c;
      best = dy;
    }
  }
  return best;
}

/**
 * Slides the whole cluster toward the plan's anchor, as far as stays valid: across, its bounding box onto
 * the axis; up or down, its visual centre (centre.ts, measured on the frames the pieces hold) onto
 * `centreTarget`, but down only as far as `slideDown` allows.
 */
export function recenter(env: Env, plan: Plan, boxes: Placed[]): void {
  if (boxes.length === 0) return;
  const bb = boundsOf(boxes)!;
  const { zone, q } = env;
  const limit = inside(bb, plan.region) ? plan.region : zone;
  const frames = boxes.flatMap((b) => framesOf(b.piece, b.x, b.y));
  const cy = compositionCentreY(frames, focalObject(env, plan, frames));
  const fullX = clamp(plan.axisX - (bb.x + bb.w / 2), limit.x - bb.x, right(limit) - right(bb));
  const fullY = slideDown(env, frames, clamp(centreTarget(env, plan) - cy, limit.y - bb.y, top(limit) - top(bb)));
  const clear = (b: Box): boolean =>
    inside(b, zone) &&
    env.fixtures.every((f) => {
      const p = f.box;
      return Math.max(b.x - right(p), p.x - right(b)) >= f.clearance || Math.max(b.y - top(p), p.y - top(b)) >= f.clearance;
    });
  const tries: Array<readonly [number, number]> = [];
  for (const f of [1, 0.75, 0.5, 0.25]) tries.push([fullX * f, fullY * f]);
  for (const f of [1, 0.5]) tries.push([fullX * f, 0], [0, fullY * f]);
  for (const [fx, fy] of tries) {
    const dx = truncQ(fx, q);
    const dy = truncQ(fy, q);
    if (dx === 0 && dy === 0) continue;
    const moved = boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
    if (moved.every(clear)) {
      moved.forEach((b, i) => (boxes[i] = b));
      return;
    }
  }
}
