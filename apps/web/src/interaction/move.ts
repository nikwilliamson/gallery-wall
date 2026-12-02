/**
 * The arithmetic of moving a set of pieces as one unit (SEL-4): how far the set may go and
 * where a drag puts it. Pure; the state machine, the nudge action and the canvas share it.
 */
import type { Box, Point } from '../canvas/viewport';
import type { ScenePiece } from './scene';

/** However far a selection is dragged, this much of its bounding box stays on the wall: 1". */
export const MIN_ON_WALL = 16;

/** The smallest box holding every one of `rects`. Null for none. */
export function boundsOf(rects: readonly Box[]): Box | null {
  const first = rects[0];
  if (first === undefined) return null;
  let x0 = first.x;
  let y0 = first.y;
  let x1 = first.x + first.w;
  let y1 = first.y + first.h;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** `rect` moved by `delta` the way that piece moves: a door ignores the vertical part. */
export function movedRect(piece: Pick<ScenePiece, 'rect' | 'axes'>, delta: Point): Box {
  return { ...piece.rect, x: piece.rect.x + delta.x, y: piece.rect.y + (piece.axes === 'x' ? 0 : delta.y) };
}

/** The offsets a set of pieces may be moved by: `min` to `max` on each axis, zero always included. */
export interface MoveLimits {
  readonly min: Point;
  readonly max: Point;
}

/**
 * How far `movers` may go together. Nothing on the wall blocks a move (A-7); the wall is
 * the only limit:
 * - at least `MIN_ON_WALL` of the set's bounding box stays on the wall, so it can be found again;
 * - every fixture in the set stays wholly on the wall, casing included (`outer`), as it does
 *   when dragged alone and as its typed position is held to; so does every area;
 * - a set made only of doors does not move up or down at all.
 * A set already past a limit (typed there) is never pushed further out, and can always stay put.
 */
export function moveLimits(movers: readonly ScenePiece[], wall: Box): MoveLimits {
  const bounds = boundsOf(movers.map((m) => m.rect));
  if (bounds === null) return { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
  const keepX = Math.min(MIN_ON_WALL, bounds.w);
  const keepY = Math.min(MIN_ON_WALL, bounds.h);
  let minX = wall.x - bounds.w + keepX - bounds.x;
  let maxX = wall.x + wall.w - keepX - bounds.x;
  let minY = wall.y - bounds.h + keepY - bounds.y;
  let maxY = wall.y + wall.h - keepY - bounds.y;
  for (const m of movers) {
    if (m.kind === 'item') continue;
    const whole = m.outer ?? m.rect;
    minX = Math.max(minX, wall.x - whole.x);
    maxX = Math.min(maxX, wall.x + wall.w - whole.w - whole.x);
    if (m.axes === 'x') continue;
    minY = Math.max(minY, wall.y - whole.y);
    maxY = Math.min(maxY, wall.y + wall.h - whole.h - whole.y);
  }
  if (movers.every((m) => m.axes === 'x')) {
    minY = 0;
    maxY = 0;
  }
  // `+ 0` turns a -0 into 0.
  return { min: { x: Math.min(minX, 0) + 0, y: Math.min(minY, 0) + 0 }, max: { x: Math.max(maxX, 0) + 0, y: Math.max(maxY, 0) + 0 } };
}

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/** `delta` held inside `limits`. */
export function limitDelta(limits: MoveLimits, delta: Point): Point {
  return { x: clamp(delta.x, limits.min.x, limits.max.x) + 0, y: clamp(delta.y, limits.min.y, limits.max.y) + 0 };
}

/**
 * The offset a drag gives the set when the pointer has travelled `travel` (wall units).
 * `anchor` is the corner of the piece under the pointer: the offset is the one that puts
 * that corner on the `quantum` grid, so a piece dragged alone lands on the grid and the
 * rest of a selection keeps its place relative to it. Then the limits apply.
 */
export function dragDelta(limits: MoveLimits, anchor: Point, travel: Point, quantum: number): Point {
  const along = (origin: number, by: number): number => Math.round((origin + by) / quantum) * quantum - origin;
  return limitDelta(limits, { x: along(anchor.x, travel.x), y: along(anchor.y, travel.y) });
}
