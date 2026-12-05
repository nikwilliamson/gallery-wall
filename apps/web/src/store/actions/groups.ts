/**
 * Group, ungroup, rename, move and remove groups (GROUP-1..4). Each is one `commit`, so
 * one undo step. What a group is and what may be grouped is decided in `doc/groups.ts`;
 * these apply the result and keep the selection and the entered group in step.
 */
import { groupItems, groupOf, parentGroupId, renamedGroup, selectionUnits, ungroup, unitOf, type GroupRefusal } from '../../doc/groups';
import type { IdGenerator } from '../../doc/ids';
import { growthProblem } from '../../doc/limits';
import { takeDownLabel } from '../../doc/myFrames';
import { settleShelves } from '../../doc/shelves';
import type { GroupId, ItemId, Rect } from '../../doc/types';
import { liveEnteredGroup, liveSelection, PLANNING } from '../../interaction/selection';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { commitDoc } from './commitDoc';
import { removeItemFromDraft } from './items';
import { movePieces } from './selection';

export type GroupOutcome = { readonly ok: true; readonly groupId: GroupId } | { readonly ok: false; readonly reason: GroupRefusal | 'nothing' | 'limit'; readonly message: string };

/**
 * Cmd/Ctrl+G: puts the selected items and groups into a new group and selects it. A
 * refusal (too few pieces, pieces from different groups, a third level of nesting, a wall
 * that already has as many groups as a wall may hold) leaves the wall as it is and puts its
 * sentence in the UI store's `notice`, where the canvas shows it.
 */
export function groupSelection(store: DocStore, ui: UiStore, idGen?: IdGenerator): GroupOutcome {
  const { doc } = store.getState();
  const result = groupItems(doc, ui.getState().selection, idGen);
  if (!result.ok) {
    ui.getState().setNotice(result.message);
    return result;
  }
  const full = growthProblem(doc, result.doc);
  if (full !== null) {
    ui.getState().setNotice(full);
    return { ok: false, reason: 'limit', message: full };
  }
  const name = groupOf(result.doc, result.groupId)?.name ?? 'group';
  commitDoc(store, `Group ${selectionUnits(doc, ui.getState().selection).length} pieces as ${name}`, result.doc);
  ui.getState().setSelection([result.groupId]);
  ui.getState().setNotice(null);
  return { ok: true, groupId: result.groupId };
}

/**
 * Shift+Cmd/Ctrl+G: dissolves every selected group, one level, and selects what was in
 * them. The pieces stay exactly where they are. If the group that is entered is one of
 * them, the group around it (or the wall) is entered in its place. False when no group
 * is selected.
 */
export function ungroupSelection(store: DocStore, ui: UiStore): boolean {
  const { doc } = store.getState();
  const { selection, enteredGroupId } = ui.getState();
  const groups = selectionUnits(doc, selection).filter((unit) => unit.kind === 'group');
  if (groups.length === 0) return false;
  const dissolved = ungroup(
    doc,
    groups.map((unit) => unit.id),
  );
  // A piece that was held off the shelf it stands on by being in a group is now that shelf's (A-12).
  const result = { ...dissolved, doc: settleShelves(dissolved.doc) };
  const only = groups.length === 1 ? groups[0] : undefined;
  // Where the entered group goes if it is dissolved: read before the doc changes.
  const entered = liveEnteredGroup(doc, enteredGroupId);
  const enteredNext = entered !== null && result.dissolved.includes(entered) ? parentGroupId(doc, entered) : entered;
  commitDoc(store, `Ungroup ${only !== undefined ? only.name : `${groups.length} groups`}`, result.doc);
  const kept = selection.filter((id) => !result.dissolved.includes(id as GroupId));
  ui.getState().setEnteredGroup(enteredNext);
  ui.getState().setSelection(liveSelection(result.doc, [...kept, ...result.released]));
  ui.getState().setNotice(null);
  return true;
}

/** Renames a group. An empty name, or the name it has, changes nothing. */
export function renameGroup(store: DocStore, groupId: GroupId, name: string): void {
  const { doc } = store.getState();
  const group = groupOf(doc, groupId);
  if (group === undefined) return;
  commitDoc(store, `Rename ${group.name}`, renamedGroup(doc, groupId, name));
}

/**
 * Moves a group so its bounding box is at `to`'s corner: every piece in it by the same
 * amount, as one undo step. A group that a lock holds does not move (LOCK-2).
 */
export function moveGroupTo(store: DocStore, groupId: GroupId, to: Pick<Rect, 'x' | 'y'>): void {
  const unit = unitOf(store.getState().doc, groupId);
  if (unit === null) return;
  movePieces(store, [groupId], { x: to.x - unit.rect.x, y: to.y - unit.rect.y }, PLANNING);
}

/**
 * The group inspector's Remove: the group and every piece in it go, as one undo step. As
 * with one piece, this works on a locked group too: a lock guards against the Delete key,
 * not a deliberate removal. Owned pieces in it go to My frames rather than away
 * (`removeItemFromDraft`). The selection and the entered group drop what is gone.
 */
export function removeGroup(store: DocStore, ui: UiStore, groupId: GroupId): void {
  const { doc } = store.getState();
  const unit = unitOf(doc, groupId);
  if (unit === null || unit.kind !== 'group') return;
  const leaves: ItemId[] = unit.leaves.map((leaf) => leaf.id);
  // Owned pieces go to My frames, not away: when that is all of them, the step says so.
  const takingDown = unit.leaves.every((leaf) => leaf.owned === true);
  store.getState().commit(takingDown ? takeDownLabel(leaves.length) : `Remove ${unit.name}`, (draft) => {
    // Removing the last piece of a group removes the group, and so on up.
    for (const id of leaves) removeItemFromDraft(draft, id);
  });
  const after = store.getState().doc;
  const { selection, enteredGroupId } = ui.getState();
  if (liveEnteredGroup(after, enteredGroupId) === null) ui.getState().setEnteredGroup(null);
  ui.getState().setSelection(liveSelection(after, selection));
}
