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
 *    middle and the others split between its sides so the two are as near equal
 *    in width as they can be, longest nearest (`bandOrder`). The result is in
 *    band space with its bounding box at the origin.
 *  - `arrangeAround` (centerpiece) stands the left and right bands against the
 *    obstacle's keep-out, longest nearest, centered on the obstacle's height
 *    (a TV) or the anchor height (a door), and lays the row above along the
 *    top of whatever it spans: its frames' bottoms on that line, or centred on
 *    one line with the tallest standing on it (`rowAlign`).
 *  - `seat` moves a finished cluster onto the plan's axis, its visual centre
 *    (centre.ts) at the anchor height, inside the region (a cluster up to
 *    `BAND_OVERFLOW` too big may overflow it, inside the zone). If a small
 *    obstacle (a switch) is in the way it slides the whole cluster up or down,
 *    the cheaper way (a slide that hangs frames under the low line costs), and
 *    when neither is clear, sideways, until it is clear (`slideClear`). A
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
import { BAND_ORDER_SEARCH, BAND_OVERFLOW, BAND_SLIDE_LOW, LOW_REACH } from './tuning';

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

/** The smallest frame index in a band: the id tie-break between bands of one length. */
const firstId = (b: Band): number => {
  let id = Infinity;
  for (const s of b.shelves) for (const i of s.ids) id = Math.min(id, i);
  return id;
};

/**
 * The bands in the order `arrangeCluster` sets them side by side: the band holding frame `anchor` (or, without one, the
 * longest) in the middle, the others split between its two sides so the two sides are as near equal in width as they
 * can be, and on each side longest nearest. Two splits equally near: the one `middleOut` makes (longest after the
 * middle, then alternately), else the first in order of the others by length then smallest frame index. The longest
 * of the others goes on the right; `anchorRight` false mirrors the whole order.
 *
 * With an odd count of like bands this is `middleOut`'s order. With an even count no band is in the middle, and
 * `middleOut` set the anchor band second of four whatever the widths (on the clear wall a 16x20's band half a column
 * off, 0.35 of the half-width): the balanced split puts it as near the middle as the widths allow.
 */
export function bandOrder(bands: readonly Band[], gap: number, anchor: number, anchorRight: boolean): Band[] {
  const holdsAnchor = (b: Band): number => (b.shelves.some((s) => s.ids.includes(anchor)) ? 1 : 0);
  const sorted = [...bands].sort((a, b) => holdsAnchor(b) - holdsAnchor(a) || b.h - a.h || firstId(a) - firstId(b));
  const middle = sorted[0];
  if (middle === undefined) return [];
  const others = sorted.slice(1);
  const k = others.length;
  // Bit i set: others[i] goes left. middleOut's split: the longest right, then alternately left and right.
  let plain = 0;
  for (let i = 1; i < k; i += 2) plain |= 1 << i;
  const imbalance = (mask: number): number => {
    let d = 0;
    others.forEach((b, i) => (d += ((mask >> i) & 1 ? 1 : -1) * (b.w + gap)));
    return Math.abs(d);
  };
  let best = plain;
  let least = imbalance(plain);
  // Only splits with the longest of the others on the right: each other split is one of these mirrored. The search is
  // 2^(k-1) splits, so past BAND_ORDER_SEARCH bands (more than a cluster's square root plus BANDS_EXTRA ever asks for
  // up to about 80 frames) it is skipped and middleOut's split kept, bounding the cost on very wide clusters.
  for (let mask = 0; k + 1 <= BAND_ORDER_SEARCH && mask < 1 << k; mask += 2) {
    const d = imbalance(mask);
    if (d < least) {
      best = mask;
      least = d;
    }
  }
  const left = others.filter((_, i) => (best >> i) & 1);
  const rightSide = others.filter((_, i) => !((best >> i) & 1));
  const ordered = [...left.reverse(), middle, ...rightSide];
  return anchorRight ? ordered : ordered.reverse();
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
  const ordered = bandOrder(bands, gap, anchor, anchorRight);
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
  /** Beside a piece, a second row over the first (Task 8's capped shape), shelved on flipped sizes. */
  readonly above2?: Band | null;
}

/**
 * Bands either side of a centerpiece and a row above it, at wall coordinates. Beside a piece
 * (`side` -1 or 1, one of `parts.left` and `parts.right` empty) the columns stand on the piece's
 * bottom line, and the row above starts at the piece's far edge, so the piece and the row share
 * that line, and runs toward the columns; with `rowNear` it is set from the other end instead: on
 * the columns' outer edge when it runs over them, else a gap short of them. `rowAlign` -1 stands every frame
 * of the row on the line under it; 0 centres them on one line, the tallest standing on it. Beside a piece `columnLevel`
 * 0 ends each column level with the longest, which stands on the piece's bottom line, and 1 ends each a gap under the
 * keep-out's top (neither lower than the piece's bottom line), and
 * `parts.above2` is a second row a gap over the first, from the same end.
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
  columnLevel: -1 | 0 | 1 = -1,
): Spot[] {
  const { gap, q, zone } = env;
  const keep = grow(center.box, center.clearance);
  const out: Spot[] = [];
  const byLength = (bands: readonly Band[]): Band[] => [...bands].sort((a, b) => b.h - a.h);
  const columns: Box[] = [];
  let longest = 0;
  for (const b of [...parts.left, ...parts.right]) longest = Math.max(longest, b.h);
  // Beside a piece a column stands on the piece's bottom line (-1); ends level with the longest column, which stands
  // there (0); or ends a gap under the keep-out's top, where a row above starts (1). Never lower than the bottom line.
  const besideY = (h: number): number =>
    columnLevel < 0 ? center.box.y : Math.max(center.box.y, (columnLevel > 0 ? top(keep) - gap : center.box.y + longest) - h);
  const stand = (band: Band, x: number, align: -1 | 1): void => {
    const want = side === 0 ? roundQ(midY - band.h / 2, q) : roundQ(besideY(band.h), q);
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
  let rowBase = top(keep);
  for (const above of [parts.above, parts.above2 ?? null]) {
    if (above === null) continue;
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
    let y = rowBase;
    for (const c of columns) if (c.x < x + above.h + gap && right(c) > x - gap) y = Math.max(y, top(c) + gap);
    // Laid in flipped space at the origin: there x is up the wall and y along it, so a shelf is a frame (or a stack)
    // and aligning it across the band sets its height in the row.
    const row: Spot[] = [];
    layBand(above, flipped, gap, q, 0, 0, rowAlign, -1, row);
    const y0 = ceilQ(y, q);
    for (const s of row) out.push({ id: s.id, x: x + s.y, y: y0 + s.x });
    // A second row stands a gap over the first: its height is the band's width in flipped space.
    rowBase = ceilQ(y0 + above.w + gap, q);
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

/** The overlap of two boxes (empty boxes come out with a negative size). */
function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(right(a), right(b)) - x, h: Math.min(top(a), top(b)) - y };
}

/**
 * The slide that takes `home` clear of every obstacle it is on and keeps it inside `within`, or null. The moves are
 * up and down and, with `allowSideways`, left and right, each just far enough to clear every keep-out a frame is on;
 * each must pass `isValid`. Up or down, the cheaper wins: its length, plus `BAND_SLIDE_LOW` per sixteenth that each
 * frame's centre ends under the low line, so a short slide down that hangs frames at knee height loses to a longer one
 * up (up first on a tie). Only when neither is clear does the cluster slide sideways, the shorter way (left on a tie),
 * and never to hang a frame's centre under the low line: off the axis and at knee height would be two faults. (The
 * brief tries all four by length; up and down first keeps a cluster on its axis whenever it can be, as S1b-3 asks on
 * the door-at-left wall, where a cluster slid 7.75" sideways off the vent would otherwise rank third.) Beside a piece
 * the cluster never slides sideways: that would take it away from the piece.
 */
function slideClear(home: readonly PlacedItem[], env: Env, within: Box, allowSideways: boolean): PlacedItem[] | null {
  const { q } = env;
  const lowLine = env.anchorY - LOW_REACH;
  let best: PlacedItem[] | null = null;
  let least = Infinity;
  const tryMove = (dx: number, dy: number): void => {
    let cost = Math.abs(dx) + Math.abs(dy);
    let lowAny = false;
    for (const f of home) {
      const under = lowLine - (f.y + dy + f.h / 2);
      if (under > 0) lowAny = true;
      cost += BAND_SLIDE_LOW * Math.max(0, under);
    }
    if (cost >= least || (dx !== 0 && lowAny)) return;
    const next = home.map((f) => ({ ...f, x: f.x + dx, y: f.y + dy }));
    if (!inside(boundsOf(next)!, within) || !isValid(next, env)) return;
    best = next;
    least = cost;
  };
  let up = 0;
  let down = 0;
  let toRight = 0;
  let toLeft = 0;
  for (const o of env.fixtures) {
    const k = grow(o.box, o.clearance);
    for (const f of home) {
      if (separation(f, o.box) >= o.clearance) continue;
      up = Math.max(up, top(k) - f.y);
      down = Math.max(down, top(f) - k.y);
      toRight = Math.max(toRight, right(k) - f.x);
      toLeft = Math.max(toLeft, right(f) - k.x);
    }
  }
  tryMove(0, ceilQ(up, q));
  tryMove(0, -ceilQ(down, q));
  if (allowSideways && best === null) {
    tryMove(-ceilQ(toLeft, q), 0);
    tryMove(ceilQ(toRight, q), 0);
  }
  return best;
}

/**
 * Moves a cluster (frames relative to their bounding box's low corner) onto the plan's axis, its visual centre at the
 * anchor height, inside the region, clear of every obstacle. A cluster up to `BAND_OVERFLOW` wider or taller than the
 * region is still seated, inside the region grown by that much and the zone; one that fits stays inside the region
 * unless a slide off a small obstacle takes it out by up to as much. `lift` raises the target by that much (banded.ts
 * `bestSeat`). Returns null when it cannot be done.
 */
export function seat(frames: readonly PlacedItem[], env: Env, plan: Plan, lift = 0): PlacedItem[] | null {
  const bb = boundsOf(frames);
  if (bb === null) return null;
  const { q } = env;
  const r = plan.region;
  const room = intersect(grow(r, BAND_OVERFLOW), env.zone);
  if (bb.w > r.w + BAND_OVERFLOW || bb.h > r.h + BAND_OVERFLOW || bb.w > room.w || bb.h > room.h) return null;
  // Each way, the region when the cluster fits it, else the room round it.
  const xs = bb.w <= r.w ? r : room;
  const ys = bb.h <= r.h ? r : room;
  const x0 = clamp(roundQ(plan.axisX - bb.w / 2, q), ceilQ(xs.x, q), floorQ(right(xs) - bb.w, q)) - bb.x;
  // How far the visual centre sits above the bounding box's bottom: that height goes on the target.
  const rise = compositionCentreY(frames, focalObject(env, plan, frames)) - bb.y;
  const y0 = clamp(roundQ(centreTarget(env, plan) + lift - rise, q), ceilQ(ys.y, q), floorQ(top(ys) - bb.h, q)) - bb.y;
  const home = frames.map((f) => ({ ...f, x: f.x + x0, y: f.y + y0 }));
  if (isValid(home, env)) return home;
  return slideClear(home, env, room, true);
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
  return slideClear(home, env, zone, false);
}
