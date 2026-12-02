/**
 * From a recipe to positions: the center column on the axis, the side columns
 * outward from it on the right, and every side piece mirrored to the left.
 *
 * Without a centerpiece everything is centered on one height: the anchor
 * height, moved just far enough that the tallest column is inside the
 * candidate's clear rectangle (or inside the zone, when it is taller than the
 * rectangle).
 *
 *  - Center column: the singles, each centered on the axis, stacked at the gap.
 *  - First side column: its left edge is the gap from the widest single, or
 *    half a gap from the axis when there are no singles, so the two innermost
 *    columns end up exactly the gap apart.
 *  - Each next column starts the gap past the widest piece of the one before.
 *  - Within a column the pieces are centered on the column and stacked at the
 *    gap, the stack centered on the common height.
 *
 * With a centerpiece (a TV) the side columns start at its clearance from its
 * sides and are centered on its middle (or on the anchor height when it is far
 * from that, as a door is), and the singles are stacked above it at its
 * clearance, or below it when there is no room above.
 *
 * Every coordinate is rounded to the quantum in the direction that keeps the
 * gap (up and outward), so a gap that is off the grid comes out a little
 * larger, never smaller. Nothing here checks obstacles or the zone's sides:
 * the caller validates the result. Null means the arrangement is taller than
 * the zone, or the singles have no room above or below the centerpiece.
 */
import type { LayoutItem } from '../types';
import { ceilQ, clamp, floorQ, right, roundQ, top } from '../salon/box';
import type { Env } from '../salon/plan';
import { mirrorX, type AxisCandidate } from './axis';
import type { Column } from './columns';
import { stackHeight } from './pairing';
import { CENTERPIECE_ALIGN } from './tuning';

export interface Frame {
  readonly item: LayoutItem;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The grid position that centers `size` on `center`, moved inside lo..hi when it would stick out. */
function seat(center: number, size: number, lo: number, hi: number, q: number): number {
  return Math.max(ceilQ(lo, q), Math.min(roundQ(center - size / 2, q), floorQ(hi - size, q)));
}

/** Calls `put` with the y of each piece of a stack whose lowest piece sits at `y0`. `pieces` is top to bottom. */
function stack<T extends { readonly h: number }>(pieces: readonly T[], y0: number, gap: number, q: number, put: (piece: T, y: number) => void): void {
  let y = y0;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i]!;
    put(piece, y);
    y = ceilQ(y + piece.h + gap, q);
  }
}

/** `center` is the center column, top to bottom; `columns` the side columns, innermost first. */
export function arrange(env: Env, axis: AxisCandidate, center: readonly LayoutItem[], columns: readonly Column[]): Frame[] | null {
  const { zone, gap, q } = env;
  const { a2 } = axis;
  const centerH = stackHeight(center, gap);
  const tallest = columns.reduce((m, c) => Math.max(m, c.h), 0);
  const widestSingle = center.reduce((m, it) => Math.max(m, it.w), 0);

  let centerY0: number;
  let columnsY: number;
  let innerX: number;
  if (axis.center !== null) {
    const { box, clearance } = axis.center;
    const middle = box.y + box.h / 2;
    columnsY = Math.abs(middle - env.anchorY) <= CENTERPIECE_ALIGN ? middle : env.anchorY;
    // Clear of the centerpiece on both sides, which differ by less than a quantum when it is not exactly on the axis.
    innerX = ceilQ(Math.max(right(box), a2 - box.x) + clearance, q);
    centerY0 = ceilQ(top(box) + clearance, q);
    if (centerY0 + centerH > top(zone)) centerY0 = floorQ(box.y - clearance - centerH, q);
    if (center.length > 0 && centerY0 < zone.y) return null;
  } else {
    const height = Math.max(centerH, tallest);
    if (height > zone.h) return null;
    const within = height <= axis.region.h ? axis.region : zone;
    columnsY = clamp(env.anchorY, within.y + height / 2, top(within) - height / 2);
    innerX = center.length > 0 ? ceilQ((a2 + widestSingle) / 2 + gap, q) : ceilQ((a2 + gap) / 2, q);
    centerY0 = seat(columnsY, centerH, zone.y, top(zone), q);
  }

  const frames: Frame[] = [];
  stack(center, centerY0, gap, q, (item, y) => frames.push({ item, x: (a2 - item.w) / 2, y, w: item.w, h: item.h }));
  let x = innerX;
  for (const column of columns) {
    stack(column.pairs, seat(columnsY, column.h, zone.y, top(zone), q), gap, q, (pair, y) => {
      const px = x + floorQ((column.w - pair.w) / 2, q);
      frames.push({ item: pair.right, x: px, y, w: pair.w, h: pair.h });
      frames.push({ item: pair.left, x: mirrorX(a2, px, pair.w), y, w: pair.w, h: pair.h });
    });
    x = ceilQ(x + column.w + gap, q);
  }
  return frames;
}
