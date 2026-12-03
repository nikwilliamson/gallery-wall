/**
 * Plain-number rectangles and the few helpers Salon needs on top of
 * `@salon/geometry`.
 *
 * Salon works on unbranded numbers internally (it does a lot of arithmetic in
 * hot loops) and brands the final positions with `sx` on the way out. A `Box`
 * has the same shape as a geometry `Rect`, so a `Rect` can be passed wherever a
 * `Box` is wanted.
 */

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

// `+ 0` turns a -0 from Math.floor/ceil/round into 0 so results compare equal.
export const floorQ = (v: number, q: number): number => Math.floor(v / q) * q + 0;
export const ceilQ = (v: number, q: number): number => Math.ceil(v / q) * q + 0;
export const roundQ = (v: number, q: number): number => Math.round(v / q) * q + 0;
/** Rounds toward zero to a multiple of `q`: a move that never overshoots. */
export const truncQ = (v: number, q: number): number => Math.trunc(v / q) * q + 0;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

export const right = (b: Box): number => b.x + b.w;
export const top = (b: Box): number => b.y + b.h;

/**
 * True when `f` lies under the piece `p`: within its width and below its top. Beside or around a staying piece a frame
 * hung there is "under the piece" (the score's `besideHeight` and the pool's `clearOfPiece` both ask this).
 */
export function underPiece(f: Box, p: Box): boolean {
  return f.x < right(p) && right(f) > p.x && f.y < top(p);
}

/** The box grown by `d` on every side. */
export function grow(b: Box, d: number): Box {
  return { x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d };
}

/** True when `inner` lies entirely inside `outer`; shared edges count as inside. */
export function inside(inner: Box, outer: Box): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && right(inner) <= right(outer) && top(inner) <= top(outer);
}

export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(top(a), top(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The engine's "how far apart": the larger of the two axis gaps (see geometry's `separation`). */
export function separation(a: Box, b: Box): number {
  return Math.max(Math.max(a.x - right(b), b.x - right(a)), Math.max(a.y - top(b), b.y - top(a)));
}

/** Smallest box covering all inputs, or null for an empty list. */
export function boundsOf(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, right(b));
    y1 = Math.max(y1, top(b));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Every maximal empty rectangle of `zone` once the `blocks` are cut out.
 *
 * For each pair of candidate x edges (the zone's sides and each block's sides),
 * the free y intervals of that vertical strip are rectangles; any that lies
 * inside another is dropped. The cost grows with the cube of the block count,
 * which is fine for the handful of large obstacles a wall has.
 */
export function clearRects(zone: Box, blocks: readonly Box[]): Box[] {
  const zx1 = right(zone);
  const zy1 = top(zone);
  const live = blocks.filter((b) => b.x < zx1 && right(b) > zone.x && b.y < zy1 && top(b) > zone.y);
  const xs = new Set<number>([zone.x, zx1]);
  for (const b of live) {
    xs.add(clamp(b.x, zone.x, zx1));
    xs.add(clamp(right(b), zone.x, zx1));
  }
  const edges = [...xs].sort((a, b) => a - b);
  const found: Box[] = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const xa = edges[i]!;
      const xb = edges[j]!;
      const spans = live
        .filter((b) => b.x < xb && right(b) > xa)
        .map((b) => [Math.max(b.y, zone.y), Math.min(top(b), zy1)] as const)
        .sort((p, r) => p[0] - r[0]);
      let y = zone.y;
      for (const [lo, hi] of spans) {
        if (lo > y) found.push({ x: xa, y, w: xb - xa, h: lo - y });
        y = Math.max(y, hi);
      }
      if (y < zy1) found.push({ x: xa, y, w: xb - xa, h: zy1 - y });
    }
  }
  // Keep the maximal ones. No two are identical: each has its own strip or its own y interval.
  return found.filter((a, i) => !found.some((b, j) => j !== i && inside(a, b)));
}
