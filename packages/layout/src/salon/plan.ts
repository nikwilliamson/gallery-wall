/**
 * The plan: where the cluster goes, decided before any frame is placed.
 *
 * Obstacles are sorted into large (a square foot or more: doors, windows, TVs,
 * sofas) and small (switches, outlets, vents). Only large ones steer the plan;
 * small ones are just places a frame must keep clear of.
 *
 * The natural anchor is the zone's center x at `anchorY`. Two outcomes:
 *
 *  - "centerpiece": a large obstacle's keep-out (the obstacle grown by its
 *    clearance) covers the natural anchor, and the narrowest frame fits on both
 *    sides of it. The cluster is built around the obstacle and balanced about
 *    its vertical center line. This is the TV wall and the door in mid-wall.
 *
 *  - "region": otherwise the cluster lives in the largest clear rectangle among
 *    the large keep-outs. A rectangle that does not span `anchorY` counts at
 *    half its area and one that cannot hold the largest frame at a quarter, so
 *    a roomy strip above a window does not beat a smaller area at eye level.
 *    The cluster is centered on the rectangle, or on a wide large obstacle
 *    sitting directly under it (a sofa), at `anchorY` clamped into the
 *    rectangle.
 *
 * Those two rules are `basePlan`; Symmetric uses them as they are. Salon's
 * `choosePlan` adds two more for a large staying gallery piece (an obstacle with
 * the role 'piece': art, a mirror, a TV the user is keeping where it is), so the
 * cluster is composed with it instead of only avoiding it:
 *
 *  - "centerpiece" also when a piece is on the zone's vertical center line at
 *    any height, with room for a frame on both sides, and no large keep-out
 *    covers the natural anchor. The cluster is built around it as around a TV,
 *    at the piece's own mid-height.
 *  - "beside": otherwise, when the region is the clear stretch right next to a
 *    piece at the anchor height (the piece's keep-out is the region's left or
 *    right edge), the cluster stands against the piece at its clearance on that
 *    side, shares a line with it, and may run a row above a short one. A TV hard
 *    against one end of a layout area is this case.
 *
 * A wall with no piece is planned exactly as `basePlan` plans it.
 *
 * `makeEnv` also normalizes the caller's options once, so the rest of Salon can
 * assume a gap of zero or more and a quantum of one or more.
 */
import type { LayoutItem, LayoutOptions, Obstacle } from '../types';
import { clamp, clearRects, grow, overlapArea, right, top, type Box } from './box';
import { FURNITURE_SPAN, LARGE_OBSTACLE_AREA, REGION_OFF_ANCHOR, REGION_TOO_SMALL } from './tuning';

export interface Fixture {
  readonly id: string;
  readonly box: Box;
  readonly clearance: number;
  /** Large enough to shape the arrangement. */
  readonly large: boolean;
  /** An empty stretch to keep clear, not an object: never a centerpiece or the furniture, never filled. */
  readonly void: boolean;
  /** A gallery piece that stays where it is: the cluster is composed with it (`choosePlan`). Left out: not one. */
  readonly piece?: boolean;
}

/** The wall as Salon sees it: everything about a call except the frames. */
export interface Env {
  readonly zone: Box;
  readonly fixtures: readonly Fixture[];
  readonly gap: number;
  /** Quantum: every placement is a multiple of this. */
  readonly q: number;
  readonly anchorY: number;
}

export interface Plan {
  readonly mode: 'region' | 'centerpiece' | 'beside';
  /**
   * Clear rectangle the cluster should stay inside. The whole zone around a centerpiece. Beside a piece,
   * the clear stretch next to it: the cluster stands in it, and a row above the piece may leave it.
   */
  readonly region: Box;
  /** The vertical line the cluster is centered on and balanced about. Beside a piece, the piece's center line. */
  readonly axisX: number;
  /** Preferred height of the cluster's center: `anchorY` clamped into the region (around a piece, see `choosePlan`). */
  readonly anchorY: number;
  /** The obstacle the cluster is built around, in centerpiece mode; the piece it stands beside, in beside mode. */
  readonly center: Fixture | null;
  /** Beside mode only: the side of the piece the cluster is on, -1 left or 1 right. */
  readonly side?: -1 | 1;
}

const DEFAULT_QUANTUM = 2;

export function makeEnv(
  obstacles: readonly Obstacle[],
  zone: Box,
  opts: Pick<LayoutOptions, 'gap' | 'quantum' | 'anchorY'>,
): Env {
  return {
    zone,
    fixtures: obstacles.map((o) => ({
      id: o.id,
      box: o.rect,
      clearance: o.clearance,
      large: o.rect.w * o.rect.h >= LARGE_OBSTACLE_AREA,
      void: o.role === 'void',
      piece: o.role === 'piece',
    })),
    gap: Math.max(0, opts.gap),
    q: Math.max(1, opts.quantum ?? DEFAULT_QUANTUM),
    anchorY: clamp(opts.anchorY ?? zone.y + zone.h / 2, zone.y, top(zone)),
  };
}

/**
 * What a clear rectangle is worth as a home for the cluster: its area, halved when it does not
 * span `anchorY` and quartered when it cannot hold a `maxW` x `maxH` frame. Symmetric mode ranks
 * its axis candidates with the same rule.
 */
export function regionValue(r: Box, anchorY: number, maxW: number, maxH: number): number {
  const spansAnchor = anchorY >= r.y && anchorY <= top(r);
  const holdsLargest = r.w >= maxW && r.h >= maxH;
  return r.w * r.h * (spansAnchor ? 1 : REGION_OFF_ANCHOR) * (holdsLargest ? 1 : REGION_TOO_SMALL);
}

/**
 * Whether the centerpiece is short enough to hang frames above: under half the zone's height, with
 * room above its keep-out for the shortest frame. A TV is; a door is not. Decides both the side-column
 * widths to try and whether a band of frames is planned above it.
 */
export function isShortCenter(env: Env, center: Fixture, items: readonly { readonly h: number }[]): boolean {
  const roomAbove = env.zone.y + env.zone.h - (center.box.y + center.box.h + center.clearance);
  const shortest = items.reduce((m, it) => Math.min(m, it.h), Infinity);
  return center.box.h < env.zone.h / 2 && roomAbove >= shortest;
}

/**
 * Whether frames may go above the plan's piece: a short centerpiece (`isShortCenter`), or beside a
 * piece, a short one that hangs low, its middle under the anchor height (a TV over a console): there
 * a row above brings the group up toward eye level. Beside a piece at eye level the frames stand beside it.
 */
export function rowAbove(env: Env, plan: Plan, items: readonly LayoutItem[]): boolean {
  const c = plan.center;
  if (c === null || !isShortCenter(env, c, items)) return false;
  return plan.mode !== 'beside' || c.box.y + c.box.h / 2 < plan.anchorY;
}

/** Narrowest frame, widest frame, tallest frame. */
function extents(items: readonly LayoutItem[]): { minW: number; maxW: number; maxH: number } {
  let minW = Infinity;
  let maxW = 0;
  let maxH = 0;
  for (const it of items) {
    minW = Math.min(minW, it.w);
    maxW = Math.max(maxW, it.w);
    maxH = Math.max(maxH, it.h);
  }
  return { minW, maxW, maxH };
}

/** The large obstacles whose keep-out reaches into the zone, voids included. */
function largeInZone(env: Env): Fixture[] {
  return env.fixtures.filter((f) => f.large && overlapArea(grow(f.box, f.clearance), env.zone) > 0);
}

/** The plan without the rules for staying pieces: a centerpiece on the natural anchor, or a region. Symmetric uses this. */
export function basePlan(env: Env, items: readonly LayoutItem[]): Plan {
  const { zone, anchorY } = env;
  const naturalX = zone.x + zone.w / 2;
  const { minW, maxW, maxH } = extents(items);
  const large = largeInZone(env);
  const keepOuts = large.map((f) => grow(f.box, f.clearance));

  // A large obstacle on the natural anchor, with room for a frame on both sides of it.
  let center: Fixture | null = null;
  for (let i = 0; i < large.length; i++) {
    const f = large[i]!;
    const k = keepOuts[i]!;
    const covers = naturalX >= k.x && naturalX <= right(k) && anchorY >= k.y && anchorY <= top(k);
    const roomBeside = Math.min(k.x - zone.x, right(zone) - right(k));
    if (f.void || !covers || roomBeside < minW) continue;
    if (center === null || f.box.w * f.box.h > center.box.w * center.box.h) center = f;
  }
  if (center !== null) {
    return { mode: 'centerpiece', region: zone, axisX: center.box.x + center.box.w / 2, anchorY, center };
  }

  let region: Box = zone;
  let best = -1;
  for (const r of clearRects(zone, keepOuts)) {
    const value = regionValue(r, anchorY, maxW, maxH);
    if (value > best) {
      best = value;
      region = r;
    }
  }

  // Furniture rule: a wide obstacle directly beneath the region (a sofa) sets the axis.
  let axisX = region.x + region.w / 2;
  let widest = 0;
  for (let i = 0; i < large.length; i++) {
    const f = large[i]!;
    if (f.void || top(keepOuts[i]!) !== region.y) continue;
    const under = Math.min(right(f.box), right(region)) - Math.max(f.box.x, region.x);
    if (under >= FURNITURE_SPAN * region.w && under > widest) {
      widest = under;
      axisX = f.box.x + f.box.w / 2;
    }
  }
  return { mode: 'region', region, axisX, anchorY: clamp(anchorY, region.y, top(region)), center: null };
}

/** Of `candidates`, the one with the largest box; ties go to the first. Null for none. */
function largest(candidates: readonly Fixture[]): Fixture | null {
  let pick: Fixture | null = null;
  for (const f of candidates) if (pick === null || f.box.w * f.box.h > pick.box.w * pick.box.h) pick = f;
  return pick;
}

/** Salon's plan: `basePlan`, then composed with a large staying piece where there is one (see the header). */
export function choosePlan(env: Env, items: readonly LayoutItem[]): Plan {
  const plan = basePlan(env, items);
  if (plan.mode === 'centerpiece') return plan;
  const large = largeInZone(env);
  const pieces = large.filter((f) => f.piece === true && !f.void);
  if (pieces.length === 0) return plan;
  const { zone, anchorY } = env;
  const naturalX = zone.x + zone.w / 2;
  const { minW } = extents(items);

  // A piece on the center line, at any height, with room beside it, when nothing large holds the natural anchor.
  const anchorHeld = large.some((f) => {
    const k = grow(f.box, f.clearance);
    return naturalX >= k.x && naturalX <= right(k) && anchorY >= k.y && anchorY <= top(k);
  });
  const centered = largest(
    pieces.filter((f) => {
      const k = grow(f.box, f.clearance);
      return naturalX >= k.x && naturalX <= right(k) && Math.min(k.x - zone.x, right(zone) - right(k)) >= minW;
    }),
  );
  if (!anchorHeld && centered !== null) {
    const mid = clamp(centered.box.y + centered.box.h / 2, zone.y, top(zone));
    return { mode: 'centerpiece', region: zone, axisX: centered.box.x + centered.box.w / 2, anchorY: mid, center: centered };
  }

  // A piece at the anchor height whose keep-out is the left or right edge of the region: the cluster goes beside it.
  const r = plan.region;
  const beside = largest(
    pieces.filter((f) => {
      const k = grow(f.box, f.clearance);
      return plan.anchorY >= k.y && plan.anchorY <= top(k) && (right(k) === r.x || k.x === right(r));
    }),
  );
  if (beside === null) return plan;
  const side = right(grow(beside.box, beside.clearance)) === r.x ? 1 : -1;
  return { ...plan, mode: 'beside', axisX: beside.box.x + beside.box.w / 2, center: beside, side };
}
