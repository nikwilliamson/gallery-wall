import { useMemo, type Ref } from 'react';
import { fixtureRect } from '@salon/geometry';
import type { Severity } from '../../doc/collisions';
import type { Fixture, GalleryItem, LayoutAreaDoc, Rect, Sx } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { AreasLayer } from './AreasLayer';
import { FixturesLayer } from './FixturesLayer';
import { SelectionOutlines, type SelectionOutline } from './GuidesLayer';
import { ItemsLayer } from './ItemsLayer';

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The pieces a drag is moving, lifted out of their own layers into this one group for as
 * long as the drag lasts (docs/PLAN.md section 2.4). Everything in it is drawn once, at
 * the positions the drag started from; the group's `transform` is what follows the
 * pointer, and the canvas sets that attribute directly (see `useMoveTransform`), so a
 * frame of the drag re-renders none of this.
 *
 * Doors only slide along the floor, so they sit in an inner group (`floor-bound`) whose
 * own transform takes the vertical part back out.
 *
 * The selection and collision outlines of the moving pieces are in here too, so they
 * travel with them. A dragged area is lifted in here the same way.
 */
export function MovingLayer({
  groupRef,
  items,
  fixtures,
  areas = [],
  overlapping = NO_IDS,
  floorBound,
  outlines,
  collisions,
  bounds,
  clearance,
  wallColor,
  labelFloor,
  theme,
  pxPerUnit,
}: {
  groupRef?: Ref<SVGGElement>;
  /** Back to front. In a copy drag these are the stand-in copies. */
  items: readonly GalleryItem[];
  fixtures: readonly Fixture[];
  /** Areas being dragged (one at most: an area is dragged alone, and is selected). */
  areas?: readonly LayoutAreaDoc[];
  /** Which of them overlap another layout area, for their warning look. */
  overlapping?: ReadonlySet<string>;
  /** Ids of the fixtures that keep to the floor. */
  floorBound: readonly string[];
  /**
   * The selection outlines of the moving gallery pieces, where the drag started: one per
   * piece, or one around a whole group that is moving as a unit.
   */
  outlines: readonly SelectionOutline[];
  collisions: ReadonlyMap<string, Severity>;
  bounds: Rect;
  clearance: Sx;
  wallColor: string;
  labelFloor: number;
  theme: CanvasTheme;
  pxPerUnit: number;
}) {
  const selectedAreas = useMemo(() => new Set(areas.map((area) => area.id)), [areas]);
  const shared = { wallHeight: bounds.h, theme, pxPerUnit };
  const fixtureLayer = { bounds, clearance, wallColor, labelFloor, interactive: true, theme, pxPerUnit };
  const onFloor = fixtures.filter((f) => floorBound.includes(f.id));
  const free = fixtures.filter((f) => !floorBound.includes(f.id));
  const outline = (f: Fixture) => ({ id: f.id, rect: fixtureRect(f) });
  return (
    <g data-layer="moving" ref={groupRef}>
      {areas.length > 0 && <AreasLayer areas={areas} overlapping={overlapping} selected={selectedAreas} part="moving-areas" interactive {...shared} />}
      {onFloor.length > 0 && (
        <g data-part="floor-bound">
          <FixturesLayer fixtures={onFloor} {...fixtureLayer} />
          <SelectionOutlines outlines={onFloor.map(outline)} {...shared} />
        </g>
      )}
      {free.length > 0 && <FixturesLayer fixtures={free} {...fixtureLayer} />}
      {items.length > 0 && <ItemsLayer items={items} collisions={collisions} interactive {...shared} />}
      <SelectionOutlines outlines={[...free.map(outline), ...outlines]} {...shared} />
    </g>
  );
}
