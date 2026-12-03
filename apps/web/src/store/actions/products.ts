/**
 * Changes to the retailer product a frame is. Like the other actions, each is one commit and
 * so one undo step. This file imports no catalogue code (only the shape of an entry), so the
 * store stays free of it.
 */
import { contentSize } from '../../doc/framing';
import { itemName } from '../../doc/items';
import { printSizeOf, productRefOf, sameSize, swapLabel, turnedMat } from '../../doc/productEdit';
import type { CatalogEntry } from '../../doc/catalog';
import type { ItemId } from '../../doc/types';
import type { DocStore } from '../docStore';

/**
 * Makes a frame another product of the same outside size (turned or not): it takes the
 * product's moulding, colour and mat (turned to the way this frame was made, so the same
 * opening shows) and its product reference, and keeps everything else about the piece: where
 * it is and how big, its turn, its label, its lock and whether it is owned, and its group,
 * shelf and place in the stacking order. One undo step, `Swap Frame 3 for Abel Black Picture
 * Frame` (`swapLabel`: with the finish when the product is the same name in another).
 *
 * False, with nothing committed, when the piece is not a frame, is not that size, or already
 * is that product.
 */
export function swapProduct(store: DocStore, id: ItemId, entry: CatalogEntry): boolean {
  const current = store.getState().doc.items[id];
  if (current === undefined || current.type !== 'frame') return false;
  if (!sameSize(entry.item.rect, current.rect) || current.productRef?.id === entry.id) return false;
  const listed = entry.item;
  // The mat's widths are those of the frame as made: if the entry is listed the other way up from how this one was made, they turn.
  const made = contentSize(current.rect, current.rotation);
  const turned = listed.rect.w !== made.w && listed.rect.w !== listed.rect.h;
  const mat = turned ? turnedMat(listed.rect, listed.frameWidth, listed.mat) : listed.mat;
  const ref = productRefOf(entry);
  store.getState().commit(swapLabel(itemName(current), current.productRef, ref), (draft) => {
    const item = draft.items[id];
    if (item === undefined || item.type !== 'frame') return;
    item.frameWidth = listed.frameWidth;
    item.frameColor = listed.frameColor;
    item.mat = mat === null ? null : { ...mat };
    item.productRef = ref;
    // A frame that says what it is for keeps saying it, with the new product's print.
    const print = item.holds === undefined ? undefined : printSizeOf(entry);
    if (print === undefined) delete item.printSize;
    else item.printSize = print;
  });
  return true;
}
