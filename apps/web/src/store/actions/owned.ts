/**
 * My frames: moving an owned piece between the wall and the list of pieces kept off it
 * (`doc.unplaced`, `doc/myFrames.ts`), and deleting one for good. Each is one `commit`, so one
 * undo step. Taking an owned piece off the wall is not here: every removal does it
 * (`removeItemFromDraft` in `./items`), and `unplaceIntoDraft` is the draft-level step.
 */
import { castDraft } from 'immer';
import { sx } from '@salon/geometry';
import { newItemId } from '../../doc/ids';
import { addingProblem, clampPosition } from '../../doc/limits';
import { asUnplaced } from '../../doc/myFrames';
import { lastOwnedId, nextSpot } from '../../doc/placeBeside';
import { settleShelves } from '../../doc/shelves';
import type { GalleryItem, ItemId, Pt } from '../../doc/types';
import { liveEnteredGroup, liveSelection } from '../../interaction/selection';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { editItems } from './commitDoc';
import { removeItemFromDraft } from './items';

export { unplaceIntoDraft } from './items';

/** Said when a piece is to be placed from My frames but is no longer there (deleted, or placed already). */
const NOT_IN_MY_FRAMES = 'That piece is not in My frames any more.';

/**
 * Puts a piece from My frames on the wall with its left/bottom corner at `at` (where a drag
 * dropped it, as for `placeLibraryPiece`), held within the position limit, at the front of the
 * z-order, and selects it: one undo step, "Place piece". It arrives on its own (`asUnplaced`:
 * in no group, on no shelf, not locked), whatever a saved file left on it. The shelf rule is
 * applied in the same commit, as for a piece added from the library. It stays owned. The wall's piece count does not change
 * (pieces off the wall count towards it), so no limit can refuse it. False, with nothing
 * changed and the canvas saying why, when `id` is not in My frames.
 */
export function placeUnplaced(store: DocStore, ui: UiStore, id: ItemId, at: Pt): boolean {
  const { doc } = store.getState();
  const kept = Object.hasOwn(doc.unplaced, id) ? doc.unplaced[id] : undefined;
  if (kept === undefined) {
    ui.getState().setNotice(NOT_IN_MY_FRAMES);
    return false;
  }
  const loose = asUnplaced(kept);
  const placed: GalleryItem = { ...loose, rect: { ...loose.rect, x: sx(clampPosition(at.x)), y: sx(clampPosition(at.y)) } };
  store.getState().commit('Place piece', (draft) => {
    delete draft.unplaced[id];
    draft.unplacedOrder = draft.unplacedOrder.filter((other) => other !== id);
    draft.items[id] = castDraft(placed);
    draft.itemOrder.push(id);
    editItems(draft, settleShelves);
  });
  ui.getState().setSelection([id]);
  return true;
}

/**
 * Adds pieces the person owns, each beside the one added before it (`nextSpot`, no layout
 * engine; nothing on the wall moves), and selects them: one undo step, `label`. The first
 * goes beside the last owned piece on the wall (or at the start of the wall when there is
 * none). Each item's size is kept and its position replaced; each is stored owned (in no group,
 * on no shelf, not locked, and a shelf with nothing on it, whatever it came with) and goes to
 * the front of the z-order, as a piece added from the library does. An id already in the doc
 * (on the wall or in My frames) or repeated in `items` is given a fresh one. All or nothing
 * against the piece limit: when they would not all fit, nothing is added, the canvas says why,
 * and the result is empty. Nothing is hidden under another piece: once the wall has no spot
 * for one (`nextSpot` is null), that piece and every later one are kept in My frames, not
 * placed (`asUnplaced`, still owned), in the same commit. Returns the ids added to the wall,
 * in order, with `notPlaced`, how many went to My frames instead.
 */
export function addOwnedPieces(store: DocStore, ui: UiStore, items: readonly GalleryItem[], label: string): AddedPieces {
  const { doc } = store.getState();
  const none = (): AddedPieces => Object.assign([], { notPlaced: 0 });
  if (items.length === 0) return none();
  const full = addingProblem(doc, { items: items.length });
  if (full !== null) {
    ui.getState().setNotice(full);
    return none();
  }
  const taken = (id: ItemId): boolean => doc.items[id] !== undefined || Object.hasOwn(doc.unplaced, id);
  const placed: GalleryItem[] = [];
  const kept: GalleryItem[] = [];
  const used = (id: ItemId): boolean => taken(id) || placed.some((other) => other.id === id) || kept.some((other) => other.id === id);
  let working = doc;
  let after = lastOwnedId(doc);
  for (const item of items) {
    let id = item.id;
    while (used(id)) id = newItemId();
    // Once one piece has no spot, the rest of the batch goes to My frames with it, in order.
    const at = kept.length > 0 ? null : nextSpot(working, { w: item.rect.w, h: item.rect.h }, after);
    if (at === null) {
      kept.push(asUnplaced({ ...item, id }));
      continue;
    }
    // A piece arrives on its own: in no group, on no shelf, not locked, and a shelf holding nothing.
    const next: GalleryItem = { ...item, id, owned: true, rect: { ...item.rect, x: at.x, y: at.y }, groupId: null, parentId: null, locked: false };
    if (next.type === 'shelf') next.childIds = [];
    placed.push(next);
    working = { ...working, items: { ...working.items, [id]: next }, itemOrder: [...working.itemOrder, id] };
    after = id;
  }
  store.getState().commit(label, (draft) => {
    for (const item of placed) {
      draft.items[item.id] = castDraft(item);
      draft.itemOrder.push(item.id);
    }
    for (const item of kept) {
      draft.unplaced[item.id] = castDraft(item);
      draft.unplacedOrder.push(item.id);
    }
    editItems(draft, settleShelves);
  });
  const ids = placed.map((item) => item.id);
  ui.getState().setSelection(ids);
  return Object.assign(ids, { notPlaced: kept.length });
}

/** What `addOwnedPieces` gives back: the ids put on the wall, in order, and how many had no spot and went to My frames. */
export type AddedPieces = ItemId[] & { readonly notPlaced: number };

/**
 * Deletes an owned piece for good, on the wall or off it: one undo step, "Delete piece". A
 * piece on the wall goes the way any removal takes it (its group, shelf and other links
 * cleared, and what stood on a shelf left on the wall), except that it is not kept in My
 * frames. A piece on the wall that is not owned is not one of My frames, and is
 * left alone. The selection and the entered group drop what is gone.
 */
export function deleteOwned(store: DocStore, ui: UiStore, id: ItemId): void {
  const { doc } = store.getState();
  const onWall = doc.items[id];
  const offWall = Object.hasOwn(doc.unplaced, id);
  if (onWall === undefined ? !offWall : onWall.owned !== true) return;
  store.getState().commit('Delete piece', (draft) => {
    if (draft.items[id] !== undefined) {
      removeItemFromDraft(draft, id, { forGood: true });
      return;
    }
    delete draft.unplaced[id];
    draft.unplacedOrder = draft.unplacedOrder.filter((other) => other !== id);
  });
  const after = store.getState().doc;
  const { selection, enteredGroupId } = ui.getState();
  if (liveEnteredGroup(after, enteredGroupId) === null) ui.getState().setEnteredGroup(null);
  ui.getState().setSelection(liveSelection(after, selection).filter((selected) => selected !== id));
}
