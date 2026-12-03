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
 * of its edges continue a touching neighbour's edge line. `hold` turns the
 * first into "sides covered", 0 to 4, the measure of how well a piece is
 * attached to the cluster. The record lives on the board and is overwritten by
 * the next probe: the hot loop makes no garbage.
 *
 * In a region plan it also counts the lines the piece shares with the focal frame
 * (focal.ts) when it touches it: `board.alignedFocal`, which cost.ts rewards on top
 * of `aligned`.
 *
 * Besides placed pieces, a piece can line up with "friends": the centerpiece
 * (which also holds a piece, at its clearance) and small obstacles whose
 * keep-out lies inside the target, which are treated as one more small frame
 * for alignment only.
 */
import type { Piece } from './blocks';
import { grow, inside, right, top, type Box } from './box';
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
   * The focal point (focal.ts): where the first piece's center goes in a region plan, and what distance out
   * (cost.ts `reach`) is measured from there.
   */
  readonly startX: number;
  readonly startY: number;
  /**
   * The focal point's x before the narrow-wall edge rule moves the first piece (`startPoint`): what the
   * horizontal part of distance out is measured from, so a narrow wall still fills two columns about the
   * axis instead of stacking one column over the piece at the edge. Equal to `startX` otherwise.
   */
  readonly focalX: number;
  /**
   * Whether `alignedFocal` is counted: in a region plan, against the first piece placed (`placed[0]`), the
   * focal frame. Around or beside a staying piece the piece's edges already count in `aligned`, so it earns
   * no focal bonus on top (focal.ts).
   */
  readonly focalFirst: boolean;
  /** Area of the largest piece, at least 1. */
  readonly maxArea: number;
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
  const start = startPoint(variant, env.gap, plan);
  const centerArea = plan.center === null ? 0 : plan.center.box.w * plan.center.box.h;
  return {
    env,
    plan,
    variant,
    startX: start.x,
    startY: start.y,
    focalX: focalPoint(plan, variant).x,
    focalFirst: plan.center === null,
    maxArea: variant.order.reduce((m, p) => Math.max(m, p.w * p.h), 1),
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
 * Where the first piece's center goes in a region plan: the focal point, the plan's axis at its anchor
 * height (the centerline), clamped into the target (focal.ts). One exception: when centering the first
 * piece would leave a strip on each side too narrow for half of the other pieces, while one strip of twice
 * the width would hold them, it starts from the target's left or right edge instead: on a narrow wall this
 * is the difference between one centered column and two columns.
 */
export function startPoint(variant: Variant, gap: number, plan: Plan): { x: number; y: number } {
  const t = variant.targets[0]!;
  const first = variant.order[0]!;
  const focal = focalPoint(plan, variant);
  const others = variant.order.slice(1);
  const fitBeside = (room: number): number => others.filter((p) => p.w + gap <= room).length;
  const half = others.length / 2;
  if (others.length > 0 && fitBeside((t.w - first.w) / 2) < half && fitBeside(t.w - first.w) >= half) {
    return { x: variant.edge < 0 ? t.x + first.w / 2 : right(t) - first.w / 2, y: focal.y };
  }
  return focal;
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
 * "aligned" when it continues a touching neighbour's edge line. The loop over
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
      if (Math.abs(y - p.y) < q) aligned++;
      if (Math.abs(y1 - top(p)) < q) aligned++;
    } else if (gx < 0 && gy < c.need + q) {
      const length = Math.min(x1, right(p)) - Math.max(x, p.x);
      if (p.y > y) topSide += length;
      else bottom += length;
      if (Math.abs(x - p.x) < q) aligned++;
      if (Math.abs(x1 - right(p)) < q) aligned++;
    }
  }

  const { placed } = board;
  const near = gap + q;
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
      if (i === 0 && focalFirst) focal = sharedLines(p, x, y, w, h, true);
    } else if (gx < 0 && gy < near) {
      const length = Math.min(x1, px1) - Math.max(x, p.x);
      if (p.y > y) topSide += length;
      else bottom += length;
      if (x === p.x) aligned++;
      if (x1 === px1) aligned++;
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
