/** How a gallery item may be dragged on the canvas (SEL-1). Pure. */
import { wallBounds } from '@salon/geometry';
import { POSITION_QUANTUM } from '../doc/fixtures';
import type { GalleryItem, WallDoc } from '../doc/types';
import type { DragSpec } from './machine';

/** However far an item is dragged, this much of it stays on the wall, so it can be found again: 1". */
export const MIN_ON_WALL = 16;

/**
 * An unlocked item can be dragged anywhere, onto fixtures, trim and other items included:
 * collisions are flagged, never blocked (A-7). It may even hang off the wall, as long as
 * `MIN_ON_WALL` of it stays on. A locked item selects but does not move, so it has no spec.
 */
export function itemDragSpec(doc: WallDoc, item: GalleryItem): DragSpec | null {
  if (item.locked) return null;
  const wall = wallBounds(doc.wall);
  const { x, y, w, h } = item.rect;
  const keepX = Math.min(MIN_ON_WALL, w);
  const keepY = Math.min(MIN_ON_WALL, h);
  return {
    origin: { x, y },
    axes: 'xy',
    min: { x: wall.x - w + keepX, y: wall.y - h + keepY },
    max: { x: wall.x + wall.w - keepX, y: wall.y + wall.h - keepY },
    quantum: POSITION_QUANTUM,
  };
}
