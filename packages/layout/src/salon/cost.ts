/**
 * The cost of putting a piece at a position. The greedy packer takes the
 * cheapest valid candidate; all of the layout's character comes from here.
 * Costs are in sixteenths, so one unit is "a sixteenth further out".
 *
 * `positionCost` needs no look at the neighbours (bottom-left fallbacks only
 * pack lowest-first, leftmost next, and pay none of the terms below):
 *
 *  + distance out (`reach`), scaled down for small pieces so they go where
 *    they fit instead of crowding the middle. Gravity (focal.ts): it is
 *    measured from the focal piece, and below it the vertical part counts
 *    `GRAVITY_BELOW` (1.5) times, so a cluster builds up and out from its
 *    base and only reluctantly down. In a region plan it is the piece's far
 *    extent from the focal point (the centerline on the plan's axis), in a
 *    norm stretched to the target's proportions (a far corner counts the same
 *    as a far side). Around a centerpiece it is how far the piece sticks out
 *    past the obstacle's sides or its top and bottom; a piece above or below
 *    is also pulled toward the axis, so that row fills from the middle and
 *    has no hole in it;
 *  + 2 per sixteenth outside the target box (the nearest one, if two);
 *  + 2 per sixteenth a frame's centre is below the low line, 18" under the
 *    wall's centerline (`lowCost`), in every plan kind and for the first
 *    piece of a region plan too: a soft floor, never a hard one. A block of
 *    small frames is charged frame by frame (`pieceLowCost`), so the lower
 *    frame of a stack is not low for free because the block's middle is not;
 *  + 1 per sixteenth the cluster's center of mass would sit off the axis
 *    (and, in a region plan, off the plan's anchor height: the centerline, not
 *    the target's mid-height, which is the line only when the target is
 *    centred on it);
 *  - 0.5 per sixteenth of the piece's edge on a target edge (`flushCredit`);
 *  - 96 per edge on the bounding box of the pieces placed so far. This one is
 *    what gives the cluster a straight outline.
 *  Both count a bottom or top edge only for a piece of the most common height
 *  (`board.modalH`): pieces of one height on one line are a row, but a bottom
 *  line rewarded for every height is a shelf that frames of three heights end
 *  up sitting on by accident. Left and right edges count for every piece.
 *
 * `contactBonus` is what the neighbours take off, from the last probe:
 *
 *  - 0.25 per sixteenth of edge facing a neighbour at exactly the gap;
 *  - 24 per edge that continues a touching neighbour's edge line, or centre
 *    line where no edge on that axis does (board.ts `probe`);
 *  - 48 more per edge or centre line shared with the focal frame it touches
 *    (region plans);
 *  - 32 per side that has a neighbour.
 *
 * Floating point is used freely: costs only order candidates, positions stay
 * whole. Only +, -, *, / and sqrt are used, which IEEE 754 defines exactly,
 * so every engine picks the same candidate.
 */
import type { Member } from './blocks';
import type { Board } from './board';
import { right, top } from './box';
import type { Env } from './plan';
import {
  COST_ALIGNED,
  COST_BALANCE,
  COST_BOX_FLUSH,
  COST_CONTACT,
  COST_FOCAL_ALIGNED,
  COST_LOW,
  COST_OUTSIDE,
  COST_ROW_PULL,
  COST_SIDE,
  COST_TARGET_FLUSH,
  GRAVITY_BELOW,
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

/**
 * How far out the piece is, as a horizontal and a vertical part, in sixteenths, measured from the focal piece
 * (focal.ts): in a region plan from the focal frame's centre once it is placed (`placed[0]`), so that where a
 * fixture displaced it the base is still the frame, and from the start point before that; stretched to the
 * target's proportions. Otherwise from the keep-out of `plan.center`. Below the focal piece the vertical part counts
 * `GRAVITY_BELOW` times: in a region plan the piece's whole vertical extent from the focal point (the distance of its
 * centre plus half its height) when its centre is below the focal point, so a neighbour level with the focal frame, or
 * above it, pays nothing extra and only one hanging lower does. (Charging the lower half of a level neighbour made a
 * stack above the focal frame cheaper than a neighbour beside it: towers.) Around a centerpiece, how far it sticks out
 * below the obstacle's bottom.
 */
export function reachParts(board: Board, x: number, y: number, w: number, h: number): { ex: number; ey: number } {
  const c = board.plan.center;
  if (c !== null) {
    const ex = Math.max(0, c.box.x - c.clearance - x, x + w - (right(c.box) + c.clearance));
    let ey = Math.max(0, GRAVITY_BELOW * (c.box.y - y), y + h - top(c.box));
    if (ey > 0) ey += COST_ROW_PULL * Math.abs(x + w / 2 - board.plan.axisX);
    return { ex, ey };
  }
  const t = board.variant.targets[0]!;
  const scale = (t.w + t.h) / 4;
  const base = board.placed[0];
  const fx = base === undefined ? board.startX : base.x + base.w / 2;
  const fy = base === undefined ? board.startY : base.y + base.h / 2;
  const ex = ((Math.abs(x + w / 2 - fx) + w / 2) / (t.w / 2)) * scale;
  const dy = y + h / 2 - fy;
  const ey = (((dy < 0 ? -dy : dy) + h / 2) / (t.h / 2)) * scale * (dy < 0 ? GRAVITY_BELOW : 1);
  return { ex, ey };
}

/** How far out the piece is, in sixteenths: `reachParts` in the variant's norm. */
export function reach(board: Board, x: number, y: number, w: number, h: number): number {
  const { ex, ey } = reachParts(board, x, y, w, h);
  return norm(ex, ey, board.variant.norm);
}

/**
 * `COST_LOW` per sixteenth a piece at height `y`, `h` tall, has its centre below the low line, `LOW_REACH`
 * under the wall's centerline; 0 at or above it.
 */
export function lowCost(env: Env, y: number, h: number): number {
  return COST_LOW * Math.max(0, env.anchorY - LOW_REACH - (y + h / 2));
}

/**
 * `lowCost` of a piece at height `y`, frame by frame: a block of small frames (`members`) pays for each of its
 * frames whose centre is under the low line, not for the block's middle. A single frame pays `lowCost`.
 */
export function pieceLowCost(env: Env, y: number, h: number, members: readonly Member[] | null): number {
  if (members === null || members.length < 2) return lowCost(env, y, h);
  let sum = 0;
  for (const m of members) sum += lowCost(env, y + m.dy, m.item.h);
  return sum;
}

/** The cost of a `w` x `h` piece at (x, y); `members` are its frames when it is a block (blocks.ts), for `pieceLowCost`. */
export function positionCost(
  board: Board,
  x: number,
  y: number,
  w: number,
  h: number,
  members: readonly Member[] | null = null,
): number {
  const { env } = board;
  const { zone } = env;
  const { plan, variant, placed } = board;
  if (variant.bottomLeft) return (y - zone.y) * 4 * zone.w + (x - zone.x);
  const low = pieceLowCost(env, y, h, members);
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

  cost -= COST_TARGET_FLUSH * flushCredit(board, x, y, w, h);

  // A shelf is credited only to a piece of the modal height, as in `flushCredit`.
  const shelf = h === board.modalH;
  let edges = 0;
  if (x === board.x0) edges++;
  if (x + w === board.x1) edges++;
  if (shelf && y === board.y0) edges++;
  if (shelf && y + h === board.y1) edges++;
  return cost - COST_BOX_FLUSH * edges;
}

/**
 * Length of a `w` x `h` piece's edges at (x, y) that lie on an edge of a target box: its height for a left or right
 * edge, its width for a bottom or top edge, the latter only when the piece is of the modal height (`board.modalH`).
 */
export function flushCredit(board: Board, x: number, y: number, w: number, h: number): number {
  const shelf = h === board.modalH;
  let flush = 0;
  for (const b of board.variant.targets) {
    if (x === b.x) flush += h;
    if (x + w === right(b)) flush += h;
    if (shelf && y === b.y) flush += w;
    if (shelf && y + h === top(b)) flush += w;
  }
  return flush;
}

/** What contact and alignment take off the cost, from the last probe. */
export function contactBonus(board: Board): number {
  if (board.variant.bottomLeft) return 0;
  const t = board.touch;
  let sides = 0;
  for (const length of t) if (length > 0) sides++;
  return (
    COST_CONTACT * (t[0] + t[1] + t[2] + t[3]) +
    COST_ALIGNED * board.aligned +
    COST_FOCAL_ALIGNED * board.alignedFocal +
    COST_SIDE * sides
  );
}
