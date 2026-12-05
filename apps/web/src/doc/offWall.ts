/**
 * What is off the wall (G6). A wall feature belongs on the wall, casing and all: its typed
 * position is refused when it would not be, and a drag stops at the wall's edge. But the
 * wall can still be made smaller under what is already on it, and then nothing is moved or
 * deleted for the user: every feature that no longer fits is flagged "Off the wall", in the
 * Wall features list and on the canvas, and the room step says how many features and pieces
 * are now outside. Pure.
 */
import { fixtureRect, wallBounds } from '@salon/geometry';
import { fixtureList } from './fixtures';
import { itemList } from './items';
import type { Fixture, FixtureId, Rect, WallDoc } from './types';

/** Which way `rect` leaves `wall`: across (`x`), up or down (`y`), or not at all. Across is reported first. */
export function leavesWall(rect: Rect, wall: Rect): 'x' | 'y' | null {
  if (rect.x < wall.x || rect.x + rect.w > wall.x + wall.w) return 'x';
  if (rect.y < wall.y || rect.y + rect.h > wall.y + wall.h) return 'y';
  return null;
}

/** True when the feature, with its casing, is not wholly on the wall. Stairs are off it only when the first riser is. */
export function isFeatureOffWall(fixture: Fixture, wall: Rect): boolean {
  // Stairs run off the wall's edge, and their skirt and rail past the ceiling, by design: only where they start counts.
  if (fixture.type === 'stairs') return fixture.x < wall.x || fixture.x > wall.x + wall.w;
  return leavesWall(fixtureRect(fixture), wall) !== null;
}

/** The wall features that are not wholly on the wall, in the doc's order. */
export function offWallFeatureIds(doc: WallDoc): FixtureId[] {
  const wall = wallBounds(doc.wall);
  return fixtureList(doc)
    .filter((f) => isFeatureOffWall(f, wall))
    .map((f) => f.id as FixtureId);
}

export interface OffWallCounts {
  readonly features: number;
  /** Gallery pieces that are not wholly on the wall. */
  readonly pieces: number;
}

export function offWallCounts(doc: WallDoc): OffWallCounts {
  const wall = wallBounds(doc.wall);
  return {
    features: offWallFeatureIds(doc).length,
    pieces: itemList(doc).filter((item) => leavesWall(item.rect, wall) !== null).length,
  };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The one line under the wall's size: how many features and pieces are outside it. Null
 * when everything is on the wall.
 */
export function describeOffWall({ features, pieces }: OffWallCounts): string | null {
  if (features === 0 && pieces === 0) return null;
  const parts = [features > 0 ? count(features, 'wall feature', 'wall features') : null, pieces > 0 ? count(pieces, 'piece', 'pieces') : null].filter(
    (part): part is string => part !== null,
  );
  const are = features + pieces === 1 ? 'is' : 'are';
  return `${parts.join(' and ')} ${are} now outside the wall. Nothing was moved.`;
}
