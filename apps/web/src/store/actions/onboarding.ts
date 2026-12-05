/**
 * What onboarding's buttons do to the wall (the panels are in `wallEdit/`): step 0's choice of
 * a blank wall or a prebuilt room, where a wall still being set up picks up again, and Finish.
 * The pieces step adds pieces through `addOwnedPieces` (`./owned`).
 * Plain TS over the stores, so it is tested without React.
 */
import { createEmptyDoc, DEFAULT_DOC_NAME } from '../../doc/defaults';
import { PREBUILT_ROOMS, prebuiltRoom, type RoomId } from '../../doc/rooms';
import type { WallDoc } from '../../doc/types';
import type { WallEditStore } from '../../wallEdit/wallEditStore';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';

/** What a wall is apart from who it is: everything but its ids, name, timestamps, unit and `setup`. */
function contentKey(doc: WallDoc): string {
  const withoutId = (entry: object): Record<string, unknown> => Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'id'));
  return stableJson({
    look: doc.look,
    wall: doc.wall,
    constraints: doc.constraints,
    fixtures: Object.values(doc.fixtures).map(withoutId),
    items: doc.itemOrder.map((id) => doc.items[id]).map((item) => (item === undefined ? null : withoutId(item))),
    unplaced: doc.unplacedOrder.map((id) => doc.unplaced[id]).map((item) => (item === undefined ? null : withoutId(item))),
    groups: Object.keys(doc.groups).length,
    areas: doc.areaOrder.map((id) => doc.areas[id]).map((area) => (area === undefined ? null : withoutId(area))),
    zone: doc.zone,
    hangGuide: doc.hangGuide,
    positionRefs: doc.positionRefs ?? null,
  });
}

/** JSON with every object's keys sorted, so a doc read back from storage (keys in the schema's order) matches one made here. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

/**
 * Whether the wall is exactly a starting point as it comes: the blank wall, or one of the
 * prebuilt rooms, with nothing changed (its name, unit and ids aside). It reads the doc, not
 * the history, so it holds after a reload too. Step 0 asks before replacing the wall when this
 * is false, and also while there are steps to undo or redo, which would be lost with it.
 */
export function wallIsUntouched(doc: WallDoc): boolean {
  return startingKeys().has(contentKey(doc));
}

/**
 * The content keys of every starting point (the blank wall and each prebuilt room), made the first time they are asked
 * for and kept: step 0 asks on every change to the store, and the starting points never change.
 */
let starting: ReadonlySet<string> | null = null;
function startingKeys(): ReadonlySet<string> {
  starting ??= new Set([contentKey(createEmptyDoc()), ...PREBUILT_ROOMS.map((room) => contentKey(room.create()))]);
  return starting;
}

/** A name nobody chose: `Untitled wall` (or `Untitled wall 2`…), or a prebuilt room's own name. */
function isUnnamed(name: string): boolean {
  const numbered = name.startsWith(`${DEFAULT_DOC_NAME} `) && /^\d+$/.test(name.slice(DEFAULT_DOC_NAME.length + 1));
  return name === DEFAULT_DOC_NAME || numbered || PREBUILT_ROOMS.some((room) => room.name === name);
}

/**
 * Step 0: replaces the wall being set up with a blank 12' × 8' wall or one of the prebuilt
 * rooms, still to be set up (`pending`). It is the same saved wall: its id, unit and creation
 * time carry over, and its name too unless nobody chose it (`isUnnamed`): then a room's name
 * replaces it, and a blank wall goes back to `Untitled wall` from a room's name. This is not an undo step: it clears the history, like opening another wall, so
 * the caller asks first unless `wallIsUntouched`. The selection goes with the old wall.
 */
export function startFromRoom(stores: { doc: DocStore; ui: UiStore; wallEdit: WallEditStore }, room: RoomId | 'blank'): void {
  const { doc, ui } = stores;
  const current = doc.getState().doc;
  const opts = { id: current.id, displayUnit: current.displayUnit, setup: 'pending' as const };
  const unnamed = isUnnamed(current.name);
  const next =
    room === 'blank'
      ? // A room's name does not fit a blank wall; `Untitled wall 2` stays as it is.
        createEmptyDoc({ ...opts, name: PREBUILT_ROOMS.some((r) => r.name === current.name) ? DEFAULT_DOC_NAME : current.name })
      : prebuiltRoom(room).create({ ...opts, name: unnamed ? prebuiltRoom(room).name : current.name });
  ui.getState().setSelection([]);
  ui.getState().setEnteredGroup(null);
  doc.getState().replaceDoc({ ...next, createdAt: current.createdAt });
}

/** Where a wall that is still being set up picks up again: the look step once it has any wall feature or area (a prebuilt room's, or the user's), otherwise the room step. */
export function resumeStep(doc: WallDoc): 'basics' | 'look' {
  return Object.keys(doc.fixtures).length > 0 || doc.areaOrder.length > 0 ? 'look' : 'basics';
}

/** Finish, on the last setup step: marks the wall set up (not an undo step, and saved like any change) and goes back to planning. */
export function finishSetup(stores: { doc: DocStore; wallEdit: WallEditStore }): void {
  stores.doc.getState().amend((d) => {
    d.setup = 'done';
  });
  stores.wallEdit.getState().close();
}
