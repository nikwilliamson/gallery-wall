/**
 * From bands to positions on the wall.
 *
 * bands.ts says which frames share a band and how each band is shelved. This
 * module puts the bands next to each other and turns the result into frames
 * at wall coordinates.
 *
 *  - `layBand` writes one band's frames: shelves along the band at exactly the
 *    gap, the largest shelf in the middle and the rest alternately either side
 *    of it; frames on a shelf side by side at exactly the gap. A shelf narrower
 *    than its band is centered, or pushed to one edge when the band stands
 *    against a centerpiece.
 *  - `arrangeCluster` (no centerpiece) sets the bands side by side at exactly
 *    the gap, centered on one line, the band with the largest frame in the
 *    middle and the others alternately either side, longest nearest. The result
 *    is in band space with its bounding box at the origin.
 *  - `arrangeAround` (centerpiece) stands the left and right bands against the
 *    obstacle's keep-out, longest nearest, centered on the obstacle's height
 *    (a TV) or the anchor height (a door), and lays the row above along the
 *    top of whatever it spans.
 *  - `seat` moves a finished cluster onto the plan's axis and anchor height,
 *    inside the region. If a small obstacle (a switch) is in the way it slides
 *    the whole cluster up or down, whichever is shorter, until it is clear. A
 *    keep-clear void blocks like any obstacle here (frames never go in it, and a
 *    cluster that lands on one slides off it the same way, or is dropped); a
 *    large void never reaches this point inside the region, since the plan keeps
 *    the region clear of large keep-outs, voids included.
 *
 * Positions are multiples of the quantum. Nothing here checks the result; the
 * caller runs `isValid` on it and drops the layout if it fails.
 */
import type { LayoutItem } from '../types';
import type { Band, Shelf, Size } from './bands';
import type { PlacedItem } from './blocks';
import { boundsOf, ceilQ, clamp, floorQ, grow, inside, right, roundQ, separation, top, type Box } from './box';
import type { Env, Fixture, Plan } from './plan';

/** A frame, by index, at a position. */
export interface Spot {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** `sorted[0]` in the middle, the rest alternately after and before it (after first when `after`). */
export function middleOut<T>(sorted: readonly T[], after: boolean): T[] {
  const out: T[] = [];
  sorted.forEach((v, i) => {
    if (i === 0 || (i % 2 === 1) === after) out.push(v);
    else out.unshift(v);
  });
  return out;
}

const areaOf = (s: Size): number => s.w * s.h;

/**
 * Writes the band's frames to `out`, the band's low corner at (x, y). `align` places a shelf
 * narrower than the band: -1 at the low edge, 0 centered, 1 at the high edge. The shelf holding
 * frame `anchor` goes in the middle; without one the largest shelf does.
 */
export function layBand(
  band: Band,
  sizes: readonly Size[],
  gap: number,
  q: number,
  x: number,
  y: number,
  align: -1 | 0 | 1,
  anchor: number,
  out: Spot[],
): void {
  const first = (s: Shelf): number => (s.ids.includes(anchor) ? 1 : 0);
  const shelves = middleOut(
    [...band.shelves].sort((a, b) => first(b) - first(a) || areaOf(b) - areaOf(a)),
    true,
  );
  let along = y;
  for (const shelf of shelves) {
    const slack = band.w - shelf.w;
    let across = x + (align < 0 ? 0 : align > 0 ? floorQ(slack, q) : floorQ(slack / 2, q));
    for (const id of shelf.ids) {
      const s = sizes[id]!;
      out.push({ id, x: across, y: along + floorQ((shelf.h - s.h) / 2, q) });
      across = ceilQ(across + s.w + gap, q);
    }
    along = ceilQ(along + shelf.h + gap, q);
  }
}

/** Bands side by side with no centerpiece, in band space, bounding box at the origin. */
export function arrangeCluster(
  bands: readonly Band[],
  sizes: readonly Size[],
  gap: number,
  q: number,
  anchor: number,
  anchorRight: boolean,
  inward: boolean,
): Spot[] {
  const holdsAnchor = (b: Band): number => (b.shelves.some((s) => s.ids.includes(anchor)) ? 1 : 0);
  const ordered = middleOut(
    [...bands].sort((a, b) => holdsAnchor(b) - holdsAnchor(a) || b.h - a.h),
    anchorRight,
  );
  let long = 0;
  for (const b of ordered) long = Math.max(long, b.h);
  const out: Spot[] = [];
  const middle = ordered.findIndex((b) => holdsAnchor(b) === 1);
  let x = 0;
  ordered.forEach((band, i) => {
    // A band is flat on the side that faces the anchor's band, so the gap between them is exact.
    const align = !inward || i === middle ? 0 : i < middle ? 1 : -1;
    layBand(band, sizes, gap, q, x, floorQ((long - band.h) / 2, q), align, anchor, out);
    x = ceilQ(x + band.w + gap, q);
  });
  return out;
}

export interface Around {
  readonly left: readonly Band[];
  readonly right: readonly Band[];
  /** The row above, shelved on flipped sizes, or null. */
  readonly above: Band | null;
}

/** Bands either side of a centerpiece and a row above it, at wall coordinates. */
export function arrangeAround(
  env: Env,
  center: Fixture,
  midY: number,
  parts: Around,
  sizes: readonly Size[],
  flipped: readonly Size[],
): Spot[] {
  const { gap, q, zone } = env;
  const keep = grow(center.box, center.clearance);
  const out: Spot[] = [];
  const byLength = (bands: readonly Band[]): Band[] => [...bands].sort((a, b) => b.h - a.h);
  const columns: Box[] = [];
  const stand = (band: Band, x: number, align: -1 | 1): void => {
    const y = clamp(roundQ(midY - band.h / 2, q), ceilQ(zone.y, q), floorQ(top(zone) - band.h, q));
    layBand(band, sizes, gap, q, x, y, align, -1, out);
    columns.push({ x, y, w: band.w, h: band.h });
  };
  let edge = keep.x;
  for (const band of byLength(parts.left)) {
    const x = floorQ(edge - band.w, q);
    stand(band, x, 1);
    edge = x - gap;
  }
  edge = right(keep);
  for (const band of byLength(parts.right)) {
    const x = ceilQ(edge, q);
    stand(band, x, -1);
    edge = x + band.w + gap;
  }
  const above = parts.above;
  if (above !== null) {
    // In flipped space the band runs along the wall's x and its width is the row's height.
    const x = clamp(
      roundQ(center.box.x + center.box.w / 2 - above.h / 2, q),
      ceilQ(zone.x, q),
      floorQ(right(zone) - above.h, q),
    );
    let y = top(keep);
    for (const c of columns) if (c.x < x + above.h + gap && right(c) > x - gap) y = Math.max(y, top(c) + gap);
    // Laid in flipped space at the origin: there x is up the wall and y along it.
    const row: Spot[] = [];
    layBand(above, flipped, gap, q, 0, 0, -1, -1, row);
    const y0 = ceilQ(y, q);
    for (const s of row) out.push({ id: s.id, x: x + s.y, y: y0 + s.x });
  }
  return out;
}

/** Spots as frames. `flip` swaps x and y: the spots were laid out in flipped space. */
export function toFrames(spots: readonly Spot[], items: readonly LayoutItem[], flip: boolean): PlacedItem[] {
  return spots.map((s) => {
    const item = items[s.id]!;
    return { item, x: flip ? s.y : s.x, y: flip ? s.x : s.y, w: item.w, h: item.h };
  });
}

/** The engine contract on finished frames: inside the zone, clear of every obstacle, at least the gap apart. */
export function isValid(frames: readonly Box[], env: Env): boolean {
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    if (!inside(f, env.zone)) return false;
    for (const o of env.fixtures) if (separation(f, o.box) < o.clearance) return false;
    for (let j = i + 1; j < frames.length; j++) if (separation(f, frames[j]!) < env.gap) return false;
  }
  return true;
}

/**
 * Moves a cluster (frames relative to their bounding box's low corner) onto the plan's axis at
 * the anchor height, inside the region, clear of every obstacle. Returns null when it cannot be done.
 */
export function seat(frames: readonly PlacedItem[], env: Env, plan: Plan): PlacedItem[] | null {
  const bb = boundsOf(frames);
  if (bb === null) return null;
  const { q } = env;
  const r = plan.region;
  if (bb.w > r.w || bb.h > r.h) return null;
  const x0 = clamp(roundQ(plan.axisX - bb.w / 2, q), ceilQ(r.x, q), floorQ(right(r) - bb.w, q)) - bb.x;
  const y0 = clamp(roundQ(plan.anchorY - bb.h / 2, q), ceilQ(r.y, q), floorQ(top(r) - bb.h, q)) - bb.y;
  const moved = (dx: number, dy: number): PlacedItem[] => frames.map((f) => ({ ...f, x: f.x + x0 + dx, y: f.y + y0 + dy }));
  const home = moved(0, 0);
  if (isValid(home, env)) return home;

  // The shorter slide, up or down, that clears every obstacle the cluster is on. Never sideways: that would take it off its axis.
  let best: PlacedItem[] | null = null;
  let least = Infinity;
  const tryMove = (dx: number, dy: number): void => {
    const d = Math.abs(dx) + Math.abs(dy);
    if (d >= least) return;
    const next = moved(dx, dy);
    if (!isValid(next, env) || !inside(boundsOf(next)!, r)) return;
    best = next;
    least = d;
  };
  let up = 0;
  let down = 0;
  for (const o of env.fixtures) {
    const k = grow(o.box, o.clearance);
    for (const f of home) {
      if (separation(f, o.box) >= o.clearance) continue;
      up = Math.max(up, top(k) - f.y);
      down = Math.max(down, top(f) - k.y);
    }
  }
  tryMove(0, ceilQ(up, q));
  tryMove(0, -ceilQ(down, q));
  return best;
}
