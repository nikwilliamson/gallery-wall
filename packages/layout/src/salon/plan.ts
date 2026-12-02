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
  readonly mode: 'region' | 'centerpiece';
  /** Clear rectangle the cluster should stay inside. The whole zone around a centerpiece. */
  readonly region: Box;
  /** The vertical line the cluster is centered on and balanced about. */
  readonly axisX: number;
  /** Preferred height of the cluster's center: `anchorY` clamped into the region. */
  readonly anchorY: number;
  /** The obstacle the cluster is built around, in centerpiece mode. */
  readonly center: Fixture | null;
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
export function isShortCenter(env: Env, center: Fixture, items: readonly LayoutItem[]): boolean {
  const roomAbove = env.zone.y + env.zone.h - (center.box.y + center.box.h + center.clearance);
  const shortest = items.reduce((m, it) => Math.min(m, it.h), Infinity);
  return center.box.h < env.zone.h / 2 && roomAbove >= shortest;
}

export function choosePlan(env: Env, items: readonly LayoutItem[]): Plan {
  const { zone, anchorY } = env;
  const naturalX = zone.x + zone.w / 2;
  let minW = Infinity;
  let maxW = 0;
  let maxH = 0;
  for (const it of items) {
    minW = Math.min(minW, it.w);
    maxW = Math.max(maxW, it.w);
    maxH = Math.max(maxH, it.h);
  }
  const large = env.fixtures.filter((f) => f.large && overlapArea(grow(f.box, f.clearance), zone) > 0);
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
