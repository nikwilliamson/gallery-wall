/**
 * Edits to gallery items. Each function is one `commit`, so one undo step. They do not
 * validate sizes or colours (the fields that call them do), but they do keep the doc's
 * cross-references intact and honour `locked`.
 */
import { sx } from '@salon/geometry';
import { castDraft, current, isDraft, type Draft } from 'immer';
import { bulkUpdate, type BulkChange, type BulkResult } from '../../doc/bulk';
import { contentSize, sizePresetFor, type Orientation } from '../../doc/framing';
import { isEffectivelyLocked, selectionLeaves, withEffectiveLocks } from '../../doc/groups';
import { defaultItemRect, itemName } from '../../doc/items';
import { createPiece, libraryPiece, pieceSize, type LibraryPiece } from '../../doc/library';
import { asUnplaced, takeDownLabel } from '../../doc/myFrames';
import { OBJECT_SHAPES } from '../../doc/objects';
import { scannedPieces, type ScannedFrame } from '../../doc/scanImport';
import { addingProblem, clampPosition, MAX_DIAGONAL_INCHES, rectWithinLimits } from '../../doc/limits';
import { detachesProduct, turnedMat } from '../../doc/productEdit';
import { settleShelves, withItemRect } from '../../doc/shelves';
import { clampTvUtility, diagonalFromOuter } from '../../doc/tv';
import type {
  CanvasItem,
  GalleryItem,
  GroupId,
  HangPoint,
  ItemId,
  ItemType,
  MatSpec,
  MirrorItem,
  ObjectItem,
  Pt,
  Rect,
  Sx,
  TvItem,
  WallDoc,
} from '../../doc/types';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { editItems } from './commitDoc';
import { prunePositionRef } from './position';

/**
 * Appends the item to the front of the z-order. Does nothing if its id is already in use,
 * or if the wall already holds as many pieces as a wall may (`doc/limits.ts`): false then.
 * A piece that is added sitting on a shelf (dropped there from the library) is that
 * shelf's from the start: the shelf rule is applied in the same commit.
 */
export function addItem(store: DocStore, item: GalleryItem): boolean {
  const { doc } = store.getState();
  if (doc.items[item.id] !== undefined || addingProblem(doc, { items: 1 }) !== null) return false;
  store.getState().commit(`Add ${itemName(item)}`, (draft) => {
    draft.items[item.id] = castDraft(item);
    draft.itemOrder.push(item.id);
    editItems(draft, settleShelves);
  });
  return true;
}

/**
 * Adds several ready-made items at once, front of the z-order, in the order given: one undo
 * step under `label`. Ids already in use are skipped. The shelf rule is applied in the same
 * commit. Returns the ids that were added. All or nothing against the piece limit: when
 * they would not all fit, none is added (the caller says why: `addingProblem`).
 */
export function addItems(store: DocStore, items: readonly GalleryItem[], label: string): ItemId[] {
  const { doc } = store.getState();
  const fresh = items.filter((item, i) => doc.items[item.id] === undefined && items.findIndex((other) => other.id === item.id) === i);
  if (fresh.length === 0 || addingProblem(doc, { items: fresh.length }) !== null) return [];
  store.getState().commit(label, (draft) => {
    for (const item of fresh) {
      draft.items[item.id] = castDraft(item);
      draft.itemOrder.push(item.id);
    }
    editItems(draft, settleShelves);
  });
  return fresh.map((item) => item.id);
}

/** What every item type can have changed. */
interface SharedChange {
  label?: string;
  /** Position and size. Refused while the item is locked. */
  rect?: Rect;
  depth?: Sx | null;
}

export interface FrameChange extends SharedChange {
  frameWidth?: Sx;
  frameColor?: string;
  mat?: MatSpec | null;
  /** Left out, it follows the size: set when a resize lands on a standard size, cleared when it leaves one. */
  sizePreset?: string | null;
  /** Null takes the photo off the frame. */
  photo?: string | null;
}

export interface CanvasChange extends SharedChange {
  floater?: CanvasItem['floater'];
}

export interface MirrorChange extends SharedChange {
  shape?: MirrorItem['shape'];
  frameWidth?: Sx;
  frameColor?: string;
}

export interface TvChange extends SharedChange {
  /** Left out, it follows the size: a TV resized by a handle or a typed width reads its diagonal off its screen. */
  diagonalInches?: number;
  bezel?: Sx;
  mount?: TvItem['mount'];
  utility?: TvItem['utility'];
}

export interface ShelfChange extends SharedChange {
  /** The gap between the pieces on the shelf. */
  childGap?: Sx;
  /** The shelf's brackets (`doc/shelves.ts`): the only hang points v1 stores. */
  hangPoints?: HangPoint[];
}

export interface ObjectChange extends SharedChange {
  shape?: ObjectItem['shape'];
  cornerRadius?: ObjectItem['cornerRadius'];
  points?: ObjectItem['points'];
}

/** The patch each item type accepts. */
export interface ItemChangeByType {
  frame: FrameChange;
  canvas: CanvasChange;
  mirror: MirrorChange;
  tv: TvChange;
  shelf: ShelfChange;
  object: ObjectChange;
}

/**
 * A patch for an item whose type the caller may not know. Fields the item's type does not
 * have are ignored (a canvas has no `mat`, a frame has no `floater`).
 */
export type ItemChange = FrameChange & CanvasChange & Omit<MirrorChange, 'shape'> & TvChange & ShelfChange & Omit<ObjectChange, 'shape'> & { shape?: MirrorItem['shape'] | ObjectItem['shape'] };

const SHARED = ['label', 'rect', 'depth'] as const;

const FIELDS = {
  frame: [...SHARED, 'frameWidth', 'frameColor', 'mat', 'sizePreset', 'photo'],
  canvas: [...SHARED, 'floater'],
  mirror: [...SHARED, 'shape', 'frameWidth', 'frameColor'],
  tv: [...SHARED, 'diagonalInches', 'bezel', 'mount', 'utility'],
  shelf: [...SHARED, 'childGap', 'hangPoints'],
  object: [...SHARED, 'shape', 'cornerRadius', 'points'],
} as const satisfies { [T in ItemType]: ReadonlyArray<keyof ItemChangeByType[T]> };

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

function describeChange(applied: ItemChange, current: GalleryItem): string {
  const keys = Object.keys(applied);
  if (keys.length === 1 && applied.label !== undefined) return 'Rename';
  const { rect } = applied;
  // A preset and a diagonal name the size, and a TV's marker only follows it: still a move or a resize.
  if (rect !== undefined && keys.every((k) => k === 'rect' || k === 'sizePreset' || k === 'diagonalInches' || k === 'utility')) {
    return rect.w === current.rect.w && rect.h === current.rect.h ? 'Move' : 'Resize';
  }
  return 'Change';
}

/**
 * What else changes on a TV when its outline or bezel does. Its diagonal is that of the
 * screen the bezel leaves, unless the caller set one (a typed diagonal is kept as typed).
 * What is marked behind it stays behind it: a marker the new outline no longer covers moves
 * the least that brings it back inside.
 */
function tvFollowUp(current: TvItem, applied: ItemChange, change: ItemChange): TvChange {
  const rect = applied.rect ?? current.rect;
  const bezel = applied.bezel ?? current.bezel;
  if (rect.w === current.rect.w && rect.h === current.rect.h && bezel === current.bezel) return {};
  const more: TvChange = {};
  if (change.diagonalInches === undefined) {
    const diagonal = diagonalFromOuter(rect.w, rect.h, bezel);
    if (diagonal !== current.diagonalInches) more.diagonalInches = diagonal;
  }
  const utility = applied.utility !== undefined ? applied.utility : current.utility;
  if (utility !== null) {
    const kept = clampTvUtility(utility, rect);
    if (kept !== utility) more.utility = kept;
  }
  return more;
}

/**
 * Whether giving the item this rect leaves it, and everything that goes with it (a shelf
 * carries what stands on it), at a size and place a saved wall may hold (`doc/limits.ts`).
 */
function holdable(doc: WallDoc, id: ItemId, rect: Rect): boolean {
  if (!rectWithinLimits(rect)) return false;
  const was: Readonly<Record<string, GalleryItem>> = doc.items;
  return Object.values(withItemRect(doc, id, rect).items).every((item) => was[item.id] === item || rectWithinLimits(item.rect));
}

/**
 * Changes one item. Only the fields its type has are applied, and only those that differ.
 * A locked item keeps its position and size (LOCK-1), and so does an item in a locked
 * group (LOCK-2): `rect` is dropped, and the rest of the change (colours, mat, label)
 * still goes through. So does a piece on a locked shelf.
 *
 * A new `rect` goes through the shelf rule (`withItemRect`) in the same commit: a shelf
 * takes its pieces with it and keeps its brackets in proportion, a piece typed onto a
 * shelf is adopted, and one typed off it is released.
 */
export function updateItem(store: DocStore, id: ItemId, change: ItemChange): void {
  const { doc } = store.getState();
  const current = doc.items[id];
  if (current === undefined) return;
  const pinned = isEffectivelyLocked(doc, id);

  const fields: ReadonlyArray<keyof ItemChange> = FIELDS[current.type];
  const applied: ItemChange = {};
  for (const field of fields) {
    const value = change[field];
    if (value === undefined) continue;
    if (field === 'rect' && pinned) continue;
    // A size or position no saved wall may hold (`doc/limits.ts`) is not taken; the fields and the gestures stop short of it.
    if (field === 'rect' && !holdable(doc, id, change.rect ?? current.rect)) continue;
    if (same(value, Reflect.get(current, field))) continue;
    Object.assign(applied, { [field]: value });
  }

  // A frame's preset names its size, so it follows a resize unless the caller set it.
  const { rect } = applied;
  if (current.type === 'frame' && rect !== undefined && change.sizePreset === undefined) {
    const preset = sizePresetFor(rect.w, rect.h);
    if (preset !== current.sizePreset) applied.sizePreset = preset;
  }
  if (current.type === 'tv') Object.assign(applied, tvFollowUp(current, applied, change));
  // A TV whose screen would come to more than the schema's diagonal stays as it is.
  if ((applied.diagonalInches ?? 0) > MAX_DIAGONAL_INCHES) return;
  if (Object.keys(applied).length === 0) return;

  const { rect: nextRect, ...rest } = applied;
  // A shape only goes onto a piece that has that shape (a mirror's are not an object's).
  if (rest.shape !== undefined && !shapeFits(current, rest.shape)) delete rest.shape;
  if (nextRect === undefined && Object.keys(rest).length === 0) return;
  // A hand edit that makes a product frame something else (its size, moulding, colour or mat) ends its link to the product, in the same step.
  const detach = current.type === 'frame' && current.productRef !== undefined && detachesProduct(current, applied);
  // Width and height swapped is no edit to the product, but it turns the frame: the mat turns with it (what was top and bottom is now the sides), as for a product frame placed the other way up.
  if (current.type === 'frame' && current.productRef !== undefined && !detach && nextRect !== undefined && rest.mat === undefined && nextRect.w === current.rect.h && nextRect.h === current.rect.w && nextRect.w !== nextRect.h) {
    const mat = turnedMat(contentSize(current.rect, current.rotation), current.frameWidth, current.mat);
    if (!same(mat, current.mat)) rest.mat = mat;
  }
  store.getState().commit(`${describeChange(applied, current)} ${itemName(current)}`, (draft) => {
    const item = draft.items[id];
    if (item === undefined) return;
    Object.assign(item, rest);
    if (detach && item.type === 'frame') {
      delete item.productRef;
      // The print was the product's; the frame's own opening says it from here on.
      delete item.printSize;
    }
    if (nextRect !== undefined) editItems(draft, (now) => withItemRect(now, id, nextRect));
  });
}

const MIRROR_SHAPES: readonly string[] = ['rect', 'round', 'oval'] satisfies ReadonlyArray<MirrorItem['shape']>;
/** Every object shape: the list in `doc/objects`, so a new shape is never dropped here. */
const OBJECT_SHAPE_LIST: readonly string[] = OBJECT_SHAPES;

function shapeFits(item: GalleryItem, shape: string): boolean {
  if (item.type === 'mirror') return MIRROR_SHAPES.includes(shape);
  return item.type === 'object' && OBJECT_SHAPE_LIST.includes(shape);
}

/**
 * Sets one field on every piece named by `ids` that has it (SEL-4, FRAME-3), as one undo
 * step: "Set frame colour on 5 pieces". A group id stands for every piece in the group.
 * Locked pieces, and pieces in a locked group, take style edits like any other (LOCK-1).
 * All or nothing: when the value would leave any piece invalid, nothing is committed and
 * the result carries the message to show. A change that alters nothing is fine and is not
 * an undo step.
 */
export function bulkEdit(store: DocStore, ids: readonly string[], change: BulkChange): BulkResult {
  const { doc } = store.getState();
  const result = bulkUpdate(withEffectiveLocks(doc, selectionLeaves(doc, ids)), change);
  if (!result.ok || result.updates.length === 0) return result;
  store.getState().commit(result.label, (draft) => {
    for (const { id, patch } of result.updates) {
      const item = draft.items[id];
      if (item === undefined) continue;
      // The same rule as a hand edit: a frame whose moulding, colour or mat changes is no longer its product.
      const before = doc.items[id];
      if (item.type === 'frame' && before?.type === 'frame' && before.productRef !== undefined && detachesProduct(before, patch)) {
        delete item.productRef;
        delete item.printSize;
      }
      Object.assign(item, patch);
    }
  });
  return result;
}

/**
 * "I have this" on every piece named by `ids`, as one undo step: "Mark 3 pieces as
 * owned", "Mark Frame 2 as not owned". A group id stands for every piece in the group; a
 * shelf is only the shelf, and what sits on it keeps its own answer. It is not a position
 * or a size, so locked pieces take it like any other (LOCK-1). Pieces that already have
 * the value are left alone, and when that is all of them there is no undo step.
 */
export function setOwned(store: DocStore, ids: readonly string[], owned: boolean): void {
  const { doc } = store.getState();
  const changing = selectionLeaves(doc, ids).filter((item) => (item.owned === true) !== owned);
  const only = changing.length === 1 ? changing[0] : undefined;
  if (changing.length === 0) return;
  const what = only !== undefined ? itemName(only) : `${changing.length} pieces`;
  store.getState().commit(`Mark ${what} as ${owned ? 'yours' : 'not yours'}`, (draft) => {
    for (const { id } of changing) {
      const item = draft.items[id];
      if (item === undefined) continue;
      // Not owned is stored as no field at all, the way a piece starts out.
      if (owned) item.owned = true;
      else delete item.owned;
    }
  });
}

/**
 * Moves the item so its left/bottom corner is at `to`. Nothing on the wall blocks it (A-7).
 * A locked item does not move, nor one in a locked group or on a locked shelf, nor is
 * anything moved further from the wall than a saved wall may hold it; a move that changes
 * nothing is not an undo step. A shelf takes its pieces along, and the shelf
 * rule is applied in the same commit.
 */
export function moveItem(store: DocStore, id: ItemId, to: Pt): void {
  const { doc } = store.getState();
  const current = doc.items[id];
  if (current === undefined || isEffectivelyLocked(doc, id) || !holdable(doc, id, { ...current.rect, x: to.x, y: to.y })) return;
  if (current.rect.x === to.x && current.rect.y === to.y) return;
  store.getState().commit(`Move ${itemName(current)}`, (draft) => {
    editItems(draft, (now) => withItemRect(now, id, { ...current.rect, x: to.x, y: to.y }));
  });
}

/**
 * Takes `memberId` out of the group that lists it. A group is two things or more (m13), so
 * what is left decides what happens to the group:
 *  - one member: the group is dissolved. The survivor, a piece or a nested group, takes
 *    the group's place in the group around it (or on the wall); it does not move, and the
 *    z-order is untouched. A locked group's lock passes to the survivor, so removing one
 *    piece never sets another free to move.
 *  - none (a one-member group, which only an import can hold): the group goes, and leaves
 *    the group around it in turn.
 * Either way the group's position reference goes with it. A group that already had just
 * one member and loses a different id is not touched: nothing was removed from it.
 */
function leaveGroup(draft: Draft<WallDoc>, groupId: GroupId, memberId: ItemId | GroupId): void {
  const group = draft.groups[groupId];
  if (group === undefined || !group.memberIds.includes(memberId)) return;
  group.memberIds = group.memberIds.filter((m) => m !== memberId);
  if (group.memberIds.length > 1) return;
  const parentId = group.parentGroupId;
  const [survivorId] = group.memberIds;
  delete draft.groups[groupId];
  prunePositionRef(draft, groupId);
  if (survivorId === undefined) {
    if (parentId !== null) leaveGroup(draft, parentId, groupId);
    return;
  }
  const item = draft.items[survivorId as ItemId];
  const nested = draft.groups[survivorId as GroupId];
  if (item !== undefined) {
    item.groupId = parentId;
    if (group.locked) item.locked = true;
  } else if (nested !== undefined) {
    nested.parentGroupId = parentId;
    if (group.locked) nested.locked = true;
  }
  const parent = parentId === null ? undefined : draft.groups[parentId];
  if (parent !== undefined) parent.memberIds = parent.memberIds.map((m) => (m === groupId ? survivorId : m));
}

/** How `removeItemFromDraft` treats an owned piece. */
export interface RemoveOptions {
  /**
   * Deletes the piece for good even when it is owned, instead of keeping it in My frames
   * (`deleteOwned`).
   */
  readonly forGood?: boolean;
}

/**
 * Takes the item off the wall in a draft, along with everything that refers to it: its place in the
 * z-order, its group membership (a group left with one member is dissolved), its place on a shelf,
 * any hang-guide override and its position reference. Removing a shelf leaves what was on
 * it on the wall, and then the shelf rule is applied (m12): a piece that another shelf
 * also holds (two shelves end to end under it) becomes that shelf's, in the same commit.
 * Doing it here covers every remove: the inspector's, Delete, a group's and a fill's.
 *
 * An owned piece is not destroyed: it goes to My frames (`unplaceIntoDraft`), unless
 * `options.forGood` says otherwise. A shelf follows the same rule for itself; what stood on
 * it, owned or not, stays on the wall, as above.
 */
export function removeItemFromDraft(draft: Draft<WallDoc>, id: ItemId, options: RemoveOptions = {}): void {
  const item = draft.items[id];
  if (item === undefined) return;
  takeOffWall(draft, id, item.owned === true && options.forGood !== true ? 'unplace' : 'delete');
}

/**
 * Moves one owned piece from the wall to My frames (`doc.unplaced`, at the end of
 * `unplacedOrder`) in a draft, as `asUnplaced` keeps it, cleaning every link to it exactly as
 * `removeItemFromDraft` does when it deletes a piece. What stood on a shelf stays on the
 * wall. Does nothing for a piece that is not on the wall or not owned (a piece off the wall
 * must be owned).
 */
export function unplaceIntoDraft(draft: Draft<WallDoc>, id: ItemId): void {
  if (draft.items[id]?.owned !== true) return;
  takeOffWall(draft, id, 'unplace');
}

/** The one way a piece leaves `items`: deleted, or kept in My frames. Everything else is the same. */
function takeOffWall(draft: Draft<WallDoc>, id: ItemId, to: 'delete' | 'unplace'): void {
  const item = draft.items[id];
  if (item === undefined) return;

  if (item.groupId !== null) leaveGroup(draft, item.groupId, id);
  // Defensive: a group that lists the item without the item pointing back at it.
  for (const group of Object.values(draft.groups)) {
    if (group.memberIds.includes(id)) leaveGroup(draft, group.id, id);
  }
  for (const other of Object.values(draft.items)) {
    if (other.type === 'shelf' && other.childIds.includes(id)) {
      other.childIds = other.childIds.filter((child) => child !== id);
    }
    if (other.parentId === id) other.parentId = null;
  }

  const wasShelf = item.type === 'shelf';
  // Read before it goes; `asUnplaced` clears its own links (group, shelf, lock) for My frames.
  const gone: GalleryItem = isDraft(item) ? current(item) : item;
  delete draft.items[id];
  draft.itemOrder = draft.itemOrder.filter((other) => other !== id);
  delete draft.hangGuide.overrides[id];
  prunePositionRef(draft, id);
  if (to === 'unplace') {
    draft.unplaced[id] = castDraft(asUnplaced(gone));
    if (!draft.unplacedOrder.includes(id)) draft.unplacedOrder.push(id);
  }
  // Only a shelf going changes who sits on what.
  if (wasShelf) editItems(draft, settleShelves);
}

/**
 * Removes the item and everything that refers to it, in one step. This is the inspector's
 * Remove button, and it works on a locked item too: a lock pins position and size, and
 * guards against the Delete key (see `deleteSelection`), not against a deliberate removal.
 * An owned piece goes to My frames rather than being deleted (`removeItemFromDraft`); the
 * undo step then says "Take down piece".
 */
export function removeItem(store: DocStore, id: ItemId): void {
  const piece = store.getState().doc.items[id];
  if (piece === undefined) return;
  store.getState().commit(piece.owned === true ? takeDownLabel(1) : `Remove ${itemName(piece)}`, (draft) => removeItemFromDraft(draft, id));
}

/**
 * Makes an item for the wall as it stands, adds it and selects it. On a wall that is full
 * nothing is added, the selection stays, and the canvas says why (`uiStore.notice`): null then.
 */
function addAndSelect(store: DocStore, ui: UiStore, make: (doc: WallDoc) => GalleryItem): ItemId | null {
  const { doc } = store.getState();
  const full = addingProblem(doc, { items: 1 });
  if (full !== null) {
    ui.getState().setNotice(full);
    return null;
  }
  const item = make(doc);
  if (!addItem(store, item)) return null;
  ui.getState().setSelection([item.id]);
  return item.id;
}

/** The piece itself, or the library's piece with that id (null for an id it does not have). */
const pieceOf = (piece: LibraryPiece | string): LibraryPiece | null => (typeof piece === 'string' ? libraryPiece(piece) : piece);

/**
 * Adds a library piece at its default position (on the centerline, clear of fixtures and
 * of a piece already there) and selects it. `piece` is the piece (a product's size from the
 * picker) or the id of one of `LIBRARY_PIECES`. Returns the new item's id, or null for an
 * unknown id or a wall that is full.
 */
export function addLibraryPiece(store: DocStore, ui: UiStore, piece: LibraryPiece | string, orientation: Orientation): ItemId | null {
  const found = pieceOf(piece);
  if (found === null) return null;
  return addAndSelect(store, ui, (doc) => {
    const size = pieceSize(found, orientation);
    const at = defaultItemRect(doc, size.w, size.h);
    return createPiece(doc, found, orientation, { x: at.x, y: at.y });
  });
}

/**
 * Adds the frames from a Frame Scanner file to the open wall, as pieces already owned, in
 * free spots, and selects them: one undo step. Returns how many were added, or why none
 * was (the wall would hold too many pieces).
 */
export function addScannedFrames(store: DocStore, ui: UiStore, frames: readonly ScannedFrame[]): { ok: true; added: number } | { ok: false; error: string } {
  const { doc } = store.getState();
  const full = addingProblem(doc, { items: frames.length });
  if (full !== null) return { ok: false, error: full };
  const ids = addItems(store, scannedPieces(doc, frames), frames.length === 1 ? 'Import scanned frame' : `Import ${frames.length} scanned frames`);
  ui.getState().setSelection(ids);
  return { ok: true, added: ids.length };
}

/**
 * Adds a library piece (or the library's piece with that id) with its left/bottom corner at
 * `corner` (where a drag from the library dropped it) and selects it: one undo step. A
 * corner beyond the position limit is brought back to it. Null for an unknown id or a wall
 * that is full.
 */
export function placeLibraryPiece(
  store: DocStore,
  ui: UiStore,
  piece: LibraryPiece | string,
  orientation: Orientation,
  corner: Pt,
): ItemId | null {
  const found = pieceOf(piece);
  if (found === null) return null;
  const at: Pt = { x: sx(clampPosition(corner.x)), y: sx(clampPosition(corner.y)) };
  return addAndSelect(store, ui, (doc) => createPiece(doc, found, orientation, at));
}
