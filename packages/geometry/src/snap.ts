/**
 * Smart-guide snapping and gap readouts (SNAP-1, SNAP-2; docs/PLAN.md section 2.4).
 *
 * A drag builds a `SnapIndex` once from everything that is not moving, then calls `snapMove`
 * on every frame with the moving box where the pointer has it. Lines are compared in
 * DOUBLED coordinates (`2·x`, and `2·x + w` for a center), so a center is an integer even
 * for an odd size (A-1). Pure, integer, no DOM.
 *
 * The rules:
 * - Candidates are each neighbor's edges and center, each neighbor's edges pushed outward
 *   by `minGap` ('gap': the standard gap is sticky), fixture edges, the wall's vertical
 *   center line, the layout area's edges and centers, the edges and centers of any other
 *   areas given (`areas`, the same kinds), and `centerlineHeight`.
 * - The moving box offers its two edges and its center on each axis. Edges match edge
 *   candidates, the center matches center candidates, and a 'gap' candidate matches only
 *   the edge that faces the neighbor it came from.
 * - A 'gap' candidate counts only while the two boxes overlap on the other axis.
 * - A 'shelf-top' candidate is a shelf's top surface. It matches the moving box's bottom
 *   edge only, and only while the box is over the shelf (they overlap across the wall).
 *   At the same distance it wins over every other kind.
 * - Per axis the candidate with the smallest correction within `threshold` wins. Ties go
 *   to an exact alignment over a rounded one, then edge over gap over center, then the
 *   source nearer on the other axis, then the lower source id, then the lower line.
 * - The snapped box is on the `quantum` grid. A candidate whose exact alignment is off the
 *   grid is rounded to it and used only if that leaves it within one unit (1/16") of the
 *   line; otherwise it is skipped. A rounded gap is rounded away from the neighbor, so it
 *   is never under `minGap`. The one case that shows a guide without being exact is a
 *   center: an odd-sized box cannot be centered on a whole line, so its center may sit
 *   half a unit (1/32") off, which is below the 1/16" compute bar (A-1).
 * - An axis with no candidate in range is left where it is: the caller passes a box that
 *   is already on the grid.
 */
import type { Pt, Rect } from './rect';
import { sx, type Sx } from './units';

export interface SnapLine {
  readonly axis: 'x' | 'y';
  /** The line's coordinate, doubled, so centers stay integers. */
  readonly pos2: number;
  readonly kind: 'edge' | 'center' | 'gap' | 'wall-center' | 'area-edge' | 'area-center' | 'centerline' | 'fixture-edge' | 'shelf-top';
  readonly sourceId?: string;
}

export type SnapKind = SnapLine['kind'];

/** A line the snapped box sits on, with how much of it to draw. */
export interface SnapGuide {
  readonly axis: 'x' | 'y';
  readonly pos2: number;
  readonly kind: SnapKind;
  /**
   * Extent of the line along the other axis. It spans the moving box and every source the
   * line came from; for a 'gap' guide it is the span the two boxes share, which is where
   * the gap is measured.
   */
  readonly from: Sx;
  readonly to: Sx;
  /** 'gap' only: the neighbor the gap is to. */
  readonly sourceId?: string;
  /** 'gap' only: the neighbor's facing edge, so the gap runs from `edge` to `pos2 / 2`. */
  readonly edge?: Sx;
}

const KINDS: readonly SnapKind[] = ['edge', 'fixture-edge', 'area-edge', 'gap', 'center', 'wall-center', 'area-center', 'centerline', 'shelf-top'];
const GAP = KINDS.indexOf('gap');
const SHELF_TOP = KINDS.indexOf('shelf-top');
/** Tie-break rank by kind code: a shelf's top (-1), then edge alignment (0), then gap (1), then center (2). */
const RANK: readonly number[] = [0, 0, 0, 1, 2, 2, 2, 2, -1];

/** Which of the moving box's lines a candidate may match: its low edge, its center, its high edge. */
const LO = 1;
const MID = 2;
const HI = 4;
const LINE_BITS: readonly number[] = [LO, MID, HI];
const ALL_LINES = LO | MID | HI;

/** One edge of a box on an axis: its low side (left, bottom) or its high side (right, top). */
export type EdgeSide = 'lo' | 'hi';

/** The edges of a box that a resize is dragging: at most one per axis. */
export interface DraggedEdges {
  readonly x?: EdgeSide | null;
  readonly y?: EdgeSide | null;
}

const edgeBit = (side: EdgeSide | null | undefined): number => (side === 'lo' ? LO : side === 'hi' ? HI : 0);

/** One axis of the index: parallel arrays, sorted by `pos2`. */
interface AxisIndex {
  readonly n: number;
  readonly pos2: Int32Array;
  readonly mask: Uint8Array;
  readonly kind: Uint8Array;
  /** The source's extent on the other axis. */
  readonly lo: Int32Array;
  readonly hi: Int32Array;
  /** 'gap' only: the source edge the gap is measured from. */
  readonly edge: Int32Array;
  /** Index into `SnapIndex.ids`, or -1 for a line with no source object. */
  readonly src: Int32Array;
}

/** Built once per gesture by `buildSnapIndex`. Callers treat it as opaque. */
export interface SnapIndex {
  readonly x: AxisIndex;
  readonly y: AxisIndex;
  /** Source ids in code-unit order, so comparing indices compares ids. */
  readonly ids: readonly string[];
}

interface Entry {
  pos2: number;
  mask: number;
  kind: number;
  lo: number;
  hi: number;
  edge: number;
  src: number;
}

function axisIndex(entries: Entry[]): AxisIndex {
  entries.sort((a, b) => a.pos2 - b.pos2 || a.kind - b.kind || a.src - b.src || a.mask - b.mask || a.lo - b.lo || a.hi - b.hi);
  const n = entries.length;
  const out: AxisIndex = {
    n,
    pos2: new Int32Array(n),
    mask: new Uint8Array(n),
    kind: new Uint8Array(n),
    lo: new Int32Array(n),
    hi: new Int32Array(n),
    edge: new Int32Array(n),
    src: new Int32Array(n),
  };
  entries.forEach((e, i) => {
    out.pos2[i] = e.pos2;
    out.mask[i] = e.mask;
    out.kind[i] = e.kind;
    out.lo[i] = e.lo;
    out.hi[i] = e.hi;
    out.edge[i] = e.edge;
    out.src[i] = e.src;
  });
  return out;
}

export function buildSnapIndex(input: {
  /** Static gallery items: everything that is not moving. */
  neighbors: ReadonlyArray<{ id: string; rect: Rect }>;
  /** Doors, windows and small fixtures: edges only. */
  fixtures: ReadonlyArray<{ id: string; rect: Rect }>;
  /**
   * Shelves a moving piece may be set down on: each one's top surface is a line for the
   * moving box's bottom edge, while the box is over the shelf. Left out: none.
   */
  shelves?: ReadonlyArray<{ id: string; rect: Rect }>;
  /** Areas drawn on the wall: edges and centers, as the layout area's ('area-edge', 'area-center'). Left out: none. */
  areas?: ReadonlyArray<{ id: string; rect: Rect }>;
  wall: Rect;
  layoutArea: Rect | null;
  centerlineHeight: Sx;
  minGap: Sx;
}): SnapIndex {
  const { neighbors, fixtures, wall, layoutArea, centerlineHeight, minGap } = input;
  const shelves = input.shelves ?? [];
  const areas = input.areas ?? [];
  const ids = [...new Set([...neighbors, ...fixtures, ...shelves, ...areas].map((s) => s.id))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const idIndex = new Map(ids.map((id, i) => [id, i]));
  const xs: Entry[] = [];
  const ys: Entry[] = [];
  const code = (kind: SnapKind): number => KINDS.indexOf(kind);

  /** The two edge lines of `r` on both axes, and with `center` its two center lines. */
  const lines = (r: Rect, edgeKind: SnapKind, centerKind: SnapKind | null, src: number): void => {
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;
    const edge = code(edgeKind);
    xs.push({ pos2: 2 * r.x, mask: LO | HI, kind: edge, lo: r.y, hi: y1, edge: 0, src });
    xs.push({ pos2: 2 * x1, mask: LO | HI, kind: edge, lo: r.y, hi: y1, edge: 0, src });
    ys.push({ pos2: 2 * r.y, mask: LO | HI, kind: edge, lo: r.x, hi: x1, edge: 0, src });
    ys.push({ pos2: 2 * y1, mask: LO | HI, kind: edge, lo: r.x, hi: x1, edge: 0, src });
    if (centerKind === null) return;
    const center = code(centerKind);
    xs.push({ pos2: 2 * r.x + r.w, mask: MID, kind: center, lo: r.y, hi: y1, edge: 0, src });
    ys.push({ pos2: 2 * r.y + r.h, mask: MID, kind: center, lo: r.x, hi: x1, edge: 0, src });
  };

  for (const { id, rect: r } of neighbors) {
    const src = idIndex.get(id) ?? -1;
    lines(r, 'edge', 'center', src);
    if (minGap <= 0) continue;
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;
    // The moving box's low edge sits `minGap` past the neighbor's high edge, and the reverse.
    xs.push({ pos2: 2 * (x1 + minGap), mask: LO, kind: GAP, lo: r.y, hi: y1, edge: x1, src });
    xs.push({ pos2: 2 * (r.x - minGap), mask: HI, kind: GAP, lo: r.y, hi: y1, edge: r.x, src });
    ys.push({ pos2: 2 * (y1 + minGap), mask: LO, kind: GAP, lo: r.x, hi: x1, edge: y1, src });
    ys.push({ pos2: 2 * (r.y - minGap), mask: HI, kind: GAP, lo: r.x, hi: x1, edge: r.y, src });
  }
  for (const { id, rect: r } of fixtures) lines(r, 'fixture-edge', null, idIndex.get(id) ?? -1);
  // Only the moving box's bottom edge sits on a shelf.
  for (const { id, rect: r } of shelves) {
    ys.push({ pos2: 2 * (r.y + r.h), mask: LO, kind: SHELF_TOP, lo: r.x, hi: r.x + r.w, edge: 0, src: idIndex.get(id) ?? -1 });
  }
  if (layoutArea !== null) lines(layoutArea, 'area-edge', 'area-center', -1);
  for (const { id, rect: r } of areas) lines(r, 'area-edge', 'area-center', idIndex.get(id) ?? -1);

  xs.push({ pos2: 2 * wall.x + wall.w, mask: MID, kind: code('wall-center'), lo: wall.y, hi: wall.y + wall.h, edge: 0, src: -1 });
  ys.push({ pos2: 2 * centerlineHeight, mask: MID, kind: code('centerline'), lo: wall.x, hi: wall.x + wall.w, edge: 0, src: -1 });

  return { x: axisIndex(xs), y: axisIndex(ys), ids };
}

/** Every candidate line in the index, x axis first, each axis in ascending order. For tests and debugging. */
export function snapLines(index: SnapIndex): SnapLine[] {
  const out: SnapLine[] = [];
  for (const axis of ['x', 'y'] as const) {
    const ax = index[axis];
    for (let i = 0; i < ax.n; i++) {
      const id = index.ids[ax.src[i] as number];
      const kind = KINDS[ax.kind[i] as number] as SnapKind;
      out.push(id === undefined ? { axis, pos2: ax.pos2[i] as number, kind } : { axis, pos2: ax.pos2[i] as number, kind, sourceId: id });
    }
  }
  return out;
}

/** The first index whose `pos2` is at least `value`. */
function lowerBound(pos2: Int32Array, n: number, value: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((pos2[mid] as number) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The doubled coordinate of the box's low edge (0), center (1) or high edge (2). */
const line2 = (pos: number, size: number, line: number): number => 2 * pos + line * size;

/**
 * The grid position nearest to the exact target `target2 / 2`. When two are equally near,
 * `bias` picks the higher (+1) or lower (-1) one; with no bias it is the one nearer `pos`.
 */
function gridPosition(pos: number, target2: number, quantum: number, bias: number): number {
  // `+ 0` turns a -0 into 0.
  const lo = Math.floor(target2 / (2 * quantum)) * quantum + 0;
  const below = target2 - 2 * lo;
  if (below === 0) return lo;
  const hi = lo + quantum;
  const above = 2 * hi - target2;
  if (below !== above) return below < above ? lo : hi;
  if (bias !== 0) return bias > 0 ? hi : lo;
  return pos - lo <= hi - pos ? lo : hi;
}

/** Where candidate `i` puts a box at `pos` when matched to its line `line`, on the grid. */
function snappedPosition(ax: AxisIndex, i: number, line: number, pos: number, size: number, quantum: number): number {
  // A gap rounds away from its neighbor: up for the low edge, down for the high edge.
  const bias = ax.kind[i] !== GAP ? 0 : line === 0 ? 1 : -1;
  return gridPosition(pos, 2 * pos + (ax.pos2[i] as number) - line2(pos, size, line), quantum, bias);
}

/** True when candidate `i`'s source overlaps `otherLo..otherHi` on the other axis. */
const sharesSpan = (ax: AxisIndex, i: number, otherLo: number, otherHi: number): boolean =>
  (ax.lo[i] as number) < otherHi && otherLo < (ax.hi[i] as number);

/**
 * The best candidate for a box at `pos`, `size` long on this axis and spanning
 * `otherLo..otherHi` on the other, as `index * 3 + line`, or -1 for none. No allocation.
 */
function pick(
  ax: AxisIndex,
  pos: number,
  size: number,
  otherLo: number,
  otherHi: number,
  threshold: number,
  quantum: number,
  gaps: boolean,
  lines: number = ALL_LINES,
): number {
  let best = -1;
  let bestOff = 0;
  let bestErr = 0;
  let bestRank = 0;
  let bestDist = 0;
  let bestSrc = 0;
  for (let line = 0; line < 3; line++) {
    const bit = LINE_BITS[line] as number;
    if ((lines & bit) === 0) continue;
    const mine = line2(pos, size, line);
    const max = mine + 2 * threshold;
    for (let i = lowerBound(ax.pos2, ax.n, mine - 2 * threshold); i < ax.n && (ax.pos2[i] as number) <= max; i++) {
      if (((ax.mask[i] as number) & bit) === 0) continue;
      const kind = ax.kind[i] as number;
      if (kind === GAP && !(gaps && sharesSpan(ax, i, otherLo, otherHi))) continue;
      if (kind === SHELF_TOP && !sharesSpan(ax, i, otherLo, otherHi)) continue;
      const to = snappedPosition(ax, i, line, pos, size, quantum);
      // How far the rounded position leaves this line from the candidate, doubled.
      const err = Math.abs((ax.pos2[i] as number) - line2(to, size, line));
      if (err > 2) continue;
      const off = Math.abs((ax.pos2[i] as number) - mine);
      const rank = RANK[kind] as number;
      const dist = Math.max(0, (ax.lo[i] as number) - otherHi, otherLo - (ax.hi[i] as number));
      const src = ax.src[i] as number;
      // The scan is in ascending line order, so an equal candidate met later never replaces an earlier one.
      const better =
        best < 0 ||
        off < bestOff ||
        (off === bestOff &&
          (err < bestErr ||
            (err === bestErr &&
              (rank < bestRank || (rank === bestRank && (dist < bestDist || (dist === bestDist && src < bestSrc)))))));
      if (!better) continue;
      best = i * 3 + line;
      bestOff = off;
      bestErr = err;
      bestRank = rank;
      bestDist = dist;
      bestSrc = src;
    }
  }
  return best;
}

/** The correction a `pick` result stands for. */
const correction = (ax: AxisIndex, picked: number, pos: number, size: number, quantum: number): number =>
  picked < 0 ? 0 : snappedPosition(ax, Math.floor(picked / 3), picked % 3, pos, size, quantum) - pos;

/** True when a `pick` result is a gap whose source does not overlap `otherLo..otherHi`. */
const lostGap = (ax: AxisIndex, picked: number, otherLo: number, otherHi: number): boolean =>
  picked >= 0 && ax.kind[Math.floor(picked / 3)] === GAP && !sharesSpan(ax, Math.floor(picked / 3), otherLo, otherHi);

function collectGuides(
  out: SnapGuide[],
  index: SnapIndex,
  axis: 'x' | 'y',
  pos: number,
  size: number,
  otherLo: number,
  otherHi: number,
  lines: number = ALL_LINES,
): void {
  const ax = index[axis];
  const first = out.length;
  for (let line = 0; line < 3; line++) {
    const bit = LINE_BITS[line] as number;
    if ((lines & bit) === 0) continue;
    const mine = line2(pos, size, line);
    // An edge must be exact. A center may be half a unit off: an odd size on a whole line (A-1).
    const slack = line === 1 ? 1 : 0;
    for (let i = lowerBound(ax.pos2, ax.n, mine - slack); i < ax.n && (ax.pos2[i] as number) <= mine + slack; i++) {
      if (((ax.mask[i] as number) & bit) === 0) continue;
      const pos2 = ax.pos2[i] as number;
      const kind = KINDS[ax.kind[i] as number] as SnapKind;
      const lo = ax.lo[i] as number;
      const hi = ax.hi[i] as number;
      if (kind === 'gap') {
        if (!sharesSpan(ax, i, otherLo, otherHi)) continue;
        out.push({
          axis,
          pos2,
          kind,
          from: sx(Math.max(lo, otherLo)),
          to: sx(Math.min(hi, otherHi)),
          sourceId: index.ids[ax.src[i] as number] as string,
          edge: sx(ax.edge[i] as number),
        });
        continue;
      }
      if (kind === 'shelf-top' && !sharesSpan(ax, i, otherLo, otherHi)) continue;
      const from = Math.min(lo, otherLo);
      const to = Math.max(hi, otherHi);
      // Two sources on one line make one guide that reaches both.
      let merged = false;
      for (let g = first; g < out.length; g++) {
        const other = out[g] as SnapGuide;
        if (other.pos2 !== pos2 || other.kind !== kind) continue;
        out[g] = { axis, pos2, kind, from: sx(Math.min(other.from, from)), to: sx(Math.max(other.to, to)) };
        merged = true;
        break;
      }
      if (!merged) out.push({ axis, pos2, kind, from: sx(from), to: sx(to) });
    }
  }
}

/**
 * Every guide the box sits on where it is: x-axis lines (vertical on the wall) first.
 * `snapMove` reports these for the snapped position; they are also true of a box at rest.
 * With `edges` (a resize), only the guides those edges are on: the edges that are not
 * being dragged, and the centers, report nothing.
 */
export function guidesAt(box: Rect, index: SnapIndex, edges?: DraggedEdges): SnapGuide[] {
  const out: SnapGuide[] = [];
  const xLines = edges === undefined ? ALL_LINES : edgeBit(edges.x);
  const yLines = edges === undefined ? ALL_LINES : edgeBit(edges.y);
  if (xLines !== 0) collectGuides(out, index, 'x', box.x, box.w, box.y, box.y + box.h, xLines);
  if (yLines !== 0) collectGuides(out, index, 'y', box.y, box.h, box.x, box.x + box.w, yLines);
  return out;
}

/**
 * Snaps the edges a resize is dragging (SEL-5): returns how far each should move to sit on
 * the nearest candidate line within `threshold`, zero where nothing is in range or the
 * axis has no dragged edge. Only those edges offer lines: the rest of the box, and its
 * centers, do not snap. The rules are `snapMove`'s: a snapped edge is on the `quantum`
 * grid, within one unit of its line, and a 'gap' line counts only while the box overlaps
 * the neighbor on the other axis and only for the edge that faces it. The x edge is
 * snapped first, and the y edge against the box as that leaves it.
 */
export function snapEdges(box: Rect, edges: DraggedEdges, index: SnapIndex, threshold: Sx, quantum: Sx = sx(2)): { dx: Sx; dy: Sx } {
  const edgeAt = (pos: number, size: number, side: EdgeSide): number => (side === 'lo' ? pos : pos + size);
  const xDragged = edges.x === 'lo' || edges.x === 'hi';
  // The edge is a box of no size: its one line is the low or the high edge, as dragged.
  const atX = xDragged ? edgeAt(box.x, box.w, edges.x as EdgeSide) : 0;
  const pickX = (y0: number, y1: number, gaps: boolean) =>
    pick(index.x, atX, 0, y0, y1, threshold, quantum, gaps, edgeBit(edges.x as EdgeSide));
  let px = xDragged ? pickX(box.y, box.y + box.h, true) : undefined;
  let dx = px === undefined ? 0 : correction(index.x, px, atX, 0, quantum);
  let dy = 0;
  if (edges.y === 'lo' || edges.y === 'hi') {
    const x0 = box.x + (edges.x === 'lo' ? dx : 0);
    const x1 = box.x + box.w + (edges.x === 'hi' ? dx : 0);
    const at = edgeAt(box.y, box.h, edges.y);
    dy = correction(index.y, pick(index.y, at, 0, Math.min(x0, x1), Math.max(x0, x1), threshold, quantum, true, edgeBit(edges.y)), at, 0, quantum);
  }
  // As in `snapMove`: a gap the x edge snapped to counts only while the box still overlaps
  // that neighbor on y. If the y snap took it out of overlap, redo x without gaps.
  if (px !== undefined && dy !== 0) {
    const y0 = box.y + (edges.y === 'lo' ? dy : 0);
    const y1 = box.y + box.h + (edges.y === 'hi' ? dy : 0);
    if (lostGap(index.x, px, Math.min(y0, y1), Math.max(y0, y1))) {
      px = pickX(box.y, box.y + box.h, false);
      dx = correction(index.x, px, atX, 0, quantum);
    }
  }
  return { dx: sx(dx), dy: sx(dy) };
}

/**
 * Snaps a moving box: returns the correction to add to its position and every guide that
 * holds once it is applied. `threshold` is how far a line may pull, in wall units. The
 * rules are at the top of this file. Binary search over the index; allocates only the result.
 */
export function snapMove(moving: Rect, index: SnapIndex, threshold: Sx, quantum: Sx = sx(2)): { dx: Sx; dy: Sx; guides: SnapGuide[] } {
  const { x, y, w, h } = moving;
  // A gap needs the boxes to overlap on the other axis, which the other axis's own snap can
  // change. So: x against the box as given, y against the snapped x, then each gap is
  // checked against where the box ended up and, if it no longer holds, that axis is redone
  // without gaps (which depend on nothing).
  let px = pick(index.x, x, w, y, y + h, threshold, quantum, true);
  let dx = correction(index.x, px, x, w, quantum);
  let py = pick(index.y, y, h, x + dx, x + dx + w, threshold, quantum, true);
  let dy = correction(index.y, py, y, h, quantum);
  if (lostGap(index.x, px, y + dy, y + dy + h)) {
    px = pick(index.x, x, w, y, y + h, threshold, quantum, false);
    dx = correction(index.x, px, x, w, quantum);
    if (lostGap(index.y, py, x + dx, x + dx + w)) {
      py = pick(index.y, y, h, x, x + w, threshold, quantum, false);
      dy = correction(index.y, py, y, h, quantum);
    }
  }
  return { dx: sx(dx), dy: sx(dy), guides: guidesAt({ x: sx(x + dx), y: sx(y + dy), w, h }, index) };
}

/** The distance from the moving box to the nearest thing on one side. */
export interface Readout {
  /** Edge to edge, never negative. */
  readonly distance: Sx;
  readonly toId: string | 'wall';
  /** On the moving box's edge. */
  readonly from: Pt;
  /** On the other box's edge, or the wall's. Level with `from`. */
  readonly to: Pt;
}

export interface GapReadouts {
  readonly left?: Readout;
  readonly right?: Readout;
  readonly top?: Readout;
  readonly bottom?: Readout;
}

/**
 * The gap on each of the four sides of `moving` (SNAP-2): to the nearest box that lies
 * wholly on that side and overlaps `moving` on the other axis, or failing that to the wall
 * edge. Measured edge to edge, so for a box it equals `separation` (A-9). A box that
 * overlaps `moving` on the axis being measured is not on either side of it and is skipped.
 * Equally near boxes: the lower id. A side is left out when `moving` is past that wall edge.
 * `from` and `to` are the ends of the measurement, placed mid-way along the shared span.
 */
export function gapReadouts(moving: Rect, others: ReadonlyArray<{ id: string; rect: Rect }>, wall: Rect): GapReadouts {
  const x0 = moving.x;
  const x1 = moving.x + moving.w;
  const y0 = moving.y;
  const y1 = moving.y + moving.h;
  const mid = (lo: number, hi: number): number => Math.floor((lo + hi) / 2);

  // Per side: the distance to the wall edge, then anything nearer.
  const dist = [x0 - wall.x, wall.x + wall.w - x1, wall.y + wall.h - y1, y0 - wall.y];
  const ids: string[] = ['wall', 'wall', 'wall', 'wall'];
  const at = [mid(y0, y1), mid(y0, y1), mid(x0, x1), mid(x0, x1)];
  const offer = (side: number, d: number, id: string, where: number): void => {
    const current = dist[side] as number;
    const currentId = ids[side] as string;
    if (d > current || (d === current && currentId !== 'wall' && currentId <= id)) return;
    dist[side] = d;
    ids[side] = id;
    at[side] = where;
  };
  for (const { id, rect: r } of others) {
    const rx1 = r.x + r.w;
    const ry1 = r.y + r.h;
    if (r.y < y1 && y0 < ry1) {
      const where = mid(Math.max(r.y, y0), Math.min(ry1, y1));
      if (rx1 <= x0) offer(0, x0 - rx1, id, where);
      else if (r.x >= x1) offer(1, r.x - x1, id, where);
    }
    if (r.x < x1 && x0 < rx1) {
      const where = mid(Math.max(r.x, x0), Math.min(rx1, x1));
      if (r.y >= y1) offer(2, r.y - y1, id, where);
      else if (ry1 <= y0) offer(3, y0 - ry1, id, where);
    }
  }

  const readout = (side: number, horizontal: boolean, edge: number, sign: number): Readout | undefined => {
    const d = dist[side] as number;
    if (d < 0) return undefined;
    const where = at[side] as number;
    const from = horizontal ? { x: sx(edge), y: sx(where) } : { x: sx(where), y: sx(edge) };
    const to = horizontal ? { x: sx(edge + sign * d), y: sx(where) } : { x: sx(where), y: sx(edge + sign * d) };
    return { distance: sx(d), toId: ids[side] as string, from, to };
  };
  const left = readout(0, true, x0, -1);
  const right = readout(1, true, x1, 1);
  const top = readout(2, false, y1, 1);
  const bottom = readout(3, false, y0, -1);
  return {
    ...(left !== undefined && { left }),
    ...(right !== undefined && { right }),
    ...(top !== undefined && { top }),
    ...(bottom !== undefined && { bottom }),
  };
}
