/**
 * The board: one variant's packing in progress, and the validity test every
 * position goes through.
 *
 * A position is valid when the piece is inside the zone, at least each
 * obstacle's clearance from that obstacle and at least the gap from every
 * placed piece. These are the same comparisons `validatePlacements` makes
 * (separation = the larger of the two axis gaps), on the real rectangles, with
 * no inflating or rounding in between. Every position the packer or a clean-up
 * pass accepts has been through `probe`, which is why a finished layout cannot
 * break the contract.
 *
 * `probe` also records how the piece would sit: the length of each of its four
 * sides that faces a neighbour at exactly the gap ("touching"), and how many
 * of its edges continue a touching neighbour's edge line, or, where neither
 * edge on that axis does, whether its centre line continues the neighbour's
 * (a small frame centred on a tall one beside it is aligned with it too). `hold` turns the
 * first into "sides covered", 0 to 4, the measure of how well a piece is
 * attached to the cluster. The record lives on the board and is overwritten by
 * the next probe: the hot loop makes no garbage.
 *
 * In a region plan it also counts the lines the piece shares with the focal frame
 * (focal.ts) when it touches it: `board.alignedFocal`, which cost.ts rewards on top
 * of `aligned`. The two add up: a frame centred on the focal frame beside it earns
 * `COST_ALIGNED` for the centre line in `aligned` and `COST_FOCAL_ALIGNED` for it
 * in `alignedFocal`, as an edge shared with the focal frame does.
 *
 * Besides placed pieces, a piece can line up with "friends": the centerpiece
 * (which also holds a piece, at its clearance) and small obstacles whose
 * keep-out lies inside the target, which are treated as one more small frame
 * for alignment only.
 */
import type { Piece } from './blocks';
import { grow, inside, right, roundQ, top, type Box } from './box';
import { focalPoint, sharedLines } from './focal';
import type { Env, Plan } from './plan';
import type { Variant } from './variants';

export interface Placed extends Box {
  readonly piece: Piece;
}

/** Something a candidate position can be measured from. */
export interface Ref {
  readonly box: Box;
  /** The distance a piece must keep from `box`. */
  readonly need: number;
  /** Friends attract alignment; plain obstacles are only avoided. */
  readonly friendly: boolean;
}

export const LEFT = 0;
export const RIGHT = 1;
export const BOTTOM = 2;
export const TOP = 3;

export interface Board {
  readonly env: Env;
  readonly plan: Plan;
  readonly variant: Variant;
  readonly placed: Placed[];
  readonly friends: readonly Ref[];
  readonly plain: readonly Ref[];
  readonly centerRef: Ref | null;
  /** Bounding box of the pieces as the greedy pass left them. Infinite while nothing is placed. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /**
   * Where the first piece's center goes in a region plan (`startPoint`), and what distance out (cost.ts
   * `reach`) is measured from until that piece, the focal frame, is placed; from then on, from its centre.
   */
  readonly startX: number;
  readonly startY: number;
  /**
   * Whether `alignedFocal` is counted: in a region plan, against the first piece placed (`placed[0]`), the
   * focal frame. Around or beside a staying piece the piece's edges already count in `aligned`, so it earns
   * no focal bonus on top (focal.ts).
   */
  readonly focalFirst: boolean;
  /** Area of the largest piece, at least 1. */
  readonly maxArea: number;
  /**
   * The most common piece height (a block counts as one piece of its own height), ties going to the larger. Only a
   * piece this tall earns the shelf credits for a bottom or top edge on the target or the cluster box (cost.ts): a
   * row of frames of one height is a line, frames of three heights on one bottom line are an accident.
   */
  readonly modalH: number;
  /** Running mass of the cluster and its moments, for the balance term. A centerpiece counts as mass on the axis. */
  area: number;
  mx: number;
  my: number;
  /** Written by `probe`: touching length per side (LEFT, RIGHT, BOTTOM, TOP) and aligned edge count. */
  readonly touch: [number, number, number, number];
  aligned: number;
  /** Written by `probe`: edges and centre lines shared with the focal piece, when the piece touches it. */
  alignedFocal: number;
  /** Candidate positions this variant may still weigh. */
  evaluations: number;
}

export function createBoard(env: Env, plan: Plan, variant: Variant, evaluations: number): Board {
  const friends: Ref[] = [];
  const plain: Ref[] = [];
  let centerRef: Ref | null = null;
  for (const f of env.fixtures) {
    if (f === plan.center) {
      centerRef = { box: f.box, need: f.clearance, friendly: true };
      friends.push(centerRef);
      continue;
    }
    // A small obstacle swallowed by the target: its keep-out, less the gap, acts as a frame to align with.
    const virtual = grow(f.box, f.clearance - env.gap);
    const swallowed =
      !f.large && !variant.bottomLeft && virtual.w > 0 && virtual.h > 0 && variant.targets.some((t) => inside(virtual, t));
    if (swallowed) friends.push({ box: virtual, need: env.gap, friendly: true });
    else plain.push({ box: f.box, need: f.clearance, friendly: false });
  }
  const start = startPoint(variant, env.gap, plan, env);
  const centerArea = plan.center === null ? 0 : plan.center.box.w * plan.center.box.h;
  return {
    env,
    plan,
    variant,
    startX: start.x,
    startY: start.y,
    focalFirst: plan.center === null,
    maxArea: variant.order.reduce((m, p) => Math.max(m, p.w * p.h), 1),
    modalH: modalHeight(variant.order),
    area: centerArea,
    mx: centerArea * plan.axisX,
    my: 0,
    placed: [],
    friends,
    plain,
    centerRef,
    x0: Infinity,
    y0: Infinity,
    x1: -Infinity,
    y1: -Infinity,
    touch: [0, 0, 0, 0],
    aligned: 0,
    alignedFocal: 0,
    evaluations,
  };
}

/**
 * Where the first piece's center goes in a region plan, at the focal point's height (focal.ts).
 *
 * The preferred x:
 *  - Edge: when centering the first piece in the plan's region would leave a strip on each side too narrow
 *    for half of the other frames, while one strip of twice the width would hold them, it starts from the
 *    target's left or right edge (`variant.edge`): on a narrow wall this is the difference between one
 *    centered column and two columns. The rule is judged on the region, the wall the cluster lives on, not
 *    on the target box, which is often narrow on a roomy wall; and on frames, not pieces, since a block of
 *    small frames is wider than any of its frames.
 *  - Otherwise a swing variant's focal point, off the axis (`variant.swing`).
 *  - Otherwise the plan's axis, clamped into the target.
 *
 * With `env` given, the preferred x is kept if the first piece centred there at the focal point's height (the
 * anchor height plus a re-pack's lift) is inside the zone and clear of every fixture's keep-out; if not, the axis, then the swing
 * mirrored to the other side; if none of them is clear, the preferred x, and the packer puts the piece at the
 * nearest valid spot: beside the fixture or over it, whichever is nearer (sliding it sideways at the same height
 * instead pushed the focal frame off the axis on the switch wall, where it belongs just above the switch). The target's edge is not a fallback: on a roomy wall with a switch beside the axis (the
 * example room between the doors) it sent the focal frame to the far side of the wall, where the cluster wrapped
 * the switch from below; nudged off the switch by the packer instead, it stays the base on the line.
 */
export function startPoint(variant: Variant, gap: number, plan: Plan, env: Env | null = null): { x: number; y: number } {
  const t = variant.targets[0]!;
  const focal = focalPoint(plan, variant);
  const first = variant.order[0];
  if (first === undefined) return focal;
  const axis = focalPoint(plan, { ...variant, swing: 0 }).x;
  const edge = variant.edge < 0 ? t.x + first.w / 2 : right(t) - first.w / 2;
  // Frames, not pieces: a block of small frames is wider than any of its frames, and would make a roomy wall look narrow.
  const others = variant.order.slice(1).flatMap((p) => p.members.map((m) => m.item));
  const fitBeside = (room: number): number => others.filter((it) => it.w + gap <= room).length;
  const half = others.length / 2;
  const room = plan.region.w - first.w;
  const narrow = others.length > 0 && fitBeside(room / 2) < half && fitBeside(room) >= half;
  const mirrored = focalPoint(plan, { ...variant, swing: variant.swing === 1 ? -1 : variant.swing === -1 ? 1 : 0 }).x;
  const order = [narrow ? edge : focal.x, axis, mirrored];
  if (env !== null) {
    for (const x of order) if (clearAt(env, x, focal.y, first.w, first.h)) return { x, y: focal.y };
  }
  return { x: order[0]!, y: focal.y };
}

/** The most common height among `pieces`, ties going to the larger; 0 for none. */
function modalHeight(pieces: readonly Piece[]): number {
  const count = new Map<number, number>();
  for (const p of pieces) count.set(p.h, (count.get(p.h) ?? 0) + 1);
  let best = 0;
  let most = 0;
  for (const [h, c] of count) {
    if (c > most || (c === most && h > best)) {
      best = h;
      most = c;
    }
  }
  return best;
}

/** Whether a `w` x `h` piece centred at (cx, cy), on the grid as the packer would put it, is inside the zone and clear of every keep-out. */
function clearAt(env: Env, cx: number, cy: number, w: number, h: number): boolean {
  const { zone, q } = env;
  const x = roundQ(cx - w / 2, q);
  const y = roundQ(cy - h / 2, q);
  if (x < zone.x || y < zone.y || x + w > right(zone) || y + h > top(zone)) return false;
  return env.fixtures.every((f) => {
    const p = f.box;
    return Math.max(x - right(p), p.x - x - w) >= f.clearance || Math.max(y - top(p), p.y - y - h) >= f.clearance;
  });
}

/** Adds a piece and grows the bounding box and the mass. The caller has probed the position. */
export function place(board: Board, piece: Piece, x: number, y: number): void {
  const a = piece.w * piece.h;
  board.area += a;
  board.mx += a * (x + piece.w / 2);
  board.my += a * (y + piece.h / 2);
  board.placed.push({ piece, x, y, w: piece.w, h: piece.h });
  board.x0 = Math.min(board.x0, x);
  board.y0 = Math.min(board.y0, y);
  board.x1 = Math.max(board.x1, x + piece.w);
  board.y1 = Math.max(board.y1, y + piece.h);
}

/**
 * Is a `w` x `h` piece valid at (x, y)? On true, `board.touch` and
 * `board.aligned` describe its contact there. `skip` is the index in
 * `board.placed` of the piece being moved, or -1.
 *
 * A neighbour "touches" when it faces the piece at its required distance, or
 * within a quantum more (for gaps that are not on the grid). An edge is
 * "aligned" when it continues a touching neighbour's edge line; where neither
 * edge across that side does, a centre line within a quantum of the
 * neighbour's counts as one, the same tolerance shape.ts `lines` gives centres
 * (the centerpiece's edges too are within a quantum). The loop over
 * the placed pieces is the hottest code in Salon, hence the local variables.
 */
export function probe(board: Board, x: number, y: number, w: number, h: number, skip: number): boolean {
  const { zone, fixtures, gap, q } = board.env;
  const x1 = x + w;
  const y1 = y + h;
  if (x < zone.x || y < zone.y || x1 > right(zone) || y1 > top(zone)) return false;
  for (const f of fixtures) {
    const p = f.box;
    if (Math.max(x - right(p), p.x - x1) < f.clearance && Math.max(y - top(p), p.y - y1) < f.clearance) return false;
  }

  let left = 0;
  let rightSide = 0;
  let bottom = 0;
  let topSide = 0;
  let aligned = 0;
  let focal = 0;

  // The centerpiece holds a piece at its clearance, and its edges are within a quantum of "aligned".
  const c = board.centerRef;
  if (c !== null) {
    const p = c.box;
    const gx = Math.max(x - right(p), p.x - x1);
    const gy = Math.max(y - top(p), p.y - y1);
    if (gy < 0 && gx < c.need + q) {
      const length = Math.min(y1, top(p)) - Math.max(y, p.y);
      if (p.x > x) rightSide += length;
      else left += length;
      const lines = (Math.abs(y - p.y) < q ? 1 : 0) + (Math.abs(y1 - top(p)) < q ? 1 : 0);
      aligned += lines > 0 ? lines : Math.abs(2 * y + h - 2 * p.y - p.h) <= 2 * q ? 1 : 0;
    } else if (gx < 0 && gy < c.need + q) {
      const length = Math.min(x1, right(p)) - Math.max(x, p.x);
      if (p.y > y) topSide += length;
      else bottom += length;
      const lines = (Math.abs(x - p.x) < q ? 1 : 0) + (Math.abs(x1 - right(p)) < q ? 1 : 0);
      aligned += lines > 0 ? lines : Math.abs(2 * x + w - 2 * p.x - p.w) <= 2 * q ? 1 : 0;
    }
  }

  const { placed } = board;
  const near = gap + q;
  // Centres within a quantum of each other are level, as in shape.ts `lines` (twice the centre, so twice the quantum).
  const q2 = 2 * q;
  const focalFirst = board.focalFirst && skip !== 0;
  for (let i = 0; i < placed.length; i++) {
    if (i === skip) continue;
    const p = placed[i]!;
    const px1 = p.x + p.w;
    const py1 = p.y + p.h;
    const gx = Math.max(x - px1, p.x - x1);
    const gy = Math.max(y - py1, p.y - y1);
    if (gx < gap && gy < gap) return false;
    if (gy < 0) {
      if (gx >= near) continue;
      const length = Math.min(y1, py1) - Math.max(y, p.y);
      if (p.x > x) rightSide += length;
      else left += length;
      if (y === p.y) aligned++;
      if (y1 === py1) aligned++;
      else if (y !== p.y && Math.abs(2 * y + h - p.y - py1) <= q2) aligned++;
      if (i === 0 && focalFirst) focal = sharedLines(p, x, y, w, h, true);
    } else if (gx < 0 && gy < near) {
      const length = Math.min(x1, px1) - Math.max(x, p.x);
      if (p.y > y) topSide += length;
      else bottom += length;
      if (x === p.x) aligned++;
      if (x1 === px1) aligned++;
      else if (x !== p.x && Math.abs(2 * x + w - p.x - px1) <= q2) aligned++;
      if (i === 0 && focalFirst) focal = sharedLines(p, x, y, w, h, false);
    }
  }
  board.touch[LEFT] = left;
  board.touch[RIGHT] = rightSide;
  board.touch[BOTTOM] = bottom;
  board.touch[TOP] = topSide;
  board.aligned = aligned;
  board.alignedFocal = focal;
  return true;
}

/** Share of a side of length `side` covered by `length` of touching neighbour, 0..1. */
const covered = (length: number, side: number): number => (length >= side ? 1 : length / side);

/** Sides of a `w` x `h` piece covered by neighbours at the gap, 0..4, from the last probe. */
export function hold(board: Board, w: number, h: number): number {
  const t = board.touch;
  return covered(t[LEFT], h) + covered(t[RIGHT], h) + covered(t[BOTTOM], w) + covered(t[TOP], w);
}
