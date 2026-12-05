/**
 * The selection rules (docs/PLAN.md section 2.4), as pure functions over the doc and a
 * list of ids.
 *
 * HOW A SELECTION IS HELD. One ordered list of plain ids, in the order they were picked.
 * An id names a gallery item, a fixture or a group; which one it is, is whatever the doc
 * says (`doc.items`, `doc.fixtures`, `doc.groups`: ids never repeat across the three). A
 * selected group stands for all its leaves and moves, locks, aligns and duplicates as
 * one unit (`doc/groups.ts`). The key object for align is kept beside the list, in the UI
 * store, and may be a group.
 *
 * WHAT CAN BE IN IT. With no group entered: outermost groups, items that are in no
 * group, and fixtures. With a group entered (`enteredGroupId`, GROUP-2): that group's
 * direct members, which are items and, one level down, nested groups. `resolveClick`
 * decides which of those a click on a piece means.
 *
 * AREAS (`doc.areas`: layout and keep-clear areas) are selected only by themselves: an
 * area in the selection is the whole selection. A click on one replaces whatever was
 * selected, Shift does not add one to pieces nor pieces to one, and a marquee and Select
 * all never pick one up. An area is never in a group, and every command made for pieces
 * (align, group, lock, rotate, duplicate, reorder) passes it by.
 */
import type { Box } from '../canvas/viewport';
import { groupChain, groupOf, isEffectivelyLocked, memberUnits, parentGroupId, selectionLeaves, selectionUnits, unitOf, wallUnits } from '../doc/groups';
import type { AreaId, FixtureId, GalleryItem, GroupId, ItemId, WallDoc } from '../doc/types';
import type { Scene } from './scene';

/** The entered group, if the doc still has it (an undo can take it away). */
export function liveEnteredGroup(doc: WallDoc, enteredGroupId: string | null): GroupId | null {
  return enteredGroupId !== null && groupOf(doc, enteredGroupId) !== undefined ? (enteredGroupId as GroupId) : null;
}

export interface ClickResolution {
  /** What the click selects. */
  readonly target: ItemId | FixtureId | GroupId | AreaId;
  /** The group that is entered once the click has landed. */
  readonly enteredGroupId: GroupId | null;
}

/**
 * What a click on the object `id` (an item or a fixture) selects, and which group is
 * entered afterwards (GROUP-2).
 *
 * - A fixture selects itself and leaves any entered group; so does an area.
 * - An item inside the entered group selects the entered group's direct member that
 *   holds it: the item itself, or the nested group it is in.
 * - An item outside the entered group leaves it: one level, if the item is in the group
 *   around the entered one (then that group's member is selected), otherwise all the way
 *   to the wall.
 * - At wall level an item in a group selects its OUTERMOST group, and an item in no
 *   group selects itself.
 *
 * Null for an id the doc does not have. Every click on a piece, on the canvas or in a list
 * (My frames), goes through here.
 */
export function resolveClick(doc: WallDoc, ui: { readonly enteredGroupId: string | null }, id: string): ClickResolution | null {
  if (Object.hasOwn(doc.fixtures, id)) return { target: id as FixtureId, enteredGroupId: null };
  if (Object.hasOwn(doc.areas, id)) return { target: id as AreaId, enteredGroupId: null };
  if (!Object.hasOwn(doc.items, id)) return null;
  const chain = groupChain(doc, id);
  const entered = liveEnteredGroup(doc, ui.enteredGroupId);
  // The entered group, then the group around it: the first of them this item is inside.
  const contexts = entered === null ? [] : [entered, ...groupChain(doc, entered).map((g) => g.id).reverse()];
  for (const context of contexts) {
    const at = chain.findIndex((g) => g.id === context);
    if (at !== -1) return { target: chain[at + 1]?.id ?? (id as ItemId), enteredGroupId: context };
  }
  return { target: chain[0]?.id ?? (id as ItemId), enteredGroupId: null };
}

/** `resolveClick`'s target alone: what a click on `id` selects. */
export function resolveClickTarget(doc: WallDoc, ui: { readonly enteredGroupId: string | null }, id: string): ItemId | FixtureId | GroupId | AreaId | null {
  return resolveClick(doc, ui, id)?.target ?? null;
}

/**
 * What a double-click on the item `id` does (GROUP-2): it enters the group a single click
 * there selects, and selects that group's member under the pointer. Null when a click
 * there selects a plain item or a fixture: there is nothing to enter.
 */
export function resolveDoubleClick(doc: WallDoc, ui: { readonly enteredGroupId: string | null }, id: string): ClickResolution | null {
  const single = resolveClick(doc, ui, id);
  if (single === null || groupOf(doc, single.target) === undefined) return null;
  return resolveClick(doc, { enteredGroupId: single.target }, id);
}

/**
 * A click on a row of a tree of the wall's pieces (nothing calls this now). A row names its
 * item or group exactly, so the click selects that and enters the group the row is inside
 * (none for a top-level row): a member's row selects the member and enters its group. With Shift or Cmd/Ctrl it
 * toggles the row in or out of a selection made at the same level; from another level it
 * starts a new selection. A selected area gives way: it is never selected with pieces.
 */
export function layerClick(
  doc: WallDoc,
  ui: { readonly enteredGroupId: string | null; readonly selection: readonly string[] },
  id: string,
  additive: boolean,
): { readonly selection: string[]; readonly enteredGroupId: GroupId | null } | null {
  if (unitOf(doc, id) === null) return null;
  const enteredGroupId = parentGroupId(doc, id);
  const sameLevel = enteredGroupId === liveEnteredGroup(doc, ui.enteredGroupId);
  return { selection: clickSelection(withoutAreaIds(doc, ui.selection), id, additive && sameLevel), enteredGroupId };
}

/** `id` taken out of the selection if it is in it, added at the end if it is not. */
export function toggleId<T extends string>(selection: readonly T[], id: T): T[] {
  return selection.includes(id) ? selection.filter((other) => other !== id) : [...selection, id];
}

/** `ids` added at the end of the selection, skipping any already in it. */
export function addIds<T extends string>(selection: readonly T[], ids: readonly T[]): T[] {
  const out = [...selection];
  for (const id of ids) if (!out.includes(id)) out.push(id);
  return out;
}

/**
 * The selection after a click on `id`: a plain click selects just that; with Shift or
 * Cmd/Ctrl (`additive`) it toggles `id` in or out and keeps the rest. Used where a click
 * cannot turn into a drag (a list row); the canvas decides the same way, press by
 * release, in the state machine.
 */
export function clickSelection<T extends string>(selection: readonly T[], id: T, additive: boolean): T[] {
  return additive ? toggleId(selection, id) : [id];
}

/** True when the two boxes overlap or share an edge or a corner. */
export function touches(a: Box, b: Box): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * What a marquee selects: every unit with a gallery item whose bounding box it touches,
 * back to front. A group is selected whole when the marquee touches any one member; with
 * a group entered, only that group's members can be picked. It never has to contain what
 * it selects, and it never picks up a fixture (FIX-4) or an area.
 */
export function marqueeIds(scene: Scene, marquee: Box): string[] {
  const out: string[] = [];
  for (const p of scene.pieces) {
    if (p.kind !== 'item' || p.outside === true || !touches(p.rect, marquee)) continue;
    const unit = p.unit ?? p.id;
    if (!out.includes(unit)) out.push(unit);
  }
  return out;
}

/**
 * Select all (SEL-3, FIX-3): every unit that can move, back to front, and no fixtures or areas. At
 * wall level those are the outermost groups and the items in no group; with a group
 * entered, that group's direct members. A locked item is left out, and so is a group
 * that a lock holds in place.
 */
export function selectAllIds(doc: WallDoc, enteredGroupId: string | null = null): Array<ItemId | GroupId> {
  const entered = liveEnteredGroup(doc, enteredGroupId);
  const units = entered === null ? wallUnits(doc) : memberUnits(doc, entered);
  return units.filter((unit) => !unit.pinned).map((unit) => unit.id);
}

/** The gallery items named directly by the selection, in selection order. A selected group's members are not among them. */
export function selectedItems(doc: WallDoc, selection: readonly string[]): GalleryItem[] {
  const out: GalleryItem[] = [];
  for (const id of selection) {
    const item = Object.hasOwn(doc.items, id) ? doc.items[id as ItemId] : undefined;
    if (item !== undefined) out.push(item);
  }
  return out;
}

/** Every gallery item the selection stands for: the selected items and the leaves of the selected groups. */
export function selectedLeafItems(doc: WallDoc, selection: readonly string[]): GalleryItem[] {
  return selectionLeaves(doc, selection);
}

/** The selection without the areas in it: what is kept when a piece is added, since an area is only ever selected alone. */
export function withoutAreaIds<T extends string>(doc: WallDoc, selection: readonly T[]): T[] {
  return selection.filter((id) => !isAreaId(doc, id));
}

/** Whether `id` names a layout or keep-clear area (own properties only). */
export function isAreaId(doc: WallDoc, id: string): id is AreaId {
  return Object.hasOwn(doc.areas, id);
}

/** The ids in the selection that name areas, in selection order. At most one, as the rules above keep it. */
export function selectedAreaIds(doc: WallDoc, selection: readonly string[]): AreaId[] {
  return selection.filter((id): id is AreaId => isAreaId(doc, id));
}

/**
 * The selection after a click on the area `id` (a list row; the canvas decides the same
 * way in the state machine): the area alone. With Shift or Cmd/Ctrl, an area that is
 * selected already is taken out; one that is not still replaces the selection, since an
 * area is never selected with anything else.
 */
export function areaClickSelection<T extends string>(selection: readonly T[], id: T, additive: boolean): T[] {
  return additive && selection.includes(id) ? selection.filter((other) => other !== id) : [id];
}

/** The ids in the selection that name fixtures, in selection order. */
export function selectedFixtureIds(doc: WallDoc, selection: readonly string[]): FixtureId[] {
  return selection.filter((id): id is FixtureId => doc.fixtures[id as FixtureId] !== undefined);
}

/**
 * What the setup panel has open, as far as the wall goes. The wall-edit store
 * (`wallEdit/wallEditStore.ts`) is one of these: `open` is true on the room and wall-features
 * steps, `features` on the wall-features step alone, in onboarding and in edit alike. Nothing
 * here knows more about those steps than that. It is UI state: never saved, never an undo step.
 */
export interface WallEditAccess {
  /** True while wall history is open: the room step or the wall-features step is showing. */
  readonly open: boolean;
  /** True while wall features can be changed: the wall-features step is showing. */
  readonly features: boolean;
}

/** The planning state: nothing of the wall is open. */
export const PLANNING: WallEditAccess = { open: false, features: false };
/** The wall-features step is open: wall history, and the wall features themselves. */
export const EDITING_WALL: WallEditAccess = { open: true, features: true };

/**
 * THE rule for wall features (doors, windows, switches, vents, custom fixtures: every
 * `Fixture`): they are part of the wall, so they can be added, moved, resized, restyled,
 * renamed and removed only while the wall-features step is open. Elsewhere they are locked. They can
 * still be selected and read, and a choice that moves nothing (the position reference) is
 * still allowed.
 *
 * Everything that could change a fixture asks here, directly or through `isPieceMovable`
 * and `removableIds`: the scene the pointer machine drags (`sceneOf`), nudge, Delete, the
 * inspector's fields and the library. Undo and redo keep the same lock by another route:
 * history is partitioned by mode (`store/historyModes.ts`), so outside the room and
 * wall-features steps they stop at an edit to the wall and never step back through one.
 */
export function canEditFixtures(setup: WallEditAccess): boolean {
  return setup.features;
}

/**
 * Whether a move may move the item or fixture `id`: a gallery item unless it is
 * effectively locked (its own lock, or a locked group around it; LOCK-1, LOCK-2), a
 * fixture only on the wall-features step. False for an id the doc does not have.
 */
export function isPieceMovable(doc: WallDoc, setup: WallEditAccess, id: string): boolean {
  if (Object.hasOwn(doc.items, id)) return !isEffectivelyLocked(doc, id);
  return doc.fixtures[id as FixtureId] !== undefined && canEditFixtures(setup);
}

/**
 * The items and fixtures a move of `selection` moves, in selection order. A selected
 * group gives all its leaves, or none of them when any one is effectively locked: a group
 * moves rigidly or not at all. A selected item moves unless it is effectively locked, and
 * a fixture only on the wall-features step. No id comes out twice.
 */
export function movableIds(doc: WallDoc, selection: readonly string[], setup: WallEditAccess): Array<ItemId | FixtureId> {
  const out: Array<ItemId | FixtureId> = [];
  const seen = new Set<string>();
  const add = (id: ItemId | FixtureId): void => {
    if (!seen.has(id)) out.push(id);
    seen.add(id);
  };
  for (const id of selection) {
    if (doc.fixtures[id as FixtureId] !== undefined) {
      if (canEditFixtures(setup)) add(id as FixtureId);
      continue;
    }
    const unit = unitOf(doc, id);
    if (unit === null || unit.pinned) continue;
    for (const leaf of unit.leaves) add(leaf.id);
  }
  return out;
}

/**
 * The part of a selection that Delete removes, as the items and fixtures that go: what a
 * move would move. Locked items, groups a lock holds, and fixtures outside the wall-features step stay.
 */
export function removableIds(doc: WallDoc, selection: readonly string[], setup: WallEditAccess): Array<ItemId | FixtureId> {
  return movableIds(doc, selection, setup);
}

/** The selected fixtures that stay as they are because the wall-features step is not open. Empty while it is. */
export function lockedFixtureIds(doc: WallDoc, selection: readonly string[], setup: WallEditAccess): FixtureId[] {
  return canEditFixtures(setup) ? [] : selectedFixtureIds(doc, selection);
}

/** The selection without ids the doc no longer has (after an undo, say). */
export function liveSelection<T extends string>(doc: WallDoc, selection: readonly T[]): T[] {
  return selection.filter((id) => Object.hasOwn(doc.items, id) || Object.hasOwn(doc.fixtures, id) || Object.hasOwn(doc.groups, id) || Object.hasOwn(doc.areas, id));
}

/** How many things a selection is, as a person counts them: each item, fixture, group and area once. */
export function selectionCount(doc: WallDoc, selection: readonly string[]): number {
  return selectionUnits(doc, selection).length + selectedFixtureIds(doc, selection).length + selectedAreaIds(doc, selection).length;
}
