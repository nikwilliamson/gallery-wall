/**
 * Choosing which distance says where a piece or fixture is (`doc/position.ts`). The choice
 * is saved with the wall, per object and per axis, and is its own small undo step. It
 * never moves anything.
 */
import type { Draft } from 'immer';
import { areaOf } from '../../doc/areas';
import { groupOf } from '../../doc/groups';
import { itemName } from '../../doc/items';
import { DEFAULT_POSITION_REF, positionRefOf, type Axis } from '../../doc/position';
import type { FixtureId, HorizontalRef, ItemId, VerticalRef, WallDoc } from '../../doc/types';
import type { DocStore } from '../docStore';

const HORIZONTAL_PHRASE: Record<HorizontalRef, string> = {
  left: 'from the left',
  right: 'from the right',
  center: 'by its center, from the left',
};
const VERTICAL_PHRASE: Record<VerticalRef, string> = {
  floor: 'from the floor',
  ceiling: 'from the ceiling',
  center: 'by its center, from the floor',
};

/** The piece's, group's, fixture's or area's name, or null when `id` names none of them. */
function nameOf(doc: WallDoc, id: string): string | null {
  const item = Object.hasOwn(doc.items, id) ? doc.items[id as ItemId] : undefined;
  if (item !== undefined) return itemName(item);
  const group = groupOf(doc, id);
  if (group !== undefined) return group.name;
  const fixture = Object.hasOwn(doc.fixtures, id) ? doc.fixtures[id as FixtureId] : undefined;
  if (fixture !== undefined) return fixture.label;
  return areaOf(doc, id)?.name ?? null;
}

/**
 * Sets how `id`'s position is measured along one axis: "Measure Frame 2 from the right".
 * Works on a locked piece, since nothing moves. The default is stored as no entry at all,
 * so a wall nobody has touched this on saves exactly as it always did. Choosing what is
 * already chosen, or an id that is not on the wall, does nothing.
 */
export function setPositionRef(store: DocStore, id: string, axis: 'x', ref: HorizontalRef): void;
export function setPositionRef(store: DocStore, id: string, axis: 'y', ref: VerticalRef): void;
export function setPositionRef(store: DocStore, id: string, axis: Axis, ref: HorizontalRef | VerticalRef): void {
  const { doc } = store.getState();
  const name = nameOf(doc, id);
  if (name === null || positionRefOf(doc, id)[axis] === ref) return;
  const phrase = axis === 'x' ? HORIZONTAL_PHRASE[ref as HorizontalRef] : VERTICAL_PHRASE[ref as VerticalRef];
  store.getState().commit(`Measure ${name} ${phrase}`, (draft) => {
    const entry = { ...draft.positionRefs?.[id] };
    if (ref === DEFAULT_POSITION_REF[axis]) delete entry[axis];
    else Object.assign(entry, { [axis]: ref });
    if (Object.keys(entry).length === 0) prunePositionRef(draft, id);
    else draft.positionRefs = { ...draft.positionRefs, [id]: entry };
  });
}

/** Forgets `id`'s reference, and the whole table once it is empty. For the remove actions. */
export function prunePositionRef(draft: Draft<WallDoc>, id: string): void {
  const refs = draft.positionRefs;
  if (refs === undefined) return;
  delete refs[id];
  if (Object.keys(refs).length === 0) delete draft.positionRefs;
}
