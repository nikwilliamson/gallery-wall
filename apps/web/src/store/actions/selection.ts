/**
 * Edits to whatever is selected: move, nudge, lock, duplicate, reorder, delete. Each is
 * one `commit`, so one undo step, however many pieces it touches. Every one of them leaves
 * a locked item where it is (LOCK-1), and the three that could touch a fixture (move, nudge,
 * delete) take the wall setup state and leave fixtures alone outside wall setup
 * (`canEditFixtures` in `interaction/selection.ts`).
 */
import { castDraft } from 'immer';
import { duplicateItems, type Offset } from '../../doc/duplicate';
import { fixtureMovedBy, fixtureOrigin } from '../../doc/fixtures';
import type { IdGenerator } from '../../doc/ids';
import { canRotate, itemName, rotatedItem } from '../../doc/items';
import { bringToFront, moveToLayerRow, sendToBack } from '../../doc/order';
import type { FixtureId, ItemId, WallDoc } from '../../doc/types';
import { boundsOf, limitDelta, moveLimits } from '../../interaction/move';
import { sceneOf } from '../../interaction/scene';
import { liveSelection, movableIds, removableIds, selectAllIds, selectedItems, type WallSetupState } from '../../interaction/selection';
import type { CommitOptions, DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { removeFixtureFromDraft } from './fixtures';
import { removeItemFromDraft } from './items';

/** `Frame 1` for one piece, `3 pieces` for several. */
function describePieces(doc: WallDoc, ids: readonly string[]): string {
  const only = ids.length === 1 ? ids[0] : undefined;
  if (only === undefined) return `${ids.length} pieces`;
  const item = doc.items[only as ItemId];
  return item !== undefined ? itemName(item) : (doc.fixtures[only as FixtureId]?.label ?? '1 piece');
}

/**
 * Moves every piece named by `ids` by `delta` (wall units, +y up), as one undo step.
 * Locked items and unknown ids are left out, and so is every fixture unless `setup` says
 * wall setup is open; a door keeps to the floor. Nothing on the wall blocks a move (A-7).
 * Returns the ids that moved.
 */
export function movePieces(
  store: DocStore,
  ids: readonly string[],
  delta: Offset,
  setup: WallSetupState,
  options: CommitOptions & { verb?: string } = {},
): Array<ItemId | FixtureId> {
  const { doc } = store.getState();
  if (delta.x === 0 && delta.y === 0) return [];
  const moving = movableIds(doc, ids, setup).filter((id) => {
    const fixture = doc.fixtures[id as FixtureId];
    if (fixture === undefined) return true;
    // A door asked to move straight up or down goes nowhere.
    const from = fixtureOrigin(fixture);
    const to = fixtureOrigin(fixtureMovedBy(fixture, delta));
    return from.x !== to.x || from.y !== to.y;
  });
  if (moving.length === 0) return [];
  const { verb = 'Move', ...commitOptions } = options;
  store.getState().commit(
    `${verb} ${describePieces(doc, moving)}`,
    (draft) => {
      for (const id of moving) {
        const item = draft.items[id as ItemId];
        if (item !== undefined) {
          item.rect.x = (item.rect.x + delta.x) as typeof item.rect.x;
          item.rect.y = (item.rect.y + delta.y) as typeof item.rect.y;
          continue;
        }
        const fixture = draft.fixtures[id as FixtureId];
        if (fixture !== undefined) draft.fixtures[id as FixtureId] = fixtureMovedBy(fixture, delta);
      }
    },
    commitOptions,
  );
  return moving;
}

/**
 * Nudges the movable part of the selection by `delta` (SNAP-5). The selection keeps at
 * least 1" of itself on the wall, as a drag does. Presses that follow each other within
 * the store's coalescing window are one undo step. Outside wall setup a selected fixture
 * stays where it is. False when nothing moved.
 */
export function nudgeSelection(store: DocStore, ui: UiStore, delta: Offset, setup: WallSetupState): boolean {
  const { doc } = store.getState();
  const ids = movableIds(doc, ui.getState().selection, setup);
  if (ids.length === 0) return false;
  const scene = sceneOf(doc, setup);
  const movers = scene.pieces.filter((p) => ids.includes(p.id as ItemId | FixtureId));
  const limited = limitDelta(moveLimits(movers, scene.wall), delta);
  const moved = movePieces(store, ids, limited, setup, { verb: 'Nudge', coalesceKey: `nudge:${ids.join(',')}` });
  return moved.length > 0;
}

/** Locks or unlocks the items named by `ids`. Fixtures have no lock and are skipped. */
export function setItemsLocked(store: DocStore, ids: readonly string[], locked: boolean): void {
  const { doc } = store.getState();
  const changing = selectedItems(doc, ids)
    .filter((item) => item.locked !== locked)
    .map((item) => item.id);
  if (changing.length === 0) return;
  store.getState().commit(`${locked ? 'Lock' : 'Unlock'} ${describePieces(doc, changing)}`, (draft) => {
    for (const id of changing) {
      const item = draft.items[id];
      if (item !== undefined) item.locked = locked;
    }
  });
}

/**
 * Cmd/Ctrl+L: locks every selected item, or, when they are all locked already, unlocks
 * them. False when no item is selected.
 */
export function toggleLockSelection(store: DocStore, ui: UiStore): boolean {
  const items = selectedItems(store.getState().doc, ui.getState().selection);
  if (items.length === 0) return false;
  setItemsLocked(
    store,
    items.map((item) => item.id),
    !items.every((item) => item.locked),
  );
  return true;
}

/**
 * Turns every unlocked item named by `ids` a quarter turn about its own centre (ITEM-1):
 * width and height swap, and `rotation` flips between 0 and 90, as one undo step. Locked
 * items, shelves and fixtures are skipped. Returns the ids that turned.
 *
 * Hang hardware: `hangPoints` is always empty in v1, so there is nothing to reset. From
 * v1.1 a rotation must reset them to the type's default and flag the piece "re-measure
 * hardware" (docs/PLAN.md, row A-2).
 */
export function rotatePieces(store: DocStore, ids: readonly string[]): ItemId[] {
  const { doc } = store.getState();
  const turning = selectedItems(doc, ids)
    .filter((item) => !item.locked && canRotate(item))
    .map((item) => item.id);
  if (turning.length === 0) return [];
  store.getState().commit(`Rotate ${describePieces(doc, turning)}`, (draft) => {
    for (const id of turning) {
      const item = draft.items[id];
      if (item === undefined) continue;
      const turned = rotatedItem(item);
      item.rect = turned.rect;
      item.rotation = turned.rotation;
    }
  });
  return turning;
}

/** `R`: rotates the selected items. False when no item is selected. */
export function rotateSelection(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const items = selectedItems(doc, ui.getState().selection);
  if (items.length === 0) return false;
  rotatePieces(
    store,
    items.map((item) => item.id),
  );
  return true;
}

/**
 * "Already on the wall" (A-25). Turning it on also locks the item, in the same step: a
 * piece that is already hung should not be moved by accident. Turning it off leaves the
 * lock as it is.
 */
export function setMountFixed(store: DocStore, id: ItemId, mountFixed: boolean): void {
  const current = store.getState().doc.items[id];
  if (current === undefined || current.mountFixed === mountFixed) return;
  const label = mountFixed ? `Mark ${itemName(current)} as on the wall` : `Mark ${itemName(current)} as not on the wall`;
  store.getState().commit(label, (draft) => {
    const item = draft.items[id];
    if (item === undefined) return;
    item.mountFixed = mountFixed;
    if (mountFixed) item.locked = true;
  });
}

/**
 * Copies the items named by `ids`, `offset` away from their originals (SEL-6): one undo
 * step. The copies become the selection and `offset` becomes the one Cmd/Ctrl+D repeats.
 * Fixtures are not duplicated. Returns the copies' ids, empty when there was nothing to copy.
 */
export function duplicatePieces(
  store: DocStore,
  ui: UiStore,
  ids: readonly string[],
  offset: Offset,
  idGen?: IdGenerator,
): readonly ItemId[] {
  const { doc } = store.getState();
  const { doc: next, copies } = duplicateItems(doc, ids, offset, idGen);
  if (copies.length === 0) return [];
  const originals = selectedItems(doc, ids).map((item) => item.id);
  store.getState().commit(`Duplicate ${describePieces(doc, originals)}`, (draft) => {
    for (const id of copies) {
      const copy = next.items[id];
      if (copy !== undefined) draft.items[id] = castDraft(copy);
      const ref = next.positionRefs?.[id];
      if (ref !== undefined) draft.positionRefs = { ...draft.positionRefs, [id]: { ...ref } };
    }
    draft.itemOrder = [...next.itemOrder];
  });
  ui.getState().setSelection(copies);
  ui.getState().setLastDuplicateOffset(offset);
  return copies;
}

/**
 * Where Cmd/Ctrl+D puts copies the first time: to the right of the originals, the width
 * of what is being copied plus `minGap` away, so the copies sit beside them at the
 * standard gap.
 */
export function defaultDuplicateOffset(doc: WallDoc, ids: readonly string[]): Offset {
  const bounds = boundsOf(selectedItems(doc, ids).map((item) => item.rect));
  return { x: (bounds?.w ?? 0) + doc.constraints.minGap, y: 0 };
}

/**
 * Cmd/Ctrl+D: duplicates the selected items by the last duplicate offset (from an
 * Alt-drag or an earlier Cmd/Ctrl+D), or by `defaultDuplicateOffset` the first time. The
 * copies become the selection, so pressing it again steps on by the same offset.
 */
export function duplicateSelection(store: DocStore, ui: UiStore, idGen?: IdGenerator): readonly ItemId[] {
  const { doc } = store.getState();
  const ids = selectedItems(doc, ui.getState().selection).map((item) => item.id);
  if (ids.length === 0) return [];
  const offset = ui.getState().lastDuplicateOffset ?? defaultDuplicateOffset(doc, ids);
  return duplicatePieces(store, ui, ids, offset, idGen);
}

/**
 * Delete/Backspace: removes every unlocked selected item and, in wall setup only, every
 * selected fixture, as one undo step. A locked item is not deleted by a keystroke, and
 * outside wall setup neither is a fixture: they stay, and stay selected. (The inspector's
 * Remove button is the way to remove a locked item without unlocking it.) False when
 * nothing was removed.
 */
export function deleteSelection(store: DocStore, ui: UiStore, setup: WallSetupState): boolean {
  const { doc } = store.getState();
  const selection = ui.getState().selection;
  const removing = removableIds(doc, selection, setup);
  if (removing.length === 0) return false;
  store.getState().commit(`Remove ${describePieces(doc, removing)}`, (draft) => {
    for (const id of removing) {
      if (draft.items[id as ItemId] !== undefined) removeItemFromDraft(draft, id as ItemId);
      else removeFixtureFromDraft(draft, id as FixtureId);
    }
  });
  ui.getState().setSelection(liveSelection(store.getState().doc, selection));
  return true;
}

function reorder(store: DocStore, label: string, next: (order: readonly ItemId[]) => ItemId[]): boolean {
  const current = store.getState().doc.itemOrder;
  const order = next(current);
  if (order.length === current.length && order.every((id, i) => id === current[i])) return false;
  store.getState().commit(label, (draft) => {
    draft.itemOrder = order;
  });
  return true;
}

/** `]`: brings the selected items to the front, keeping their order among themselves. */
export function bringSelectionToFront(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const ids = selectedItems(doc, ui.getState().selection).map((item) => item.id);
  return ids.length > 0 && reorder(store, `Bring ${describePieces(doc, ids)} to front`, (order) => bringToFront(order, ids));
}

/** `[`: sends the selected items to the back, keeping their order among themselves. */
export function sendSelectionToBack(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const ids = selectedItems(doc, ui.getState().selection).map((item) => item.id);
  return ids.length > 0 && reorder(store, `Send ${describePieces(doc, ids)} to back`, (order) => sendToBack(order, ids));
}

/** A drag in the Layers panel: `id` ends up on row `toRow`, counting from the front. */
export function moveItemToLayerRow(store: DocStore, id: ItemId, toRow: number): boolean {
  const item = store.getState().doc.items[id];
  return item !== undefined && reorder(store, `Reorder ${itemName(item)}`, (order) => moveToLayerRow(order, id, toRow));
}

/** Cmd/Ctrl+A: every unlocked gallery item, and no fixtures (SEL-3). */
export function selectAll(store: DocStore, ui: UiStore): void {
  ui.getState().setSelection(selectAllIds(store.getState().doc));
}
