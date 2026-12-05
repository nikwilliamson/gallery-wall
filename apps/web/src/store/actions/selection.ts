/**
 * Edits to whatever is selected: move, nudge, lock, duplicate, reorder, delete. Each is
 * one `commit`, so one undo step, however many pieces it touches. Every one of them leaves
 * a locked item where it is (LOCK-1), and the three that could touch a fixture (move, nudge,
 * delete) take the wall-edit state and leave fixtures alone outside the wall-features step
 * (`canEditFixtures` in `interaction/selection.ts`).
 *
 * Ids here may name groups as well as items. A group stands for all its pieces and is
 * handled as one unit (GROUP-4): it moves rigidly or, when a lock holds any piece of it,
 * not at all (LOCK-2); it is copied as a group, removed with its members, and reordered
 * as one block.
 *
 * Shelves (A-12): a shelf that moves takes what is on it along, by the same amount and in
 * the same commit, whether or not those pieces are named. A shelf with a locked piece on
 * it does not move at all (`isEffectivelyLocked`). Every move ends by applying the
 * shelf rule, so a piece dropped on a shelf is adopted and one moved off is released in
 * that same undo step. Deleting a shelf leaves what was on it on the wall.
 *
 * Areas: a selected area (always selected alone) is moved, nudged and deleted by the same
 * commands, through `store/actions/areas.ts`; the pieces inside it are never touched. Every
 * other command here (lock, rotate, duplicate, reorder) passes an area by.
 */
import { areaOf, removeArea as areaRemoved } from '../../doc/areas';
import { duplicateItems, type Offset } from '../../doc/duplicate';
import { fixtureMovedBy, fixtureOrigin } from '../../doc/fixtures';
import type { IdGenerator } from '../../doc/ids';
import { groupChain, groupOf, isEffectivelyLocked, moveUnitToRow, piecesName, reorderUnits, selectionLeaves, selectionUnits, unitOf } from '../../doc/groups';
import { canRotate, itemName, rotatedItem } from '../../doc/items';
import { takeDownLabel } from '../../doc/myFrames';
import { growthProblem, positionWithinLimits, rectWithinLimits, TOO_FAR_NOTICE } from '../../doc/limits';
import { carriedIds, withItemsMoved } from '../../doc/shelves';
import type { AreaId, FixtureId, GroupId, ItemId, WallDoc } from '../../doc/types';
import { castDraft } from 'immer';
import { boundsOf, limitDelta, moveLimits } from '../../interaction/move';
import { sceneOf } from '../../interaction/scene';
import { liveSelection, movableIds, removableIds, selectAllIds, selectedAreaIds, selectedItems, type WallEditAccess } from '../../interaction/selection';
import type { CommitOptions, DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { moveAreasBy } from './areas';
import { removeFixtureFromDraft } from './fixtures';
import { commitDoc, editItems, settleDraft } from './commitDoc';
import { removeItemFromDraft } from './items';

/** `Frame 1` for one piece, `Group 1` for exactly one group's pieces, `3 pieces` for several. */
function describePieces(doc: WallDoc, ids: readonly string[]): string {
  const only = ids.length === 1 ? ids[0] : undefined;
  if (only !== undefined) {
    const fixture = doc.fixtures[only as FixtureId];
    if (fixture !== undefined) return fixture.label === '' ? '1 piece' : fixture.label;
    const group = groupOf(doc, only);
    if (group !== undefined) return group.name;
  }
  // Fixtures in the set are counted with the rest.
  return ids.some((id) => doc.fixtures[id as FixtureId] !== undefined) ? `${ids.length} pieces` : piecesName(doc, ids);
}

/**
 * Moves every piece named by `ids` by `delta` (wall units, +y up), as one undo step.
 * Locked items and unknown ids are left out, and so is every fixture unless `setup` says
 * the wall is open for editing; a door keeps to the floor. A group id moves all the group's pieces,
 * or none when a lock holds one of them. A shelf that moves carries its children, each
 * once, however the selection named them. Nothing on the wall blocks a move (A-7). The
 * shelf rule is applied in the same commit. Returns the ids of the items and fixtures
 * that moved.
 *
 * Ids that name areas move those areas instead (`moveAreasBy`), and nothing else: an area
 * is only ever selected, and so dragged, alone.
 */
export function movePieces(
  store: DocStore,
  ids: readonly string[],
  delta: Offset,
  setup: WallEditAccess,
  options: CommitOptions & { verb?: string } = {},
): Array<ItemId | FixtureId | AreaId> {
  const { doc } = store.getState();
  if (delta.x === 0 && delta.y === 0) return [];
  if (ids.some((id) => areaOf(doc, id) !== undefined)) return moveAreasBy(store, ids, delta, options);
  const named = movableIds(doc, ids, setup).filter((id) => {
    const fixture = doc.fixtures[id as FixtureId];
    if (fixture === undefined) return true;
    // A door asked to move straight up or down goes nowhere.
    const from = fixtureOrigin(fixture);
    const to = fixtureOrigin(fixtureMovedBy(fixture, delta));
    return from.x !== to.x || from.y !== to.y;
  });
  if (named.length === 0) return [];
  // What the moving shelves carry goes too. None of it is locked: a locked piece holds its shelf.
  const moving: Array<ItemId | FixtureId> = [...named, ...carriedIds(doc, named)];
  // Nothing goes further from the wall than a saved wall may hold it; a drag and a nudge stop well short.
  const landsInside = (id: string): boolean => {
    const item = doc.items[id as ItemId];
    if (item !== undefined) return positionWithinLimits({ x: item.rect.x + delta.x, y: item.rect.y + delta.y });
    const fixture = doc.fixtures[id as FixtureId];
    return fixture === undefined || positionWithinLimits(fixtureOrigin(fixtureMovedBy(fixture, delta)));
  };
  if (!moving.every(landsInside)) return [];
  const movingItems = moving.filter((id) => doc.items[id as ItemId] !== undefined);
  const { verb = 'Move', ...commitOptions } = options;
  store.getState().commit(
    // Named for what was picked: a shelf's move is "Move Shelf 1", whatever is on it.
    `${verb} ${describePieces(doc, named)}`,
    (draft) => {
      for (const id of moving) {
        const fixture = draft.fixtures[id as FixtureId];
        if (fixture !== undefined) draft.fixtures[id as FixtureId] = castDraft(fixtureMovedBy(fixture, delta));
      }
      // The items go as one pure edit, which ends with the shelf rule.
      editItems(draft, (now) => withItemsMoved(now, movingItems, delta));
    },
    commitOptions,
  );
  return moving;
}

/**
 * Nudges the movable part of the selection by `delta` (SNAP-5). The selection keeps at
 * least 1" of itself on the wall, as a drag does. Presses that follow each other within
 * the store's coalescing window are one undo step. Outside the wall-features step a selected fixture
 * stays where it is. A selected area is nudged the same way, and stays wholly on the
 * wall. False when nothing moved.
 */
export function nudgeSelection(store: DocStore, ui: UiStore, delta: Offset, setup: WallEditAccess): boolean {
  const { doc } = store.getState();
  const areas = selectedAreaIds(doc, ui.getState().selection);
  if (areas.length > 0) return moveAreasBy(store, areas, delta, { verb: 'Nudge', coalesceKey: `nudge:${areas.join(',')}` }).length > 0;
  const ids = movableIds(doc, ui.getState().selection, setup);
  if (ids.length === 0) return false;
  const scene = sceneOf(doc, setup);
  // Only the wall limits a nudge; which pieces go was settled above, locks included.
  const movers = scene.pieces.filter((p) => ids.includes(p.id as ItemId | FixtureId)).map((p) => ({ ...p, locked: false }));
  const limited = limitDelta(moveLimits(movers, scene.wall), delta);
  const moved = movePieces(store, ids, limited, setup, { verb: 'Nudge', coalesceKey: `nudge:${ids.join(',')}` });
  return moved.length > 0;
}

/**
 * Locks or unlocks what `ids` names: an item's own lock, a group's own lock. Fixtures have
 * no lock and are skipped. Locking a group pins every piece in it, in place and relative
 * to each other (LOCK-2); it does not touch the pieces' own locks.
 */
export function setItemsLocked(store: DocStore, ids: readonly string[], locked: boolean): void {
  const { doc } = store.getState();
  const changing = selectionUnitsExact(doc, ids).filter((unit) => unit.locked !== locked);
  if (changing.length === 0) return;
  const only = changing.length === 1 ? changing[0] : undefined;
  const what = only !== undefined ? only.name : `${changing.length} pieces`;
  store.getState().commit(`${locked ? 'Lock' : 'Unlock'} ${what}`, (draft) => {
    for (const unit of changing) {
      const target = unit.kind === 'item' ? draft.items[unit.id] : draft.groups[unit.id];
      if (target !== undefined) target.locked = locked;
    }
  });
}

/** Each id as a unit, including one that sits inside another unit named with it. */
function selectionUnitsExact(doc: WallDoc, ids: readonly string[]) {
  return ids.flatMap((id, i) => {
    const unit = ids.indexOf(id) === i ? unitOf(doc, id) : null;
    return unit === null ? [] : [unit];
  });
}

/**
 * Cmd/Ctrl+L: locks every selected item and group, or, when they are all locked already,
 * unlocks them. False when no item or group is selected.
 */
export function toggleLockSelection(store: DocStore, ui: UiStore): boolean {
  const units = selectionUnits(store.getState().doc, ui.getState().selection);
  if (units.length === 0) return false;
  setItemsLocked(
    store,
    units.map((unit) => unit.id),
    !units.every((unit) => unit.locked),
  );
  return true;
}

/**
 * Turns every unlocked item named by `ids` a quarter turn about its own centre (ITEM-1):
 * width and height swap, and `rotation` flips between 0 and 90, as one undo step. Locked
 * items (their own lock, or a locked group around them), shelves and fixtures are
 * skipped, and so is a group: a group does not rotate. Returns the ids that turned.
 *
 * Hang hardware: `hangPoints` is always empty in v1, so there is nothing to reset. From
 * v1.1 a rotation must reset them to the type's default and flag the piece "re-measure
 * hardware" (docs/PLAN.md, row A-2).
 */
export function rotatePieces(store: DocStore, ids: readonly string[]): ItemId[] {
  const { doc } = store.getState();
  const turning = selectedItems(doc, ids)
    .filter((item) => !isEffectivelyLocked(doc, item.id) && canRotate(item))
    .map((item) => item.id);
  if (turning.length === 0) return [];
  store.getState().commit(`Rotate ${describePieces(doc, turning)}`, (draft) => {
    for (const id of turning) {
      const item = draft.items[id];
      if (item === undefined) continue;
      const turned = rotatedItem(item);
      // A piece on a shelf turns where it stands: its bottom edge stays on the shelf.
      item.rect = item.parentId === null ? turned.rect : { ...turned.rect, y: item.rect.y };
      item.rotation = turned.rotation;
      if (item.type === 'object' && turned.type === 'object') item.points = turned.points === null ? null : turned.points.map(([x, y]) => [x, y] as const);
    }
    settleDraft(draft);
  });
  return turning;
}

/** `R`: rotates the selected items. False when no item or group is selected. A selected group stays as it is. */
export function rotateSelection(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const { selection } = ui.getState();
  if (selectionUnits(doc, selection).length === 0) return false;
  rotatePieces(
    store,
    selectedItems(doc, selection).map((item) => item.id),
  );
  return true;
}

/**
 * "Already hung" (A-25). Turning it on also locks the item, in the same step: a
 * piece that is already hung should not be moved by accident. Turning it off leaves the
 * lock as it is.
 */
export function setMountFixed(store: DocStore, id: ItemId, mountFixed: boolean): void {
  const current = store.getState().doc.items[id];
  if (current === undefined || current.mountFixed === mountFixed) return;
  const label = mountFixed ? `Mark ${itemName(current)} as hung` : `Mark ${itemName(current)} as not hung`;
  store.getState().commit(label, (draft) => {
    const item = draft.items[id];
    if (item === undefined) return;
    item.mountFixed = mountFixed;
    if (mountFixed) {
      item.locked = true;
      // What is already hanging is not something to buy. Taking it down again leaves this as it is.
      item.owned = true;
    }
  });
}

/**
 * Copies what `ids` names, `offset` away from the originals (SEL-6): one undo step. An
 * item's copy joins the group its original is in; a group is copied whole, as a new group
 * (`doc/duplicate.ts`). A copy of something inside a LOCKED group is made outside it: a
 * locked group is never added to. The copies become the selection (a copied group as the
 * group) and `offset` becomes the one Cmd/Ctrl+D repeats; when a copy landed outside the
 * group that is entered, that group is left, so the selection is one the canvas can show.
 * Fixtures are not duplicated. Returns the copied items' ids, empty when there was nothing to copy.
 *
 * When the copies would take the wall past the pieces or groups it may hold, or would land
 * beyond the position limit, none is made and the canvas says why (`uiStore.notice`).
 */
export function duplicatePieces(
  store: DocStore,
  ui: UiStore,
  ids: readonly string[],
  offset: Offset,
  idGen?: IdGenerator,
): readonly ItemId[] {
  const { doc } = store.getState();
  const { doc: next, copies, units } = duplicateItems(doc, ids, offset, idGen);
  if (copies.length === 0) return [];
  // All or nothing: a wall saved over a limit would not open again (`doc/limits.ts`).
  const landed = copies.every((id) => {
    const copy = next.items[id];
    return copy !== undefined && rectWithinLimits(copy.rect);
  });
  const refused = growthProblem(doc, next) ?? (landed ? null : TOO_FAR_NOTICE);
  if (refused !== null) {
    ui.getState().setNotice(refused);
    return [];
  }
  const originals = selectionUnits(doc, ids);
  const only = originals.length === 1 ? originals[0] : undefined;
  commitDoc(store, `Duplicate ${only !== undefined ? only.name : `${originals.length} pieces`}`, next);
  // A copy made outside the entered group (out of a locked one): step out to where the copies are.
  const entered = ui.getState().enteredGroupId;
  if (entered !== null && units.some((id) => !groupChain(next, id).some((group) => group.id === entered))) {
    const around = units.map((id) => groupChain(next, id));
    // The innermost group every copy is in, or the wall.
    const shared = (around[0] ?? []).filter((group) => around.every((chain) => chain.some((other) => other.id === group.id)));
    ui.getState().setEnteredGroup(shared[shared.length - 1]?.id ?? null);
  }
  ui.getState().setSelection(units);
  ui.getState().setLastDuplicateOffset(offset);
  return copies;
}

/**
 * Where Cmd/Ctrl+D puts copies the first time: to the right of the originals, the width
 * of what is being copied plus `minGap` away, so the copies sit beside them at the
 * standard gap.
 */
export function defaultDuplicateOffset(doc: WallDoc, ids: readonly string[]): Offset {
  const bounds = boundsOf(selectionLeaves(doc, ids).map((item) => item.rect));
  return { x: (bounds?.w ?? 0) + doc.constraints.minGap, y: 0 };
}

/**
 * Cmd/Ctrl+D: duplicates the selected items and groups by the last duplicate offset (from
 * an Alt-drag or an earlier Cmd/Ctrl+D), or by `defaultDuplicateOffset` the first time.
 * The copies become the selection, so pressing it again steps on by the same offset.
 */
export function duplicateSelection(store: DocStore, ui: UiStore, idGen?: IdGenerator): readonly ItemId[] {
  const { doc } = store.getState();
  const ids = selectionUnits(doc, ui.getState().selection).map((unit) => unit.id);
  if (ids.length === 0) return [];
  const offset = ui.getState().lastDuplicateOffset ?? defaultDuplicateOffset(doc, ids);
  return duplicatePieces(store, ui, ids, offset, idGen);
}

/**
 * Delete/Backspace: removes every unlocked selected item, every selected group that no
 * lock holds (with all its members) and, on the wall-features step only, every selected fixture, as
 * one undo step. A locked item is not deleted by a keystroke, nor is a group with a
 * locked piece in it, and outside the wall-features step neither is a fixture: they stay, and stay
 * selected. (The inspector's Remove button is the way to remove a locked piece without
 * unlocking it.) A selected area is removed too; the pieces in it stay. An owned piece is
 * taken down rather than deleted: it goes to My frames (`removeItemFromDraft`), and when
 * every piece removed is owned the undo step says "Take down". False when nothing was removed.
 */
export function deleteSelection(store: DocStore, ui: UiStore, setup: WallEditAccess): boolean {
  const { doc } = store.getState();
  const selection = ui.getState().selection;
  const areas = selectedAreaIds(doc, selection);
  if (areas.length > 0) {
    const only = areas.length === 1 ? areaOf(doc, areas[0] ?? '') : undefined;
    commitDoc(store, `Remove ${only !== undefined ? only.name : `${areas.length} areas`}`, areas.reduce(areaRemoved, doc));
    ui.getState().setSelection(liveSelection(store.getState().doc, selection));
    return true;
  }
  const removing = removableIds(doc, selection, setup);
  if (removing.length === 0) return false;
  // Owned pieces go to My frames, not away (`removeItemFromDraft`): when that is all this does, the step says so.
  const takingDown = removing.every((id) => doc.items[id as ItemId]?.owned === true);
  store.getState().commit(takingDown ? takeDownLabel(removing.length) : `Remove ${describePieces(doc, removing)}`, (draft) => {
    for (const id of removing) {
      if (draft.items[id as ItemId] !== undefined) removeItemFromDraft(draft, id as ItemId);
      else removeFixtureFromDraft(draft, id as FixtureId);
    }
  });
  ui.getState().setSelection(liveSelection(store.getState().doc, selection));
  return true;
}

function reorder(store: DocStore, label: string, order: readonly ItemId[]): boolean {
  const current = store.getState().doc.itemOrder;
  if (order.length === current.length && order.every((id, i) => id === current[i])) return false;
  store.getState().commit(label, (draft) => {
    draft.itemOrder = [...order];
  });
  return true;
}

/** What a reorder of the selection is called: the one unit's name, or how many. */
function describeUnits(doc: WallDoc, ids: readonly string[]): string {
  const units = selectionUnits(doc, ids);
  const only = units.length === 1 ? units[0] : undefined;
  return only !== undefined ? only.name : `${units.length} pieces`;
}

/**
 * `]`: brings the selected items and groups to the front, keeping their order among
 * themselves. A group moves as one block, and a member of a group comes to the front of
 * its group, not out of it.
 */
export function bringSelectionToFront(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const ids = selectionUnits(doc, ui.getState().selection).map((unit) => unit.id);
  return ids.length > 0 && reorder(store, `Bring ${describeUnits(doc, ids)} to front`, reorderUnits(doc, ids, 'front'));
}

/** `[`: sends the selected items and groups to the back, the same way. */
export function sendSelectionToBack(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const ids = selectionUnits(doc, ui.getState().selection).map((unit) => unit.id);
  return ids.length > 0 && reorder(store, `Send ${describeUnits(doc, ids)} to back`, reorderUnits(doc, ids, 'back'));
}

/**
 * A drag in a list of the z-order (nothing calls this now): the item or group `id` ends up on row
 * `toRow` among its siblings, counting from the front. It stays in the group it is in.
 */
export function moveItemToLayerRow(store: DocStore, id: ItemId | GroupId, toRow: number): boolean {
  const { doc } = store.getState();
  const unit = unitOf(doc, id);
  return unit !== null && reorder(store, `Reorder ${unit.kind === 'item' ? itemName(unit.item) : unit.name}`, moveUnitToRow(doc, id, toRow));
}

/**
 * Cmd/Ctrl+A: every outermost group and loose item that can move, or, with a group
 * entered, that group's members; never a fixture (SEL-3).
 */
export function selectAll(store: DocStore, ui: UiStore): void {
  ui.getState().setSelection(selectAllIds(store.getState().doc, ui.getState().enteredGroupId));
}
