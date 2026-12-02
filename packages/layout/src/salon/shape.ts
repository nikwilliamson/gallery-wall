/**
 * Shape measures: the parts of the score that look at the cluster as a whole
 * instead of frame by frame. Each returns 0..1, higher better.
 *
 * `evenness` is the rim. Look at the cluster from one side of its bounding box
 * and note, along that side, how far in the first frame is. A straight rim is
 * zero everywhere; a frame standing alone on the rim (a chimney) leaves the
 * rest of that side deep. The depth is capped at a share of the box's size, so
 * one notch cannot count for more than a missing row, and averaged along the
 * side; stretches with no frame at all behind them (the gap between two
 * columns) are not counted. Keep-outs inside the box cover the rim like frames
 * do: a door or TV the cluster is built around is not a notch.
 *
 * `structure` is rows and columns. Cut the cluster along every straight line
 * that crosses it without touching a frame, then cut each part the other way,
 * and once more: the share of frame area that ends up alone in its part. A
 * cluster made of rows of frames, or columns, or rows whose cells are little
 * stacks, comes apart completely; a pinwheel does not come apart at all.
 *
 * `tidiness` is whether neighbours line up: along the columns, or along the rows.
 *
 * `mirror` is for a centerpiece: how alike the frames left and right of it are
 * as two blocks, in width, in height and in where they sit.
 */
import { boundsOf, right, top, type Box } from './box';
import { NEIGHBOUR_GAPS, OUTLINE_DEPTH, STRUCTURE_SHORT } from './tuning';

/** Something seen from one side: it spans lo..hi along the side and starts `depth` in from it. */
interface Seen {
  readonly lo: number;
  readonly hi: number;
  readonly depth: number;
}

/** Mean depth of the nearest thing along one side, capped at `cap`, as 1 (flush) to 0 (all at the cap). */
function sideEvenness(seen: readonly Seen[], cap: number): number {
  const cuts = [...new Set(seen.flatMap((s) => [s.lo, s.hi]))].sort((a, b) => a - b);
  let length = 0;
  let deep = 0;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const lo = cuts[i]!;
    const hi = cuts[i + 1]!;
    let depth = Infinity;
    for (const s of seen) if (s.lo <= lo && s.hi >= hi) depth = Math.min(depth, s.depth);
    if (depth === Infinity) continue;
    length += hi - lo;
    deep += Math.min(depth, cap) * (hi - lo);
  }
  return length === 0 || cap <= 0 ? 1 : 1 - deep / (cap * length);
}

/**
 * How even the outer edge is, averaged over the four sides of `bb`. `covers` are keep-outs clipped to `bb`.
 * `depth` is the share of the box's size past which a notch counts no deeper.
 */
export function evenness(frames: readonly Box[], covers: readonly Box[], bb: Box, depth: number = OUTLINE_DEPTH): number {
  const all = [...frames, ...covers];
  const along = (lo: (b: Box) => number, hi: (b: Box) => number, depthOf: (b: Box) => number): Seen[] =>
    all.map((b) => ({ lo: lo(b), hi: hi(b), depth: Math.max(0, depthOf(b)) }));
  const x = (b: Box): number => b.x;
  const y = (b: Box): number => b.y;
  const capX = depth * bb.w;
  const capY = depth * bb.h;
  return (
    (sideEvenness(along(y, top, (b) => b.x - bb.x), capX) +
      sideEvenness(along(y, top, (b) => right(bb) - right(b)), capX) +
      sideEvenness(along(x, right, (b) => b.y - bb.y), capY) +
      sideEvenness(along(x, right, (b) => top(bb) - top(b)), capY)) /
    4
  );
}

/** The boxes in groups that a straight cut separates: across x when `vertical`, else across y. */
export function cutApart(boxes: readonly Box[], vertical: boolean): Box[][] {
  const lo = (b: Box): number => (vertical ? b.x : b.y);
  const hi = (b: Box): number => (vertical ? right(b) : top(b));
  const sorted = [...boxes].sort((a, b) => lo(a) - lo(b));
  const groups: Box[][] = [];
  let reach = -Infinity;
  for (const b of sorted) {
    if (groups.length === 0 || lo(b) >= reach) groups.push([b]);
    else groups[groups.length - 1]!.push(b);
    reach = Math.max(reach, hi(b));
  }
  return groups;
}

/** Area of the boxes that end up alone after at most `cuts` rounds of cutting, alternating direction. */
function aloneArea(boxes: readonly Box[], vertical: boolean, cuts: number): number {
  if (boxes.length === 1) return boxes[0]!.w * boxes[0]!.h;
  if (cuts === 0) return 0;
  let area = 0;
  for (const g of cutApart(boxes, vertical)) area += aloneArea(g, !vertical, cuts - 1);
  return area;
}

/**
 * Rows or columns: the share of frame area that `cuts` rounds of straight cuts separate into
 * single frames, times how nearly the first round's strips all run the full length of `bb`.
 * 1 for rows of equal length, 0 for a pinwheel. The first round may go either way; after that
 * the cuts alternate.
 */
export function structure(frames: readonly Box[], bb: Box, cuts: number): number {
  let total = 0;
  for (const b of frames) total += b.w * b.h;
  if (total === 0 || frames.length < 2) return 1;
  let best = 0;
  for (const vertical of [true, false]) {
    const strips = cutApart(frames, vertical);
    // One strip is no cut at all: the cluster is rows (or columns) the other way, or neither.
    if (strips.length < 2) continue;
    const length = vertical ? bb.h : bb.w;
    let alone = 0;
    let short = 0;
    for (const strip of strips) {
      alone += aloneArea(strip, !vertical, cuts - 1);
      const sb = boundsOf(strip)!;
      short += length - (vertical ? sb.h : sb.w);
    }
    const flush = 1 - Math.min(1, short / strips.length / Math.max(1, STRUCTURE_SHORT * length));
    best = Math.max(best, (alone / total) * flush);
  }
  return best;
}

/**
 * Lined up one way. Stacked neighbours line up when their lefts, their rights or their middles
 * are on one line; neighbours side by side when their bottoms, tops or middles are. In a cluster
 * of columns every stacked pair lines up, in a cluster of rows every side-by-side pair does, and
 * in a cluster grown frame by frame neither kind does reliably. Returns the larger of the two
 * shares. Two frames are neighbours when they are within `NEIGHBOUR_GAPS` gaps and overlap by at
 * least half the smaller one's extent.
 */
export function tidiness(frames: readonly Box[], gap: number, q: number): number {
  // [pairs, lined up] for stacked and for side-by-side neighbours.
  const stacked = [0, 0];
  const beside = [0, 0];
  const near = NEIGHBOUR_GAPS * gap + q;
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i]!;
    for (let j = i + 1; j < frames.length; j++) {
      const b = frames[j]!;
      const gx = Math.max(a.x - right(b), b.x - right(a));
      const gy = Math.max(a.y - top(b), b.y - top(a));
      if (Math.max(gx, gy) > near) continue;
      if (gy >= 0 && -gx >= Math.min(a.w, b.w) / 2) {
        stacked[0]!++;
        if (Math.min(Math.abs(a.x - b.x), Math.abs(right(a) - right(b)), Math.abs(2 * a.x + a.w - 2 * b.x - b.w) / 2) <= q) stacked[1]!++;
      } else if (gx >= 0 && -gy >= Math.min(a.h, b.h) / 2) {
        beside[0]!++;
        if (Math.min(Math.abs(a.y - b.y), Math.abs(top(a) - top(b)), Math.abs(2 * a.y + a.h - 2 * b.y - b.h) / 2) <= q) beside[1]!++;
      }
    }
  }
  const share = (c: number[]): number => (c[0] === 0 ? -1 : c[1]! / c[0]!);
  const best = Math.max(share(stacked), share(beside));
  return best < 0 ? 1 : best;
}

/** How alike the frames left and right of `center` are as two blocks. Frames above or below it are ignored. */
export function mirror(frames: readonly Box[], center: Box): number {
  const l = boundsOf(frames.filter((b) => right(b) <= center.x));
  const r = boundsOf(frames.filter((b) => b.x >= right(center)));
  if (l === null || r === null) return 0;
  const off = (a: number, b: number): number => Math.abs(a - b) / Math.max(1, a, b);
  const sit = Math.abs(l.y + l.h / 2 - (r.y + r.h / 2)) / Math.max(1, l.h, r.h);
  return 1 - Math.min(1, (off(l.w, r.w) + off(l.h, r.h) + Math.min(1, sit)) / 3 * 2);
}
