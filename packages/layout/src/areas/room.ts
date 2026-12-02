/**
 * How much room a layout area has: its clear rectangles and its capacity.
 *
 * A keep-out is an obstacle grown by its clearance (a frame may not reach into it: the engine's
 * separation is the larger of the two axis gaps, so the keep-out is a plain rectangle). The clear
 * rectangles are the maximal rectangles of the area with every keep-out cut out (`clearRects`); a
 * frame can go in the area at all only when it fits inside one of them.
 *
 * Capacity is the area's own area less the part that keep-outs cover (their union, clipped to the
 * area, so overlapping keep-outs are not taken away twice). It is an approximation of how much the
 * area can hold: slivers of clear wall too narrow for any frame still count, and the share of the
 * clear space that the engine actually packs (one cluster around the anchor) is not modelled. It
 * only has to rank areas against each other and size their shares, and both errors are small next
 * to the frames' own size on a real wall.
 */
import type { Rect } from '@salon/geometry';
import { clearRects, grow, right, top, type Box } from '../salon/box';
import type { Obstacle } from '../types';

export interface Room {
  /** The maximal clear rectangles of the area. Empty when keep-outs cover all of it. */
  readonly clear: readonly Box[];
  /** Area of the clear space, in square sixteenths. */
  readonly capacity: number;
}

/** Every obstacle's keep-out that has any size. A negative clearance shrinks it. */
export function keepOuts(obstacles: readonly Obstacle[]): Box[] {
  return obstacles.map((o) => grow(o.rect, o.clearance)).filter((b) => b.w > 0 && b.h > 0);
}

/** The part of `b` inside `zone`, or null when they do not overlap. */
function clip(b: Box, zone: Box): Box | null {
  const x0 = Math.max(b.x, zone.x);
  const y0 = Math.max(b.y, zone.y);
  const x1 = Math.min(right(b), right(zone));
  const y1 = Math.min(top(b), top(zone));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Area of the union of `boxes` inside `zone`, by cutting the zone on every box edge. */
export function coveredArea(zone: Box, boxes: readonly Box[]): number {
  const live = boxes.map((b) => clip(b, zone)).filter((b): b is Box => b !== null);
  if (live.length === 0) return 0;
  const xs = [...new Set(live.flatMap((b) => [b.x, right(b)]))].sort((a, b) => a - b);
  const ys = [...new Set(live.flatMap((b) => [b.y, top(b)]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const cx = (xs[i]! + xs[i + 1]!) / 2;
    for (let j = 0; j + 1 < ys.length; j++) {
      const cy = (ys[j]! + ys[j + 1]!) / 2;
      if (live.some((b) => cx > b.x && cx < right(b) && cy > b.y && cy < top(b))) {
        area += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
      }
    }
  }
  return area;
}

export function roomOf(rect: Rect, blocks: readonly Box[]): Room {
  return { clear: clearRects(rect, blocks), capacity: rect.w * rect.h - coveredArea(rect, blocks) };
}

/** Whether the frame fits inside one of the area's clear rectangles. */
export function holds(room: Room, it: { readonly w: number; readonly h: number }): boolean {
  return room.clear.some((r) => r.w >= it.w && r.h >= it.h);
}

/**
 * How much wider and taller the frame is than the clear rectangle it comes closest to fitting
 * (the least total excess), over every area. The frame's own size when no area has clear space.
 */
export function shortfall(rooms: readonly Room[], it: { readonly w: number; readonly h: number }): { w: number; h: number } {
  let best = { w: it.w, h: it.h };
  for (const room of rooms) {
    for (const r of room.clear) {
      const w = Math.max(0, it.w - r.w);
      const h = Math.max(0, it.h - r.h);
      if (w + h < best.w + best.h) best = { w, h };
    }
  }
  return best;
}
