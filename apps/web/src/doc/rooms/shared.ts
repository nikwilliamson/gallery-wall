/**
 * What the prebuilt rooms share: how a room's parts become a wall document, and how a Look is
 * written down. Each room module holds its own sizes; this holds none.
 */
import { DEFAULT_CONSTRAINTS } from '@salon/geometry';
import { createArea, withArea, type AreaKind } from '../areas';
import { createEmptyDoc, DEFAULT_WALL_COLOR, type EmptyDocOptions } from '../defaults';
import { densityGap } from '../look';
import type { LookId } from '../../onboarding/looks';
import type { Fixture, GalleryItem, Rect, Sx, Wall, WallDensity, WallDoc, WallLayout, WallLook } from '../types';
import type { SizePreference } from '@salon/layout';

/** An area the room ships with. */
export interface RoomArea {
  readonly kind: AreaKind;
  readonly name: string;
  readonly rect: Rect;
}

/** Everything a room is, apart from its id, name and timestamps. */
export interface RoomParts {
  readonly width: Sx;
  readonly height: Sx;
  readonly trim: Wall['trim'];
  readonly fixtures: readonly Fixture[];
  /** Pre-placed, locked things the wall is planned around: a TV, shelves. Never gallery pieces. */
  readonly items: readonly GalleryItem[];
  readonly areas: readonly RoomArea[];
  readonly look: WallLook;
}

/** A Look as the room picker writes it: the gap is the density's own. */
export function roomLook(styleId: LookId, layout: WallLayout, size: SizePreference, density: WallDensity): WallLook {
  return { styleId, layout, size, density, gap: densityGap(density) };
}

/** A new wall document of the room's own size and parts. `opts` gives the id, name, timestamp, display unit and `setup`. */
export function assembleRoom(opts: Omit<EmptyDocOptions, 'width' | 'height'>, parts: RoomParts): WallDoc {
  const doc = createEmptyDoc({ ...opts, width: parts.width, height: parts.height });
  const room: WallDoc = {
    ...doc,
    look: parts.look,
    wall: { ...doc.wall, color: DEFAULT_WALL_COLOR, trim: parts.trim },
    constraints: { ...DEFAULT_CONSTRAINTS },
    fixtures: Object.fromEntries(parts.fixtures.map((f) => [f.id, f])),
    items: Object.fromEntries(parts.items.map((item) => [item.id, item])),
    itemOrder: parts.items.map((item) => item.id),
  };
  return parts.areas.reduce((next, { kind, rect, name }) => withArea(next, createArea(next, kind, rect, name)), room);
}
