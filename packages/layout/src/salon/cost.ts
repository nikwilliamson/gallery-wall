/**
 * The cost of putting a piece at a position. The greedy packer takes the
 * cheapest valid candidate; all of the layout's character comes from here.
 * Costs are in sixteenths, so one unit is "a sixteenth further out".
 *
 * `positionCost` needs no look at the neighbours (bottom-left fallbacks only
 * pack lowest-first, leftmost next, and pay none of the terms below):
 *
 *  + distance out (`reach`), scaled down for small pieces so they go where
 *    they fit instead of crowding the middle. In a region plan it is the
 *    piece's far extent from the target's center, in a norm stretched to the
 *    target's proportions (a far corner counts the same as a far side). Around
 *    a centerpiece it is how far the piece sticks out past the obstacle's
 *    sides or its top and bottom; a piece above or below is also pulled toward
 *    the axis, so that row fills from the middle and has no hole in it;
 *  + 2 per sixteenth outside the target box (the nearest one, if two);
 *  + 2 per sixteenth the piece's centre is below the low line, 18" under the
 *    wall's centerline (`lowCost`), in every plan kind and for the first
 *    piece of a region plan too: a soft floor, never a hard one;
 *  + 1 per sixteenth the cluster's center of mass would sit off the axis
 *    (and, in a region plan, off the plan's anchor height: the centerline, not
 *    the target's mid-height, which is the line only when the target is
 *    centred on it);
 *  - 0.5 per sixteenth of the piece's edge on a target edge;
 *  - 96 per edge on the bounding box of the pieces placed so far. This one is
 *    what gives the cluster a straight outline.
 *
 * `contactBonus` is what the neighbours take off, from the last probe:
 *
 *  - 0.25 per sixteenth of edge facing a neighbour at exactly the gap;
 *  - 24 per edge that continues a touching neighbour's edge line;
 *  - 32 per side that has a neighbour.
 *
 * Floating point is used freely: costs only order candidates, positions stay
 * whole. Only +, -, *, / and sqrt are used, which IEEE 754 defines exactly,
 * so every engine picks the same candidate.
 */
import type { Board } from './board';
import { right, top } from './box';
import type { Env } from './plan';
import {
  COST_ALIGNED,
  COST_BALANCE,
  COST_BOX_FLUSH,
  COST_CONTACT,
  COST_LOW,
  COST_OUTSIDE,
  COST_ROW_PULL,
  COST_SIDE,
  COST_TARGET_FLUSH,
  LOW_REACH,
  SMALL_FRAME_PULL,
} from './tuning';

/** (a^p + b^p)^(1/p) for p a power of two, by squaring and square roots. */
export function norm(a: number, b: number, p: number): number {
  let ap = a;
  let bp = b;
  for (let k = p; k > 1; k /= 2) {
    ap *= ap;
    bp *= bp;
  }
  let s = ap + bp;
  for (let k = p; k > 1; k /= 2) s = Math.sqrt(s);
  return s;
}

/** How far the piece sticks out of the target: of whichever target box it sticks out of least. */
export function outside(board: Board, x: number, y: number, w: number, h: number): number {
  let least = Infinity;
  for (const t of board.variant.targets) {
    const out =
      Math.max(0, t.x - x) + Math.max(0, x + w - right(t)) + Math.max(0, t.y - y) + Math.max(0, y + h - top(t));
    if (out < least) least = out;
  }
  return least;
}

/** How far out the piece is, in sixteenths. */
export function reach(board: Board, x: number, y: number, w: number, h: number): number {
  const c = board.plan.center;
  const t = board.variant.targets[0]!;
  let ex: number;
  let ey: number;
  if (c !== null) {
    ex = Math.max(0, c.box.x - c.clearance - x, x + w - (right(c.box) + c.clearance));
    ey = Math.max(0, c.box.y - y, y + h - top(c.box));
    if (ey > 0) ey += COST_ROW_PULL * Math.abs(x + w / 2 - board.plan.axisX);
  } else {
    const scale = (t.w + t.h) / 4;
    ex = ((Math.abs(x + w / 2 - (t.x + t.w / 2)) + w / 2) / (t.w / 2)) * scale;
    ey = ((Math.abs(y + h / 2 - (t.y + t.h / 2)) + h / 2) / (t.h / 2)) * scale;
  }
  return norm(ex, ey, board.variant.norm);
}

/**
 * `COST_LOW` per sixteenth a piece at height `y`, `h` tall, has its centre below the low line, `LOW_REACH`
 * under the wall's centerline; 0 at or above it.
 */
export function lowCost(env: Env, y: number, h: number): number {
  return COST_LOW * Math.max(0, env.anchorY - LOW_REACH - (y + h / 2));
}

export function positionCost(board: Board, x: number, y: number, w: number, h: number): number {
  const { env } = board;
  const { zone } = env;
  const { plan, variant, placed } = board;
  if (variant.bottomLeft) return (y - zone.y) * 4 * zone.w + (x - zone.x);
  const low = lowCost(env, y, h);
  // The first piece of a region plan goes as near the start point as it can, above the low line.
  if (placed.length === 0 && plan.center === null) {
    const dx = x + w / 2 - board.startX;
    const dy = y + h / 2 - board.startY;
    return Math.sqrt(dx * dx + dy * dy) + low;
  }
  const a = w * h;
  const mass = Math.max(1, board.area + a);
  const offX = (board.mx + a * (x + w / 2)) / mass - plan.axisX;
  const offY = plan.center !== null ? 0 : (board.my + a * (y + h / 2)) / mass - plan.anchorY;
  const pull = Math.max(SMALL_FRAME_PULL, Math.sqrt(a / board.maxArea));
  let cost =
    pull * reach(board, x, y, w, h) +
    COST_OUTSIDE * outside(board, x, y, w, h) +
    COST_BALANCE * Math.sqrt(offX * offX + offY * offY) +
    low;

  let flush = 0;
  for (const b of variant.targets) {
    if (x === b.x) flush += h;
    if (x + w === right(b)) flush += h;
    if (y === b.y) flush += w;
    if (y + h === top(b)) flush += w;
  }
  cost -= COST_TARGET_FLUSH * flush;

  let edges = 0;
  if (x === board.x0) edges++;
  if (x + w === board.x1) edges++;
  if (y === board.y0) edges++;
  if (y + h === board.y1) edges++;
  return cost - COST_BOX_FLUSH * edges;
}

/** What contact and alignment take off the cost, from the last probe. */
export function contactBonus(board: Board): number {
  if (board.variant.bottomLeft) return 0;
  const t = board.touch;
  let sides = 0;
  for (const length of t) if (length > 0) sides++;
  return COST_CONTACT * (t[0] + t[1] + t[2] + t[3]) + COST_ALIGNED * board.aligned + COST_SIDE * sides;
}
