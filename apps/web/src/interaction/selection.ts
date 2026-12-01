/**
 * The selection rules (docs/PLAN.md section 2.4), as pure functions over the doc and a
 * list of ids. A selection is an ordered list of item and fixture ids in the order they
 * were picked. The key object for align is kept beside it, in the UI store.
 */
import type { Box } from '../canvas/viewport';
import { itemList } from '../doc/items';
import type { FixtureId, GalleryItem, GroupId, ItemId, WallDoc } from '../doc/types';
import type { Scene } from './scene';

/**
 * What a click on the object `id` selects. Today that is the object itself, if the doc
 * still has it. From M1.11 an item in a group resolves to its outermost group unless that
 * group is entered, which is why every click, on the canvas or in the Layers panel, goes
 * through here.
 */
export function resolveClickTarget(
  doc: WallDoc,
  _ui: { readonly enteredGroupId: GroupId | null },
  id: string,
): ItemId | FixtureId | null {
  if (doc.items[id as ItemId] !== undefined) return id as ItemId;
  if (doc.fixtures[id as FixtureId] !== undefined) return id as FixtureId;
  return null;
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
 * cannot turn into a drag (the Layers panel); the canvas decides the same way, press by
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
 * What a marquee selects: every gallery item whose bounding box it touches, back to front.
 * It never has to contain them, and it never picks up a fixture (FIX-4).
 */
export function marqueeIds(scene: Scene, marquee: Box): string[] {
  return scene.pieces.filter((p) => p.kind === 'item' && touches(p.rect, marquee)).map((p) => p.id);
}

/** Select all: every unlocked gallery item, back to front, and no fixtures (SEL-3, FIX-3). */
export function selectAllIds(doc: WallDoc): ItemId[] {
  return itemList(doc)
    .filter((item) => !item.locked)
    .map((item) => item.id);
}

/** The selected gallery items, in selection order. */
export function selectedItems(doc: WallDoc, selection: readonly string[]): GalleryItem[] {
  const out: GalleryItem[] = [];
  for (const id of selection) {
    const item = doc.items[id as ItemId];
    if (item !== undefined) out.push(item);
  }
  return out;
}

/** The ids in the selection that name fixtures, in selection order. */
export function selectedFixtureIds(doc: WallDoc, selection: readonly string[]): FixtureId[] {
  return selection.filter((id): id is FixtureId => doc.fixtures[id as FixtureId] !== undefined);
}

/**
 * Whether the planner is in wall setup. The wall wizard's store is one of these; nothing
 * here knows about the wizard beyond that. It is UI state: never saved, never an undo step.
 */
export interface WallSetupState {
  /** True while the wall setup panel is open. */
  readonly open: boolean;
}

/** The planning state: wall setup is closed. */
export const PLANNING: WallSetupState = { open: false };
/** Wall setup is open. */
export const WALL_SETUP: WallSetupState = { open: true };

/**
 * THE rule for wall features (doors, windows, switches, vents, custom fixtures: every
 * `Fixture`): they are part of the wall, so they can be added, moved, resized, restyled,
 * renamed and removed only while wall setup is open. In planning they are locked. They can
 * still be selected and read, and a choice that moves nothing (the position reference) is
 * still allowed.
 *
 * Everything that could change a fixture asks here, directly or through `isPieceMovable`
 * and `removableIds`: the scene the pointer machine drags (`sceneOf`), nudge, Delete, the
 * inspector's fields and the library. Undo and redo do not ask: stepping back through
 * earlier fixture edits while planning is history, not editing.
 */
export function canEditFixtures(setup: WallSetupState): boolean {
  return setup.open;
}

/**
 * Whether a move may move `id`: an unlocked gallery item always (LOCK-1), a fixture only
 * in wall setup. False for an id the doc does not have.
 */
export function isPieceMovable(doc: WallDoc, setup: WallSetupState, id: string): boolean {
  const item = doc.items[id as ItemId];
  if (item !== undefined) return !item.locked;
  return doc.fixtures[id as FixtureId] !== undefined && canEditFixtures(setup);
}

/** The part of a selection that a move moves (`isPieceMovable`), in selection order. */
export function movableIds(doc: WallDoc, selection: readonly string[], setup: WallSetupState): Array<ItemId | FixtureId> {
  return selection.filter((id): id is ItemId | FixtureId => isPieceMovable(doc, setup, id));
}

/**
 * The part of a selection that Delete removes: unlocked items, and fixtures only in wall
 * setup. In selection order.
 */
export function removableIds(doc: WallDoc, selection: readonly string[], setup: WallSetupState): Array<ItemId | FixtureId> {
  return movableIds(doc, selection, setup);
}

/** The selected fixtures that stay as they are because wall setup is closed. Empty in wall setup. */
export function lockedFixtureIds(doc: WallDoc, selection: readonly string[], setup: WallSetupState): FixtureId[] {
  return canEditFixtures(setup) ? [] : selectedFixtureIds(doc, selection);
}

/** The selection without ids the doc no longer has (after an undo, say). */
export function liveSelection<T extends string>(doc: WallDoc, selection: readonly T[]): T[] {
  return selection.filter((id) => doc.items[id as string as ItemId] !== undefined || doc.fixtures[id as string as FixtureId] !== undefined);
}
