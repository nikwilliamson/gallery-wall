/**
 * Snapping for the gestures that move pieces (SNAP-1, SNAP-2): what a drag snaps to, how
 * far a line pulls at the current zoom, and the gap readouts shown beside the moving box.
 * The math is `@salon/geometry`'s `snapMove`; this decides what goes into it. Pure.
 */
import {
  buildSnapIndex,
  fixtureRect,
  gapReadouts,
  snapMove,
  sx,
  wallBounds,
  type GapReadouts,
  type Readout,
  type Rect,
  type SnapGuide,
  type SnapIndex,
  type Sx,
} from '@salon/geometry';
import type { Box, Point } from '../canvas/viewport';
import { fixtureList } from '../doc/fixtures';
import { itemList } from '../doc/items';
import { selectLayoutArea } from '../doc/selectors';
import type { ItemId, WallDoc } from '../doc/types';
import { limitDelta, type MoveLimits } from './move';
import type { Scene } from './scene';

/** A line pulls the moving box from this far away on screen. */
export const SNAP_THRESHOLD_PX = 6;

/** The snap threshold in wall units at `pxPerUnit` screen pixels per unit: never under one unit. */
export function snapThreshold(pxPerUnit: number): number {
  return pxPerUnit > 0 ? Math.max(1, Math.round(SNAP_THRESHOLD_PX / pxPerUnit)) : 1;
}

export interface Placed {
  readonly id: string;
  readonly rect: Rect;
}

/** The parts of the doc a snap needs besides the pieces a `Scene` already lists. */
export interface SnapSource {
  /** Every fixture, casing included: only its edges are snapped to. */
  readonly fixtures: readonly Placed[];
  /** The wall inset by the margins and keep-out trim, which stands in for the layout zone. */
  readonly layoutArea: Rect | null;
  readonly centerlineHeight: Sx;
  readonly minGap: Sx;
}

export function snapSourceOf(doc: WallDoc): SnapSource {
  return {
    fixtures: fixtureList(doc).map((f) => ({ id: f.id, rect: fixtureRect(f) })),
    layoutArea: selectLayoutArea(doc),
    centerlineHeight: doc.constraints.centerlineHeight,
    minGap: doc.constraints.minGap,
  };
}

/** What one gesture snaps against, built when it starts and used on every frame. */
export interface SnapContext {
  readonly index: SnapIndex;
  /** The gallery items that are not moving: what the gap readouts measure to. */
  readonly statics: readonly Placed[];
  readonly wall: Rect;
}

const NO_GUIDES: readonly SnapGuide[] = [];

const toRect = (b: Box): Rect => ({ x: sx(b.x), y: sx(b.y), w: sx(b.w), h: sx(b.h) });

/**
 * The snap context for a gesture that moves `movingIds` (none: a piece coming in from the
 * library). Everything that is not moving is a target; in a copy drag that includes the
 * originals, which stay where they are. Null when the scene carries nothing to snap to.
 *
 * A shelf that is staying put offers its top surface to the moving box's bottom edge
 * ('shelf-top'), which is how a piece is set down on it (A-12). Not while a shelf is one
 * of the things moving: a shelf never sits on a shelf.
 */
export function snapContext(scene: Scene, movingIds: readonly string[], copy: boolean): SnapContext | null {
  const source = scene.snap;
  if (source === undefined) return null;
  const moving = new Set(copy ? [] : movingIds);
  const staying = scene.pieces.filter((p) => p.kind === 'item' && !moving.has(p.id));
  const statics = staying.map((p) => ({ id: p.id, rect: toRect(p.rect) }));
  const wall = toRect(scene.wall);
  const movesShelf = scene.pieces.some((p) => p.shelf === true && movingIds.includes(p.id));
  const index = buildSnapIndex({
    neighbors: statics,
    shelves: movesShelf ? [] : staying.filter((p) => p.shelf === true).map((p) => ({ id: p.id, rect: toRect(p.rect) })),
    fixtures: source.fixtures.filter((f) => !moving.has(f.id)),
    wall,
    layoutArea: source.layoutArea,
    centerlineHeight: source.centerlineHeight,
    minGap: source.minGap,
  });
  return { index, statics, wall };
}

export interface Snapped {
  readonly offset: Point;
  readonly guides: readonly SnapGuide[];
}

/**
 * Where a box at `box` moved by `offset` snaps to, as the corrected offset. `offset` is
 * already on the grid, and the result is too: a box on the `quantum` grid stays on it. (A
 * selection whose bounding box is off the grid, because a piece in it was typed there,
 * snaps on a 1/16" grid instead, so its edges can still meet a line exactly.)
 * A correction that `limits` would not allow is not applied at all.
 */
export function snapOffset(ctx: SnapContext, box: Box, offset: Point, threshold: number, quantum: number, limits?: MoveLimits): Snapped {
  const moved = toRect({ ...box, x: box.x + offset.x, y: box.y + offset.y });
  const onGrid = moved.x % quantum === 0 && moved.y % quantum === 0;
  const { dx, dy, guides } = snapMove(moved, ctx.index, sx(threshold), sx(onGrid ? quantum : 1));
  if (dx === 0 && dy === 0) return { offset, guides };
  const snapped = { x: offset.x + dx, y: offset.y + dy };
  if (limits !== undefined) {
    const held = limitDelta(limits, snapped);
    if (held.x !== snapped.x || held.y !== snapped.y) return { offset, guides: NO_GUIDES };
  }
  return { offset: snapped, guides };
}

export type Side = 'left' | 'right' | 'top' | 'bottom';
export const SIDES: readonly Side[] = ['left', 'right', 'top', 'bottom'];

/** Which side of the moving box a 'gap' guide's neighbor is on. */
export function gapGuideSide(guide: SnapGuide): Side | null {
  if (guide.kind !== 'gap' || guide.edge === undefined) return null;
  const below = guide.edge < guide.pos2 / 2;
  return guide.axis === 'x' ? (below ? 'left' : 'right') : below ? 'bottom' : 'top';
}

/**
 * The gap readouts for `box` against `others` (SNAP-2), less any side where a 'gap' guide
 * already draws the same measurement: the guide is that readout, marked.
 */
export function readoutsFor(box: Box, others: readonly Placed[], wall: Rect, guides: readonly SnapGuide[] = NO_GUIDES): GapReadouts {
  const all = gapReadouts(toRect(box), others, wall);
  const out: { -readonly [K in Side]?: Readout } = { ...all };
  for (const guide of guides) {
    const side = gapGuideSide(guide);
    if (side !== null && out[side]?.toId === guide.sourceId) delete out[side];
  }
  return out;
}

/** How a readout relates to the standard gap: only a gap to another piece is judged. */
export function readoutState(readout: Readout, minGap: number): 'exact' | 'under' | 'plain' {
  if (readout.toId === 'wall') return 'plain';
  return readout.distance === minGap ? 'exact' : readout.distance < minGap ? 'under' : 'plain';
}

/** The gap readouts of one gallery item at rest, or null if the doc has no such item. */
export function restingReadouts(doc: WallDoc, id: string): GapReadouts | null {
  const item = doc.items[id as ItemId];
  if (item === undefined) return null;
  const others = itemList(doc).filter((other) => other.id !== id);
  return readoutsFor(item.rect, others, wallBounds(doc.wall));
}
