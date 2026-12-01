/**
 * Align and distribute (SNAP-3, SNAP-4; docs/PLAN.md section 2.4): pure functions that
 * return how far each rect should move. Integer only. Centers are compared in DOUBLED
 * coordinates (`2·x + w`), so they stay integers for odd sizes (A-1).
 */
import type { Rect } from './rect';
import { sx, type Sx } from './units';

export type AlignEdge = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

export interface Delta {
  readonly dx: Sx;
  readonly dy: Sx;
}

const ZERO: Delta = { dx: sx(0), dy: sx(0) };

/** `n` modulo `m`, never negative. */
const mod = (n: number, m: number): number => ((n % m) + m) % m;

/**
 * How far each rect moves so that its `edge` (or center) meets the same edge (or center)
 * of `to`. One delta per rect, in the order given; only the axis being aligned is ever
 * non-zero.
 *
 * An edge is aligned exactly, wherever `to` puts it. A center cannot always be: a rect's
 * exact centered position is a half unit when its size and `to`'s differ in parity, and
 * need not be on the `quantum` grid even when it is whole. The rect then goes to the grid
 * position just to the LEFT of (or BELOW) the exact one, so its center sits less than one
 * `quantum` left of or below the target's, never right of or above it. With the default
 * `quantum` of 1 that is at most 1/32" off (A-1). The answer depends only on `to`, so
 * aligning twice to the same target moves nothing the second time.
 */
export function alignDeltas(rects: readonly Rect[], edge: AlignEdge, to: Rect, quantum: Sx = sx(1)): Delta[] {
  // The low grid position at or below half of `twice`.
  const centered = (twice: number): number => Math.floor(twice / (2 * quantum)) * quantum;
  return rects.map((r): Delta => {
    switch (edge) {
      case 'left':
        return { dx: sx(to.x - r.x), dy: sx(0) };
      case 'right':
        return { dx: sx(to.x + to.w - (r.x + r.w)), dy: sx(0) };
      case 'center-x':
        return { dx: sx(centered(2 * to.x + to.w - r.w) - r.x), dy: sx(0) };
      case 'bottom':
        return { dx: sx(0), dy: sx(to.y - r.y) };
      case 'top':
        return { dx: sx(0), dy: sx(to.y + to.h - (r.y + r.h)) };
      case 'center-y':
        return { dx: sx(0), dy: sx(centered(2 * to.y + to.h - r.h) - r.y) };
    }
  });
}

/**
 * Whole numbers that add up to `total`, one per residue, each congruent to its residue
 * modulo `modulus`, and all within one `modulus` of each other. Where the total does not
 * divide evenly, the extra goes one `modulus` at a time to the earliest entries that can
 * take it. `residues` must add up to `total` modulo `modulus` (the callers build the last
 * one so that they do).
 *
 * How: for any `base`, each residue class has exactly one member in `base .. base +
 * modulus - 1`. Their sum only grows with `base`, by one `modulus` for each entry that
 * sits exactly on `base` as it is passed. So take the highest `base` whose sum does not
 * exceed `total`; what is still missing is a whole number of moduli, fewer than there are
 * entries sitting exactly on `base`, and each of those may go up one `modulus` and still
 * be within one `modulus` of every other.
 */
function spread(total: number, residues: readonly number[], modulus: number): number[] {
  const at = (base: number): number[] => residues.map((r) => base + mod(r - base, modulus));
  const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
  // Every member is below `base + modulus`, so this start is never over the total.
  let base = Math.floor(total / residues.length) - modulus;
  let values = at(base);
  for (;;) {
    const next = at(base + 1);
    if (sum(next) > total) break;
    base += 1;
    values = next;
  }
  let extra = (total - sum(values)) / modulus;
  return values.map((v) => {
    if (extra > 0 && v === base) {
      extra -= 1;
      return v + modulus;
    }
    return v;
  });
}

/**
 * How far each rect moves to space the set evenly along `axis`. One delta per rect, in the
 * order given. Fewer than three rects: nothing moves.
 *
 * - `'gaps'`: the rects are taken in order of their leading (left or bottom) edge, ties in
 *   the order given. The first and the last stay where they are, and the rest are placed
 *   between them so that the edge-to-edge gaps between consecutive rects are equal. A set
 *   too big for the space between its outermost two gets equal NEGATIVE gaps: the rects
 *   overlap evenly, which is legal here and is the caller's to flag.
 * - `'centers'`: in order of their centers; the first and the last stay, and the centers of
 *   the rest are spaced equally between theirs.
 *
 * Every rect that moves lands on the first rect's `quantum` grid: its position differs
 * from the first rect's by a whole number of quanta, so a set that starts on the grid
 * stays on it. When the space does not divide evenly on that grid, the gaps (or the center
 * spacings) differ by at most one `quantum`, and the larger ones come first. Rects of
 * sizes that are not whole quanta, or a last rect that is off the first's grid, shift
 * individual gaps by less than a quantum; the at-most-one-quantum bound still holds.
 */
export function distributeDeltas(rects: readonly Rect[], axis: 'x' | 'y', by: 'gaps' | 'centers', quantum: Sx = sx(1)): Delta[] {
  const out: Delta[] = rects.map(() => ZERO);
  const n = rects.length;
  if (n < 3) return out;
  const pos = (r: Rect): number => (axis === 'x' ? r.x : r.y);
  const size = (r: Rect): number => (axis === 'x' ? r.w : r.h);
  const key = (r: Rect): number => (by === 'gaps' ? pos(r) : 2 * pos(r) + size(r));
  const order = rects.map((_, i) => i).sort((a, b) => key(rects[a] as Rect) - key(rects[b] as Rect) || a - b);
  const sorted = order.map((i) => rects[i] as Rect);
  const first = sorted[0] as Rect;
  const last = sorted[n - 1] as Rect;
  const inner = sorted.slice(1, -1);

  const place = (rank: number, to: number): void => {
    const r = sorted[rank] as Rect;
    const d = sx(to - pos(r));
    out[order[rank] as number] = axis === 'x' ? { dx: d, dy: sx(0) } : { dx: sx(0), dy: d };
  };

  if (by === 'gaps') {
    // The gap after a rect that is on the first one's grid must bring the next back onto it.
    const total = pos(last) - (pos(first) + size(first)) - inner.reduce((a, r) => a + size(r), 0);
    const residues = sorted.slice(0, -2).map((r) => mod(-size(r), quantum));
    residues.push(mod(total - residues.reduce((a, b) => a + b, 0), quantum));
    const gaps = spread(total, residues, quantum);
    let cursor = pos(first) + size(first);
    inner.forEach((r, i) => {
      const to = cursor + (gaps[i] as number);
      place(i + 1, to);
      cursor = to + size(r);
    });
    return out;
  }

  // Centers, doubled. A rect on the first one's grid has a doubled center congruent to its
  // size modulo two quanta, so each spacing's residue is the difference of two sizes.
  const modulus = 2 * quantum;
  const total = key(last) - key(first);
  const residues = sorted.slice(0, -2).map((r, i) => mod(size(sorted[i + 1] as Rect) - size(r), modulus));
  residues.push(mod(total - residues.reduce((a, b) => a + b, 0), modulus));
  const spacings = spread(total, residues, modulus);
  let center2 = key(first);
  inner.forEach((r, i) => {
    center2 += spacings[i] as number;
    place(i + 1, (center2 - size(r)) / 2);
  });
  return out;
}
