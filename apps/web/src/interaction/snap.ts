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
  type Readout,
  type Rect,
  type SnapGuide,
  type SnapIndex,
  type Sx,
} from '@salon/geometry';
import type { Box, Point } from '../canvas/viewport';
import { areaList } from '../doc/areas';
import { fixtureBody, fixtureList } from '../doc/fixtures';
import { itemList } from '../doc/items';
import { selectLayoutArea } from '../doc/selectors';
import type { Fixture, FixtureId, ItemId, LayoutAreaDoc, WallDoc } from '../doc/types';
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
  /** Every fixture, casing included: a moving piece snaps to these edges. */
  readonly fixtures: readonly Placed[];
  /** The wall inset by the margins and keep-out trim, which stands in for the layout zone. */
  readonly layoutArea: Rect | null;
  readonly centerlineHeight: Sx;
  readonly minGap: Sx;
  readonly fixtureClearance: Sx;
  /** The areas drawn on the wall, layout and keep-clear, in order. Left out: none. */
  readonly areas?: ReadonlyArray<Placed & { readonly kind: LayoutAreaDoc['kind'] }>;
}

export function snapSourceOf(doc: WallDoc): SnapSource {
  return {
    fixtures: fixtureList(doc).map((f) => ({ id: f.id, rect: fixtureRect(f) })),
    areas: areaList(doc).map((area) => ({ id: area.id, rect: area.rect, kind: area.kind })),
    layoutArea: selectLayoutArea(doc),
    centerlineHeight: doc.constraints.centerlineHeight,
    minGap: doc.constraints.minGap,
    fixtureClearance: doc.constraints.fixtureClearance,
  };
}

/** The two kinds of thing on a wall: a gallery piece, or a wall feature (a door, a window, a small fixture). */
export type TargetKind = 'piece' | 'feature';

/**
 * Something a gap readout can measure to. A wall feature's `rect` is its body: a door's or
 * window's OPENING, the same edges its position fields are typed to, and a small fixture's
 * box. `casing` is how far its keep-out reaches past that (a door's or window's casing
 * width); zero for everything else.
 */
export interface Target extends Placed {
  readonly kind: TargetKind;
  readonly casing: number;
}

/** What is being measured from: the moving (or selected) box. A set of several fixtures has no one casing, so 0. */
export interface Subject {
  readonly kind: TargetKind;
  readonly casing: number;
}

export const PIECE_SUBJECT: Subject = { kind: 'piece', casing: 0 };

/** The two spacing rules a readout is judged against. */
export interface ReadoutRules {
  readonly minGap: number;
  readonly fixtureClearance: number;
}

/** What one gesture snaps against, built when it starts and used on every frame. */
export interface SnapContext {
  readonly index: SnapIndex;
  /**
   * Everything that is not moving, gallery pieces then wall features: what the gap readouts
   * measure to. The nearest thing on each side wins, whatever kind it is.
   */
  readonly statics: readonly Target[];
  readonly wall: Rect;
  /** What is moving: gallery pieces, or wall features alone. */
  readonly subject: Subject;
  readonly rules: ReadoutRules;
}

const NO_GUIDES: readonly SnapGuide[] = [];

/** The source id the wall's own edges go by when a moving area snaps to them. */
export const WALL_SOURCE_ID = 'wall';

const toRect = (b: Box): Rect => ({ x: sx(b.x), y: sx(b.y), w: sx(b.w), h: sx(b.h) });

/**
 * The snap context for a gesture that moves `movingIds` (none: a piece coming in from the
 * library). Everything that is not moving is a target; in a copy drag that includes the
 * originals, which stay where they are. Null when the scene carries nothing to snap to.
 *
 * WHAT MOVES DECIDES WHAT IT SNAPS TO.
 * - Gallery pieces (alone, or with wall features alongside): the other pieces' edges and
 *   centers and the standard gap from them, every wall feature's outer edges (casing
 *   included), the wall's center, the layout area, the edges and centers of the layout
 *   areas drawn on the wall (not the keep-clear ones) and the centerline. A shelf that is
 *   staying put offers its top surface to the moving box's bottom edge ('shelf-top'), which
 *   is how a piece is set down on it (A-12). Not while a shelf is one of the things moving:
 *   a shelf never sits on a shelf.
 * - Wall features alone (only possible while the wall is open for editing): the other
 *   features' edges and centers ('edge', 'center': their bodies, a door's opening), the
 *   gallery pieces' edges ('fixture-edge', the index's name for an edges-only source), the
 *   wall's center, the layout area and the centerline. No standard-gap candidates: there is
 *   no rule for how far apart two wall features go, so a sticky gap between them would be
 *   noise.
 * - An area alone (`kind: 'area'`): the wall's edges and center, the layout area, the
 *   centerline, every wall feature's outer edges, and the other areas' edges and centers,
 *   of either kind. Not the gallery pieces: an area is drawn round pieces, not lined up
 *   with them. Its gap readouts measure to the wall only, with no rule to judge them by.
 */
export function snapContext(scene: Scene, movingIds: readonly string[], copy: boolean): SnapContext | null {
  const source = scene.snap;
  if (source === undefined) return null;
  const moving = new Set(copy ? [] : movingIds);
  const movers = scene.pieces.filter((p) => movingIds.includes(p.id));
  const outer = new Map(source.fixtures.map((f) => [f.id, f.rect]));
  /** How far a fixture's keep-out reaches past its body: its casing width. */
  const casingOf = (id: string, body: Box): number => Math.max(0, body.x - (outer.get(id)?.x ?? body.x));
  const areasOnly = !copy && movers.length > 0 && movers.every((p) => p.kind === 'area');
  const featuresOnly = !copy && movers.length > 0 && movers.every((p) => p.kind === 'fixture');
  const only = movers.length === 1 ? movers[0] : undefined;
  const subject: Subject = featuresOnly ? { kind: 'feature', casing: only === undefined ? 0 : casingOf(only.id, only.rect) } : PIECE_SUBJECT;
  const staying = scene.pieces.filter((p) => p.kind === 'item' && !moving.has(p.id));
  const pieces = staying.map((p) => ({ id: p.id, rect: toRect(p.rect) }));
  const features = scene.pieces.filter((p) => p.kind === 'fixture' && !moving.has(p.id)).map((p) => ({ id: p.id, rect: toRect(p.rect), casing: casingOf(p.id, p.rect) }));
  const statics: Target[] = [...pieces.map((p) => ({ ...p, kind: 'piece' as const, casing: 0 })), ...features.map((f) => ({ ...f, kind: 'feature' as const }))];
  const wall = toRect(scene.wall);
  const shared = { wall, layoutArea: source.layoutArea, centerlineHeight: source.centerlineHeight };
  const rules = { minGap: source.minGap, fixtureClearance: source.fixtureClearance };
  const areas = (source.areas ?? []).filter((area) => !moving.has(area.id));
  if (areasOnly) {
    // The wall's own edges are lines too, given as one more edges-only source.
    const edges = [...source.fixtures, { id: WALL_SOURCE_ID, rect: wall }];
    const index = buildSnapIndex({ ...shared, neighbors: [], fixtures: edges, areas: areas.map(({ id, rect }) => ({ id, rect })), minGap: sx(0) });
    return { index, statics: [], wall, subject: PIECE_SUBJECT, rules };
  }
  const movesShelf = scene.pieces.some((p) => p.shelf === true && movingIds.includes(p.id));
  const index = featuresOnly
    ? buildSnapIndex({ ...shared, neighbors: features.map(({ id, rect }) => ({ id, rect })), fixtures: pieces, minGap: sx(0) })
    : buildSnapIndex({
        ...shared,
        neighbors: pieces,
        shelves: movesShelf ? [] : staying.filter((p) => p.shelf === true).map((p) => ({ id: p.id, rect: toRect(p.rect) })),
        fixtures: source.fixtures.filter((f) => !moving.has(f.id)),
        areas: areas.filter((area) => area.kind === 'layout').map(({ id, rect }) => ({ id, rect })),
        minGap: source.minGap,
      });
  return { index, statics, wall, subject, rules };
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
 *
 * `axes` of `'x'` is a set that only slides along the floor (doors): it snaps across the
 * wall and never up or down, and only the guides it can reach (the vertical lines) show.
 */
export function snapOffset(ctx: SnapContext, box: Box, offset: Point, threshold: number, quantum: number, limits?: MoveLimits, axes: 'x' | 'xy' = 'xy'): Snapped {
  const moved = toRect({ ...box, x: box.x + offset.x, y: box.y + offset.y });
  const onGrid = moved.x % quantum === 0 && moved.y % quantum === 0;
  const found = snapMove(moved, ctx.index, sx(threshold), sx(onGrid ? quantum : 1));
  const dx = found.dx;
  const dy = axes === 'x' ? 0 : found.dy;
  const guides = axes === 'x' ? found.guides.filter((g) => g.axis === 'x') : found.guides;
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

/** How a readout is drawn: `exact` in the guide colour, `under` in amber, the rest neutral. */
export type ReadoutMark = 'exact' | 'under' | 'plain';

/** A gap readout with what it measures to and how it is to be drawn. */
export interface MarkedReadout extends Readout {
  readonly toKind: TargetKind | 'wall';
  readonly mark: ReadoutMark;
}

export type MarkedReadouts = { readonly [K in Side]?: MarkedReadout };

/**
 * How a measured distance relates to the rule that governs it:
 * - piece to piece: the minimum gap; `exact` when it is exactly that, `under` when less;
 * - piece to wall feature (either one moving): the fixture clearance, judged the same way.
 *   The distance shown is to the feature's body (a door's opening), but the clearance is
 *   kept from its casing, so the casing is taken off before judging: the readout turns
 *   amber exactly when the collision warning would;
 * - to a wall edge, or between two wall features: no rule, so `plain`.
 */
export function readoutMark(distance: number, subject: Subject, target: Pick<Target, 'kind' | 'casing'> | undefined, rules: ReadoutRules): ReadoutMark {
  if (target === undefined) return 'plain';
  const judge = (d: number, rule: number): ReadoutMark => (d === rule ? 'exact' : d < rule ? 'under' : 'plain');
  if (subject.kind === 'piece' && target.kind === 'piece') return judge(distance, rules.minGap);
  if (subject.kind === 'feature' && target.kind === 'feature') return 'plain';
  return judge(distance - (subject.kind === 'feature' ? subject.casing : target.casing), rules.fixtureClearance);
}

/**
 * The gap readouts for `box` (SNAP-2): on each side, the distance to the NEAREST thing of
 * any kind (a gallery piece, a wall feature or the wall's edge), marked by `readoutMark`.
 * A side where a 'gap' guide already draws the same measurement is left out: the guide is
 * that readout, marked.
 */
export function readoutsFor(
  box: Box,
  against: Pick<SnapContext, 'statics' | 'wall' | 'subject' | 'rules'>,
  guides: readonly SnapGuide[] = NO_GUIDES,
): MarkedReadouts {
  const { statics, wall, subject, rules } = against;
  const all = gapReadouts(toRect(box), statics, wall);
  const out: { -readonly [K in Side]?: MarkedReadout } = {};
  for (const side of SIDES) {
    const readout = all[side];
    if (readout === undefined) continue;
    const target = readout.toId === 'wall' ? undefined : statics.find((s) => s.id === readout.toId);
    out[side] = { ...readout, toKind: target?.kind ?? 'wall', mark: readoutMark(readout.distance, subject, target, rules) };
  }
  for (const guide of guides) {
    const side = gapGuideSide(guide);
    if (side !== null && out[side]?.toId === guide.sourceId) delete out[side];
  }
  return out;
}

/**
 * The gap readouts of one gallery piece or one wall feature at rest, or null if the doc has
 * neither under that id. A wall feature is measured from its body (a door's opening).
 * Whether a selected wall feature shows them at all (only while the wall is open for
 * editing) is the caller's decision.
 */
export function restingReadouts(doc: WallDoc, id: string): MarkedReadouts | null {
  const item = doc.items[id as ItemId];
  const fixture = doc.fixtures[id as FixtureId];
  if (item === undefined && fixture === undefined) return null;
  const casingOf = (f: Fixture): number => (f.type === 'door' || f.type === 'window' ? f.casingWidth : 0);
  const statics: Target[] = [
    ...itemList(doc)
      .filter((other) => other.id !== id)
      .map((other) => ({ id: other.id, rect: other.rect, kind: 'piece' as const, casing: 0 })),
    ...fixtureList(doc)
      .filter((other) => other.id !== id)
      .map((other) => ({ id: other.id, rect: fixtureBody(other), kind: 'feature' as const, casing: casingOf(other) })),
  ];
  const subject: Subject = item !== undefined ? PIECE_SUBJECT : { kind: 'feature', casing: fixture === undefined ? 0 : casingOf(fixture) };
  const box = item !== undefined ? item.rect : fixture !== undefined ? fixtureBody(fixture) : null;
  if (box === null) return null;
  return readoutsFor(box, { statics, wall: wallBounds(doc.wall), subject, rules: doc.constraints });
}
