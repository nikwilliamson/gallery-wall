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
 *    top of whatever it spans: its frames' bottoms on that line, or centred on
 *    one line with the tallest standing on it (`rowAlign`).
 *  - `seat` moves a finished cluster onto the plan's axis, its visual centre
 *    (centre.ts) at the anchor height, inside the region. If a small obstacle (a switch) is in the way it slides
 *    the whole cluster up or down, whichever is shorter, until it is clear. A
 *    keep-clear void blocks like any obstacle here (frames never go in it, and a
 *    cluster that lands on one slides off it the same way, or is dropped); a
 *    large void never reaches this point inside the region, since the plan keeps
 *    the region clear of large keep-outs, voids included.
 *  - `seatBeside` does the same beside a staying piece: the cluster stands
 *    against the piece's keep-out, its bottom, middle or top on the piece's, or
 *    its visual centre on the centerline (level 2).
 *
 * Positions are multiples of the quantum. Nothing here checks the result; the
 * caller runs `isValid` on it and drops the layout if it fails.
 */
import type { LayoutItem } from '../types';
import type { Band, Shelf, Size } from './bands';
import type { PlacedItem } from './blocks';
import { boundsOf, ceilQ, clamp, floorQ, grow, inside, right, roundQ, separation, top, type Box } from './box';
import { centreTarget, compositionCentreY, focalObject } from './centre';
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

/**
 * Bands either side of a centerpiece and a row above it, at wall coordinates. Beside a piece
 * (`side` -1 or 1, one of `parts.left` and `parts.right` empty) the columns stand on the piece's
 * bottom line, and the row above starts at the piece's far edge, so the piece and the row share
 * that line, and runs toward the columns; with `rowNear` it is set from the other end instead: on
 * the columns' outer edge when it runs over them, else a gap short of them. `rowAlign` -1 stands every frame
 * of the row on the line under it; 0 centres them on one line, the tallest standing on it.
 */
export function arrangeAround(
  env: Env,
  center: Fixture,
  midY: number,
  parts: Around,
  sizes: readonly Size[],
  flipped: readonly Size[],
  side: -1 | 0 | 1 = 0,
  rowNear = false,
  rowAlign: -1 | 0 = -1,
): Spot[] {
  const { gap, q, zone } = env;
  const keep = grow(center.box, center.clearance);
  const out: Spot[] = [];
  const byLength = (bands: readonly Band[]): Band[] => [...bands].sort((a, b) => b.h - a.h);
  const columns: Box[] = [];
  const stand = (band: Band, x: number, align: -1 | 1): void => {
    const want = side === 0 ? roundQ(midY - band.h / 2, q) : roundQ(center.box.y, q);
    const y = clamp(want, ceilQ(zone.y, q), floorQ(top(zone) - band.h, q));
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
    let from = side === 0 ? center.box.x + center.box.w / 2 - above.h / 2 : side > 0 ? center.box.x : right(center.box) - above.h;
    if (side !== 0 && rowNear) {
      // The row's near end on the columns' outer edge when it runs over them, else a gap short of them.
      const outer = columns.reduce((m, c) => (side > 0 ? Math.max(m, right(c)) : Math.min(m, c.x)), side > 0 ? right(keep) : keep.x);
      const short = side > 0 ? right(keep) - gap : keep.x + gap;
      const reaches = above.h > Math.abs(short - (side > 0 ? center.box.x : right(center.box)));
      const end = reaches ? outer : short;
      from = side > 0 ? end - above.h : end;
    }
    const x = clamp(roundQ(from, q), ceilQ(zone.x, q), floorQ(right(zone) - above.h, q));
    let y = top(keep);
    for (const c of columns) if (c.x < x + above.h + gap && right(c) > x - gap) y = Math.max(y, top(c) + gap);
    // Laid in flipped space at the origin: there x is up the wall and y along it, so a shelf is a frame (or a stack)
    // and aligning it across the band sets its height in the row.
    const row: Spot[] = [];
    layBand(above, flipped, gap, q, 0, 0, rowAlign, -1, row);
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
 * The shorter slide, up or down, that takes `home` clear of every obstacle it is on and keeps it
 * inside `within`, or null. Never sideways: that would take it off its axis, or away from its piece.
 */
function slideClear(home: readonly PlacedItem[], env: Env, within: Box): PlacedItem[] | null {
  const { q } = env;
  let best: PlacedItem[] | null = null;
  let least = Infinity;
  const tryMove = (dy: number): void => {
    const d = Math.abs(dy);
    if (d >= least) return;
    const next = home.map((f) => ({ ...f, y: f.y + dy }));
    if (!isValid(next, env) || !inside(boundsOf(next)!, within)) return;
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
  tryMove(ceilQ(up, q));
  tryMove(-ceilQ(down, q));
  return best;
}

/**
 * Moves a cluster (frames relative to their bounding box's low corner) onto the plan's axis, its
 * visual centre at the anchor height, inside the region, clear of every obstacle. Returns null when it cannot be done.
 */
export function seat(frames: readonly PlacedItem[], env: Env, plan: Plan): PlacedItem[] | null {
  const bb = boundsOf(frames);
  if (bb === null) return null;
  const { q } = env;
  const r = plan.region;
  if (bb.w > r.w || bb.h > r.h) return null;
  const x0 = clamp(roundQ(plan.axisX - bb.w / 2, q), ceilQ(r.x, q), floorQ(right(r) - bb.w, q)) - bb.x;
  // How far the visual centre sits above the bounding box's bottom: that height goes on the target.
  const rise = compositionCentreY(frames, focalObject(env, plan, frames)) - bb.y;
  const y0 = clamp(roundQ(centreTarget(env, plan) - rise, q), ceilQ(r.y, q), floorQ(top(r) - bb.h, q)) - bb.y;
  const home = frames.map((f) => ({ ...f, x: f.x + x0, y: f.y + y0 }));
  if (isValid(home, env)) return home;
  return slideClear(home, env, r);
}

/**
 * Beside a piece (plan mode 'beside'): moves a cluster against the piece's keep-out on the plan's
 * side, with its bottom on the piece's bottom line (`level` -1), its middle on the piece's middle
 * (0), its top on the piece's top line (1), or its visual centre (centre.ts, the piece counted as
 * `compositionCentreY` counts it) on the centerline (2), held inside the zone. Off a small obstacle it
 * slides up or down like `seat`. Returns null when it cannot be done, or the plan is not beside a piece.
 */
export function seatBeside(frames: readonly PlacedItem[], env: Env, plan: Plan, level: -1 | 0 | 1 | 2): PlacedItem[] | null {
  const bb = boundsOf(frames);
  const piece = plan.center;
  if (bb === null || piece === null || plan.side === undefined || bb.h > env.zone.h) return null;
  const { q, zone } = env;
  const p = piece.box;
  const k = grow(p, piece.clearance);
  const x = plan.side > 0 ? ceilQ(right(k), q) : floorQ(k.x - bb.w, q);
  // Level 2 measures the rise from the box's bottom to the visual centre as `seat` does. With the piece's weight 0
  // (centre.ts) that is the frames' own; a weighted piece would need the shift scaled, since the piece does not move.
  const want =
    level === 2
      ? centreTarget(env, plan) - (compositionCentreY(frames, focalObject(env, plan, frames)) - bb.y)
      : level < 0
        ? p.y
        : level > 0
          ? top(p) - bb.h
          : p.y + p.h / 2 - bb.h / 2;
  const y = clamp(roundQ(want, q), ceilQ(zone.y, q), floorQ(top(zone) - bb.h, q));
  const home = frames.map((f) => ({ ...f, x: f.x - bb.x + x, y: f.y - bb.y + y }));
  if (isValid(home, env)) return home;
  return slideClear(home, env, zone);
}
