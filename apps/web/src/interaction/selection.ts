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

/** The part of a selection that a move moves: unlocked items and fixtures (LOCK-1). */
export function movableIds(doc: WallDoc, selection: readonly string[]): Array<ItemId | FixtureId> {
  const out: Array<ItemId | FixtureId> = [];
  for (const id of selection) {
    const item = doc.items[id as ItemId];
    if (item !== undefined ? !item.locked : doc.fixtures[id as FixtureId] !== undefined) out.push(id as ItemId | FixtureId);
  }
  return out;
}

/** The selection without ids the doc no longer has (after an undo, say). */
export function liveSelection<T extends string>(doc: WallDoc, selection: readonly T[]): T[] {
  return selection.filter((id) => doc.items[id as string as ItemId] !== undefined || doc.fixtures[id as string as FixtureId] !== undefined);
}
