import { sx, type Sx } from './units';

export interface Pt {
  readonly x: Sx;
  readonly y: Sx;
}

/**
 * Axis-aligned rectangle in wall coordinates.
 * `x`, `y` is the left/bottom corner. The origin is the wall's bottom-left
 * corner at floor level and +y points up.
 */
export interface Rect {
  readonly x: Sx;
  readonly y: Sx;
  readonly w: Sx;
  readonly h: Sx;
}

export function rect(x: number, y: number, w: number, h: number): Rect {
  if (w < 0 || h < 0) throw new RangeError(`Rect size must not be negative, got ${w}x${h}`);
  return { x: sx(x), y: sx(y), w: sx(w), h: sx(h) };
}

export const left = (r: Rect): Sx => r.x;
export const bottom = (r: Rect): Sx => r.y;
export const right = (r: Rect): Sx => sx(r.x + r.w);
export const top = (r: Rect): Sx => sx(r.y + r.h);

/** Twice the center coordinate, which stays an integer for odd sizes. */
export const centerX2 = (r: Rect): number => 2 * r.x + r.w;
export const centerY2 = (r: Rect): number => 2 * r.y + r.h;

export function translate(r: Rect, dx: number, dy: number): Rect {
  return { x: sx(r.x + dx), y: sx(r.y + dy), w: r.w, h: r.h };
}

/** Grows the rect by `d` on every side. A negative `d` shrinks it, clamped at zero size about its center. */
export function inflate(r: Rect, d: number): Rect {
  return inflateSides(r, d, d, d, d);
}

export function inflateSides(r: Rect, l: number, b: number, rt: number, t: number): Rect {
  const w = Math.max(0, r.w + l + rt);
  const h = Math.max(0, r.h + b + t);
  const x = w === 0 ? Math.floor((2 * r.x + r.w) / 2) : r.x - l;
  const y = h === 0 ? Math.floor((2 * r.y + r.h) / 2) : r.y - b;
  return { x: sx(x), y: sx(y), w: sx(w), h: sx(h) };
}

/** True when `inner` lies entirely inside `outer`; shared edges count as inside. */
export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

/** Smallest rect covering all inputs, or null for an empty list. */
export function union(rects: readonly Rect[]): Rect | null {
  const first = rects[0];
  if (first === undefined) return null;
  let x0: number = first.x;
  let y0: number = first.y;
  let x1: number = first.x + first.w;
  let y1: number = first.y + first.h;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: sx(x0), y: sx(y0), w: sx(x1 - x0), h: sx(y1 - y0) };
}
