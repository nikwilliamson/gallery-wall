/**
 * Which distance says where a piece or fixture is. The object's rect is the only thing
 * stored about its place; a position reference just picks the distance that is shown and
 * typed for it, per object and per axis. Changing the reference never moves anything.
 *
 * Horizontal:
 *  - `left`   the object's left edge, from the left wall edge (the default);
 *  - `right`  its right edge, from the right wall edge;
 *  - `center` its center, from the left wall edge.
 * Vertical:
 *  - `floor`   its bottom edge, from the floor (the default);
 *  - `ceiling` its top edge, from the ceiling (the top of `wallBounds`);
 *  - `center`  its center, from the floor.
 *
 * Centers and whole sixteenths (A-1): an object an odd number of sixteenths across has its
 * center on a half sixteenth. One rule covers both directions:
 *  - reading, a center distance is shown rounded DOWN to the whole sixteenth, toward the
 *    left wall edge or the floor (`half` says when that happened);
 *  - placing, the object goes where it reads back as exactly the distance asked for: an
 *    even size is centered exactly, an odd size has its true center 1/32" beyond it.
 * So a typed center always reads back as typed, and typing back the value shown never
 * moves the object. Edge distances are exact in both directions.
 *
 * Pure: for a fixture, pass its opening (`fixtureBody`); for a circle, its bounding box.
 */
import { sx } from '@salon/geometry';
import { fixtureBody, withOrigin } from './fixtures';
import type { Fixture, HorizontalRef, PositionRef, Rect, Sx, VerticalRef, WallDoc } from './types';

export type { HorizontalRef, PositionRef, VerticalRef } from './types';
export type Axis = 'x' | 'y';

export const DEFAULT_POSITION_REF = { x: 'left', y: 'floor' } as const satisfies Required<PositionRef>;

export const HORIZONTAL_REFS: readonly HorizontalRef[] = ['left', 'center', 'right'];
export const VERTICAL_REFS: readonly VerticalRef[] = ['floor', 'center', 'ceiling'];

/** The full-sentence name of each choice: the label over the field, and what a screen reader hears. */
export const HORIZONTAL_REF_LABELS: Record<HorizontalRef, string> = {
  left: 'Left edge, from left wall',
  center: 'Center, from left wall',
  right: 'Right edge, from right wall',
};
export const VERTICAL_REF_LABELS: Record<VerticalRef, string> = {
  floor: 'Bottom edge, from floor',
  center: 'Center, from floor',
  ceiling: 'Top edge, from ceiling',
};

/** The one-word name on each segment of the selector. */
export const HORIZONTAL_REF_SHORT: Record<HorizontalRef, string> = { left: 'Left', center: 'Center', right: 'Right' };
export const VERTICAL_REF_SHORT: Record<VerticalRef, string> = { floor: 'Bottom', center: 'Center', ceiling: 'Top' };

/** A distance as shown: whole sixteenths, and whether the true value is half a sixteenth more. */
export interface Distance {
  readonly value: Sx;
  /** True only for the center of an odd size, whose true distance is `value` + 1/32". */
  readonly half: boolean;
}

/** The saved reference for `id` with the defaults filled in. */
export function positionRefOf(doc: WallDoc, id: string): Required<PositionRef> {
  const saved = doc.positionRefs !== undefined && Object.hasOwn(doc.positionRefs, id) ? doc.positionRefs[id] : undefined;
  return { x: saved?.x ?? DEFAULT_POSITION_REF.x, y: saved?.y ?? DEFAULT_POSITION_REF.y };
}

/** Which side of the span a reference measures: the near end, the far end, or the middle. */
type Side = 'near' | 'far' | 'center';
const SIDE: Record<HorizontalRef | VerticalRef, Side> = {
  left: 'near',
  floor: 'near',
  right: 'far',
  ceiling: 'far',
  center: 'center',
};

function readSpan(start: number, size: number, wallStart: number, wallSize: number, side: Side): Distance {
  switch (side) {
    case 'near':
      return { value: sx(start - wallStart), half: false };
    case 'far':
      return { value: sx(wallStart + wallSize - (start + size)), half: false };
    case 'center':
      // Twice the distance is always whole; halving rounds down, toward the near edge.
      return { value: sx(start - wallStart + Math.floor(size / 2)), half: size % 2 !== 0 };
  }
}

function placeSpan(size: number, wallStart: number, wallSize: number, side: Side, distance: number): Sx {
  switch (side) {
    case 'near':
      return sx(wallStart + distance);
    case 'far':
      return sx(wallStart + wallSize - distance - size);
    case 'center':
      return sx(wallStart + distance - Math.floor(size / 2));
  }
}

/** The distances that say where `rect` is on `wall`, measured as `ref` says (defaults where it is silent). */
export function readPosition(rect: Rect, wall: Rect, ref: PositionRef = {}): { x: Distance; y: Distance } {
  return {
    x: readSpan(rect.x, rect.w, wall.x, wall.w, SIDE[ref.x ?? DEFAULT_POSITION_REF.x]),
    y: readSpan(rect.y, rect.h, wall.y, wall.h, SIDE[ref.y ?? DEFAULT_POSITION_REF.y]),
  };
}

/**
 * `rect` moved along one axis so that the distance `ref` measures is `distance`. Its size
 * and its place on the other axis are untouched. Edges land exactly; a center lands where
 * it reads back as `distance` (see the note on centers at the top of this file).
 */
export function placeAt(rect: Rect, wall: Rect, axis: 'x', ref: HorizontalRef, distance: Sx): Rect;
export function placeAt(rect: Rect, wall: Rect, axis: 'y', ref: VerticalRef, distance: Sx): Rect;
export function placeAt(rect: Rect, wall: Rect, axis: Axis, ref: HorizontalRef | VerticalRef, distance: Sx): Rect {
  return axis === 'x'
    ? { ...rect, x: placeSpan(rect.w, wall.x, wall.w, SIDE[ref], distance) }
    : { ...rect, y: placeSpan(rect.h, wall.y, wall.h, SIDE[ref], distance) };
}

/** `readPosition` for a fixture: measured to its opening or body, never its casing. */
export function readFixturePosition(fixture: Fixture, wall: Rect, ref: PositionRef = {}): { x: Distance; y: Distance } {
  return readPosition(fixtureBody(fixture), wall, ref);
}

/** The fixture moved so its opening or body sits at `to`'s corner. A door keeps to the floor. */
export function fixtureMovedTo(fixture: Fixture, to: Rect): Fixture {
  return withOrigin(fixture, { x: to.x, y: to.y });
}
