/**
 * The wall as it would be if the drag in progress ended now: the moving pieces at their
 * preview positions, and the collisions that would result (UX-3). Pure.
 */
import { collisionsWith, selectCollisions, severityByItem, type Severity } from '../doc/collisions';
import { fixtureList, fixtureMovedBy } from '../doc/fixtures';
import { itemList, itemMovedBy } from '../doc/items';
import type { Fixture, GalleryItem, WallDoc } from '../doc/types';

/** What is being dragged. Matches the transient store's `MoveSet`. */
export interface MovingPieces {
  readonly ids: readonly string[];
  /** An Alt-drag: the originals stay and copies of the items in `ids` move. */
  readonly copy: boolean;
}

export interface Delta {
  readonly x: number;
  readonly y: number;
}

/** The id a copy being dragged goes by until it is dropped and gets a real one. */
export const previewCopyId = (originalId: string): string => `copy:${originalId}`;

export interface MovePreviewPieces {
  /** Every item as it would be, back to front. A copy follows its original. */
  readonly items: GalleryItem[];
  readonly fixtures: Fixture[];
}

/**
 * The doc's pieces with the moving ones `delta` away. In a copy drag the originals stay
 * and each gets a stand-in copy (id `previewCopyId(original)`) at the moved position;
 * fixtures are never copied, so they stay put.
 */
export function previewPieces(doc: WallDoc, moving: MovingPieces, delta: Delta): MovePreviewPieces {
  const ids = new Set(moving.ids);
  const items: GalleryItem[] = [];
  for (const item of itemList(doc)) {
    if (!ids.has(item.id)) items.push(item);
    else if (!moving.copy) items.push(itemMovedBy(item, delta));
    else items.push(item, { ...itemMovedBy(item, delta), id: previewCopyId(item.id) as GalleryItem['id'], locked: false });
  }
  const fixtures = fixtureList(doc).map((f) => (ids.has(f.id) && !moving.copy ? fixtureMovedBy(f, delta) : f));
  return { items, fixtures };
}

/**
 * The worst collision of each item with the moving pieces `delta` away, by item id.
 * With nothing moving, or nothing moved yet, these are the doc's own collisions.
 */
export function previewCollisions(doc: WallDoc, moving: MovingPieces | null, delta: Delta): Map<string, Severity> {
  if (moving === null || moving.ids.length === 0) return severityByItem(selectCollisions(doc));
  return severityByItem(collisionsWith(doc, previewPieces(doc, moving, delta)));
}
