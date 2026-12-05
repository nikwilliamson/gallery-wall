/**
 * My frames: the pieces a person owns, whether or not they are on the wall. Pure helpers over
 * `WallDoc.unplaced` / `unplacedOrder`; the store actions that move a piece between the wall
 * and My frames build on them.
 */
import { sx } from '@salon/geometry';
import { itemList } from './items';
import type { FrameItem, GalleryItem, WallDoc } from './types';

/** One owned piece, and whether it is on the wall. */
export interface OwnedPiece {
  readonly item: GalleryItem;
  readonly placed: boolean;
}

/**
 * Every owned piece once: those on the wall first, in `itemOrder` (which lists the members of
 * groups and the pieces on shelves individually, so each is its own entry), then those not on
 * the wall, in `unplacedOrder`.
 */
export function ownedPieces(doc: WallDoc): OwnedPiece[] {
  const placed = itemList(doc)
    .filter((item) => item.owned === true)
    .map((item): OwnedPiece => ({ item, placed: true }));
  const unplaced: OwnedPiece[] = [];
  for (const id of doc.unplacedOrder) {
    const item = Object.hasOwn(doc.unplaced, id) ? doc.unplaced[id] : undefined;
    if (item !== undefined) unplaced.push({ item, placed: false });
  }
  return [...placed, ...unplaced];
}

/** The frames among the owned pieces that are not on the wall, in `unplacedOrder`: the ones a fill may use. */
export function unplacedFrames(doc: WallDoc): FrameItem[] {
  return ownedPieces(doc).flatMap(({ item, placed }) => (!placed && item.type === 'frame' ? [item] : []));
}

/**
 * The undo step's name for a removal that only took owned pieces off the wall (they went to
 * My frames, nothing was deleted): `Take down piece`, `Take down 3 pieces`.
 */
export function takeDownLabel(count: number): string {
  return count === 1 ? 'Take down piece' : `Take down ${count} pieces`;
}

/**
 * `item` as My frames keeps it: owned, its rect's size kept with the origin at 0,0, and every
 * link to something on the wall cleared (not locked or mount-fixed, in no group, on no shelf,
 * and a shelf holding nothing). The group's `memberIds`, the shelf's `childIds` that named it,
 * and `doc.positionRefs[id]` are the caller's to update or drop.
 */
export function asUnplaced(item: GalleryItem): GalleryItem {
  const next: GalleryItem = {
    ...item,
    owned: true,
    rect: { ...item.rect, x: sx(0), y: sx(0) },
    locked: false,
    mountFixed: false,
    groupId: null,
    parentId: null,
  };
  if (next.type === 'shelf') next.childIds = [];
  return next;
}
