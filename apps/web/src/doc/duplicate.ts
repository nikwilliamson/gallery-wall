/** Copying gallery items (SEL-6). Pure: the doc goes in, a new doc and the copies' ids come out. */
import { sx } from '@salon/geometry';
import { newItemId, type IdGenerator } from './ids';
import { nextItemLabel } from './items';
import type { GalleryItem, ItemId, WallDoc } from './types';

export interface Duplication {
  /** The doc with the copies added. The doc passed in is not changed. */
  readonly doc: WallDoc;
  /** The copies' ids, back to front: `copies[i]` is the copy of the i-th original in z-order. */
  readonly copies: readonly ItemId[];
}

/** How far a copy sits from its original, in wall units (+y up). */
export interface Offset {
  readonly x: number;
  readonly y: number;
}

/**
 * One copy of `item`: a new id, the next free numbered label for its type, and the same
 * size and style, moved by `offset`. A copy is a new piece that is not on the wall yet, so
 * it is unlocked and not fixed-mount whatever its original was. It starts outside any
 * group and off any shelf, and a copied shelf starts empty.
 */
function copyOf(doc: WallDoc, item: GalleryItem, offset: Offset, id: ItemId): GalleryItem {
  const copy: GalleryItem = {
    ...structuredClone(item),
    id,
    label: nextItemLabel(doc, item.type),
    rect: { ...item.rect, x: sx(item.rect.x + offset.x), y: sx(item.rect.y + offset.y) },
    locked: false,
    mountFixed: false,
    groupId: null,
    parentId: null,
  };
  if (copy.type === 'shelf') copy.childIds = [];
  return copy;
}

/**
 * Duplicates the items named by `ids`, each copy `offset` away from its original and
 * directly above it in the z-order, and measured the way its original is (`positionRefs`). Ids that are not items (fixtures, stale ids) and
 * repeats are skipped. Copies are made back to front, so their labels number that way.
 */
export function duplicateItems(doc: WallDoc, ids: readonly string[], offset: Offset, idGen?: IdGenerator): Duplication {
  const wanted = new Set<string>(ids);
  const originals = doc.itemOrder.filter((id) => wanted.has(id) && doc.items[id] !== undefined);
  // An item that is somehow missing from the z-order is still copied, at the front.
  for (const id of wanted) {
    const item = doc.items[id as ItemId];
    if (item !== undefined && !originals.includes(item.id)) originals.push(item.id);
  }

  let next: WallDoc = doc;
  const copies: ItemId[] = [];
  for (const originalId of originals) {
    const original = next.items[originalId];
    if (original === undefined) continue;
    const copy = copyOf(next, original, offset, newItemId(idGen));
    const at = next.itemOrder.indexOf(originalId);
    const order = [...next.itemOrder];
    order.splice(at === -1 ? order.length : at + 1, 0, copy.id);
    next = { ...next, items: { ...next.items, [copy.id]: copy }, itemOrder: order };
    // The copy is measured the way its original is.
    const ref = next.positionRefs !== undefined && Object.hasOwn(next.positionRefs, originalId) ? next.positionRefs[originalId] : undefined;
    if (ref !== undefined) next = { ...next, positionRefs: { ...next.positionRefs, [copy.id]: { ...ref } } };
    copies.push(copy.id);
  }
  return { doc: next, copies };
}
