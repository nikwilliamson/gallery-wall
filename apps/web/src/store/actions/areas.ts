/**
 * Edits to layout areas and keep-clear areas. Each function is one `commit`, so one undo
 * step, and an edit that changes nothing is not a step. The edits themselves are pure
 * (`doc/areas.ts`); the doc they work out is committed with `commitDoc`. An area is
 * selected only by itself (`interaction/selection.ts`): `addAreaAndSelect` and the Delete
 * and nudge commands keep to that.
 */
import {
  areaMovedTo,
  areaOf,
  areaResized,
  createArea,
  removeArea as areaRemoved,
  renameArea,
  setAreaKind,
  setAreaLayout,
  withArea,
  type AreaKind,
  type AreaLayoutChange,
} from '../../doc/areas';
import { addingProblem, MAX_AREAS, MAX_CONSTRAINT } from '../../doc/limits';
import { suggestAreas } from '../../doc/suggestAreas';
import type { AreaId, Pt, Rect, WallDoc } from '../../doc/types';
import type { CommitOptions, DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { commitDoc } from './commitDoc';

const KIND_NAMES: Record<AreaKind, string> = { layout: 'layout area', clear: 'keep-clear area' };

/**
 * Adds an area of `kind` (at `rect`, or where `defaultAreaRect` puts it) as one undo step.
 * Returns its id, or null, and nothing added, when the wall already holds as many areas as
 * it may (`addingProblem`, as for pieces and wall features).
 */
export function addArea(store: DocStore, kind: AreaKind, rect?: Rect): AreaId | null {
  const { doc } = store.getState();
  if (addingProblem(doc, { areas: 1 }) !== null) return null;
  const area = createArea(doc, kind, rect);
  commitDoc(store, `Add ${KIND_NAMES[kind]}`, withArea(doc, area));
  return area.id;
}

/**
 * "Add layout area" and "Add keep-clear area": adds one where `defaultAreaRect` puts it and
 * makes it the selection, alone, leaving any group that was entered. Returns its id. On a
 * wall that is full of areas nothing is added, the selection stays, and the canvas says why
 * (`uiStore.notice`): null then.
 */
export function addAreaAndSelect(store: DocStore, ui: UiStore, kind: AreaKind): AreaId | null {
  const full = addingProblem(store.getState().doc, { areas: 1 });
  if (full !== null) {
    ui.getState().setNotice(full);
    return null;
  }
  const id = addArea(store, kind);
  if (id === null) return null;
  ui.getState().setEnteredGroup(null);
  ui.getState().setSelection([id]);
  return id;
}

/**
 * Adds every suggested layout area (`suggestAreas`) as ONE undo step, "Add 2 layout areas",
 * as many as the wall's area limit leaves room for (the leftmost first). Returns the new
 * ids, left to right; with nothing to suggest or no room, changes nothing and returns [].
 * When the limit leaves some suggestions out, `ui` (if given) is told, with the notice
 * adding anything else past a limit gives.
 */
export function addSuggestedAreas(store: DocStore, ui?: UiStore): AreaId[] {
  const { doc } = store.getState();
  const room = Math.max(0, MAX_AREAS - Object.keys(doc.areas).length);
  const all = suggestAreas(doc);
  const suggested = all.slice(0, room);
  if (suggested.length < all.length) ui?.getState().setNotice(addingProblem(doc, { areas: all.length }));
  if (suggested.length === 0) return [];
  let next = doc;
  const ids: AreaId[] = [];
  for (const { rect, name } of suggested) {
    const area = createArea(next, 'layout', rect, name);
    next = withArea(next, area);
    ids.push(area.id);
  }
  commitDoc(store, `Add ${suggested.length} layout ${suggested.length === 1 ? 'area' : 'areas'}`, next);
  return ids;
}

/** Everything about an area that is typed or chosen, as opposed to dragged. */
export interface AreaChange extends AreaLayoutChange {
  name?: string;
  kind?: AreaKind;
}

/**
 * Renames the area, changes its kind, or sets its own layout mode, seed and gap, as one step.
 * A gap outside 0 to `MAX_CONSTRAINT` (the bound of every spacing rule) is left out, as
 * `setConstraints` leaves one out: the rest of the change still goes through.
 */
export function updateArea(store: DocStore, id: AreaId, change: AreaChange): void {
  const { doc } = store.getState();
  const area = areaOf(doc, id);
  if (area === undefined) return;
  const gap = change.gap === undefined || change.gap === null || (change.gap >= 0 && change.gap <= MAX_CONSTRAINT) ? change.gap : undefined;
  let next = doc;
  if (change.name !== undefined) next = renameArea(next, id, change.name);
  if (change.kind !== undefined) next = setAreaKind(next, id, change.kind);
  next = setAreaLayout(next, id, { mode: change.mode, seed: change.seed, gap });
  const onlyName = change.name !== undefined && Object.keys(change).length === 1;
  commitDoc(store, `${onlyName ? 'Rename' : 'Change'} ${area.name}`, next);
}

/** Moves the area so its left/bottom corner is at `to`; it stays on the wall and keeps its size. Pieces inside do not move. */
export function moveArea(store: DocStore, id: AreaId, to: Pt): void {
  const { doc } = store.getState();
  const area = areaOf(doc, id);
  if (area === undefined) return;
  commitDoc(store, `Move ${area.name}`, areaMovedTo(doc, id, to));
}

/**
 * Moves each of the areas `ids` by `delta` (a canvas drag, an arrow key), as one step named
 * `verb` and the area ("Nudge Area 1"). Each stays wholly on the wall, as `moveArea` keeps
 * it; the pieces inside stay where they are. Ids that are not areas are passed by. Returns
 * the ids of the areas that moved.
 */
export function moveAreasBy(store: DocStore, ids: readonly string[], delta: { readonly x: number; readonly y: number }, options: CommitOptions & { verb?: string } = {}): AreaId[] {
  const { doc } = store.getState();
  const { verb = 'Move', ...commitOptions } = options;
  let next: WallDoc = doc;
  const moved: AreaId[] = [];
  for (const id of ids) {
    const area = areaOf(next, id);
    if (area === undefined) continue;
    const after = areaMovedTo(next, id, { x: area.rect.x + delta.x, y: area.rect.y + delta.y } as Pt);
    if (after === next) continue;
    next = after;
    moved.push(area.id);
  }
  const only = moved.length === 1 ? areaOf(doc, moved[0] ?? '') : undefined;
  commitDoc(store, `${verb} ${only !== undefined ? only.name : `${moved.length} areas`}`, next, commitOptions);
  return moved;
}

/** Gives the area a new rect, held to the minimum size and kept on the wall. */
export function resizeArea(store: DocStore, id: AreaId, to: Rect): void {
  const { doc } = store.getState();
  const area = areaOf(doc, id);
  if (area === undefined) return;
  commitDoc(store, `Resize ${area.name}`, areaResized(doc, id, to));
}

/** Removes the area, and its position reference. The pieces in it stay where they are. */
export function removeArea(store: DocStore, id: AreaId): void {
  const { doc } = store.getState();
  const area = areaOf(doc, id);
  if (area === undefined) return;
  commitDoc(store, `Remove ${area.name}`, areaRemoved(doc, id));
}

/** The inspector's Remove: removes the area and takes it out of the selection. */
export function removeAreaAndDeselect(store: DocStore, ui: UiStore, id: AreaId): void {
  removeArea(store, id);
  const { selection } = ui.getState();
  if (selection.includes(id)) ui.getState().setSelection(selection.filter((other) => other !== id));
}
