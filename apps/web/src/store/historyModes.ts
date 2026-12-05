/**
 * Undo history, partitioned by mode (G5). The document store keeps one linear history of
 * patches and knows nothing of the setup steps; this module, beside it, says which entries
 * are WALL edits and which are PLANNING edits, and refuses an undo or redo that would cross
 * from one to the other.
 *
 * Wall history is open while the room step or the wall-features step is showing, in
 * onboarding or opened on its own from the sidebar (the wall-edit store's `open`). Every
 * other state, planning and the other steps alike, is planning history.
 *
 * TAGGING. Every undo entry gets a mode when it is made:
 * - `wall`: changing the wall, its trim, the spacing rules or a wall feature wherever it was
 *   committed from (`doc.wall`, `doc.constraints`, `doc.fixtures`), or committed while wall
 *   history was open and changing anything besides the pieces (`changesOnlyPieces`);
 * - `planning`: everything else. An edit that touches only the pieces, the groups, the look
 *   or My frames is a planning edit even when it was made with the room step open, so a
 *   piece nudged there can be undone after Done. Layout and keep-clear areas (`doc.areas`,
 *   `doc.areaOrder`) are edited both while planning and in the wall-features step, so an
 *   area edit takes the mode it was made in: undone while planning when made there, and in
 *   the step when made there.
 * Every field of the doc is given one of these in `FIELD_MODES`, so a new field has to be
 * placed when it is added.
 * The tag is kept against the entry object itself. The store never copies an entry: undo
 * and redo move the same object from one stack to the other, so its tag goes with it, and
 * a tag dies with its entry (`replaceDoc` drops both stacks). A commit that folds into the
 * step before it (a run of nudges) and `mergeLast` both make one new entry out of older
 * ones; that entry is a wall edit if any part of it was.
 *
 * GATING. History stays linear: only the newest step not yet undone can be undone, and
 * that is never reordered. So the rule is simply that Undo is REFUSED while the next entry
 * belongs to the other mode, and likewise Redo. Outside wall history, undo stops at the wall
 * edits under the pieces ("Open Room or Wall features to undo changes to the wall."); with
 * wall history open, it stops at an edit made outside the step. One exception: a planning
 * entry that touches only the pieces, the groups, the look or My frames (`changesOnlyPieces`)
 * can be undone and redone with wall history open too, since the pieces can be changed in
 * every step. No wall rule changes: a wall entry is still refused outside wall history.
 * Nothing is lost: switching mode makes the step available.
 *
 * No React here. `useHistoryModes.ts` has the app's one instance and the hook.
 */
import type { WallDoc } from '../doc/types';
import type { DocState, DocStore, HistoryEntry } from './docStore';

export type HistoryMode = 'wall' | 'planning';

export type HistoryDirection = 'undo' | 'redo';

/** The one thing this needs from the wall-edit store: whether wall history is open (the room or wall-features step). */
export interface WallOpenStore {
  getState(): { readonly open: boolean };
}

/**
 * Which mode a change to each field of the doc belongs to:
 * - `wall`: the wall, its trim, the spacing rules (the ceiling margin among them) and wall
 *   features. A commit that touches any of these is a wall edit, wherever it came from.
 * - `planning`: none at present. A commit that touches nothing but `planning` fields
 *   (besides `updatedAt`) is a planning edit, wherever it came from.
 * - `either`: the mode the commit was made in decides (pieces, groups, the name, the areas, ...).
 */
export const FIELD_MODES: Readonly<Record<keyof WallDoc, HistoryMode | 'either'>> = {
  schemaVersion: 'either',
  // Set only by Finish, through `amend`, which is never an undo step.
  setup: 'either',
  id: 'either',
  name: 'either',
  createdAt: 'either',
  updatedAt: 'either',
  displayUnit: 'either',
  look: 'either',
  wall: 'wall',
  constraints: 'wall',
  fixtures: 'wall',
  items: 'either',
  itemOrder: 'either',
  unplaced: 'either',
  unplacedOrder: 'either',
  groups: 'either',
  areas: 'either',
  areaOrder: 'either',
  zone: 'either',
  hangGuide: 'either',
  positionRefs: 'either',
};

const modeOfField = (field: string | number | undefined): HistoryMode | 'either' | undefined =>
  typeof field === 'string' && Object.hasOwn(FIELD_MODES, field) ? FIELD_MODES[field as keyof WallDoc] : undefined;

/** Whether the entry's patches change the wall, its trim, the spacing rules or a wall feature. */
export function changesWall(entry: Pick<HistoryEntry, 'patches'>): boolean {
  return entry.patches.some((patch) => patch.path.length === 0 || modeOfField(patch.path[0]) === 'wall');
}

/** The fields that hold the pieces, the groups, the look and My frames. */
const PIECE_FIELDS: ReadonlySet<string> = new Set<keyof WallDoc>(['items', 'itemOrder', 'unplaced', 'unplacedOrder', 'groups', 'look']);

/**
 * Whether the entry changes the pieces, the groups, the look or My frames and nothing else of
 * note: `updatedAt` is only the time, and a piece's own position reference (`positionRefs`, by
 * its id: `isPiece`) goes with the piece. Such an entry is a planning edit whatever step was
 * open when it was made.
 */
export function changesOnlyPieces(entry: Pick<HistoryEntry, 'patches'>, isPiece: (id: string) => boolean = () => false): boolean {
  const ofNote = entry.patches.filter((patch) => patch.path[0] !== 'updatedAt');
  return (
    ofNote.length > 0 &&
    ofNote.every((patch) => {
      const field = patch.path[0];
      if (field === 'positionRefs') return typeof patch.path[1] === 'string' && isPiece(patch.path[1]);
      return typeof field === 'string' && PIECE_FIELDS.has(field);
    })
  );
}

/**
 * Whether the entry changes `planning` fields and nothing else of note: `updatedAt` is only
 * the time, and an area's own position reference (`positionRefs`, by its id: `isArea`) goes
 * with the areas, so it counts as `planning` only while the areas do. With no field
 * `planning` at present (the areas are `either`), this is false for every entry.
 */
export function changesOnlyPlan(entry: Pick<HistoryEntry, 'patches'>, isArea: (id: string) => boolean = () => false): boolean {
  const ofNote = entry.patches.filter((patch) => patch.path[0] !== 'updatedAt');
  const areaRef = (patch: (typeof ofNote)[number]): boolean => patch.path[0] === 'positionRefs' && typeof patch.path[1] === 'string' && isArea(patch.path[1]);
  return ofNote.length > 0 && ofNote.every((patch) => (areaRef(patch) ? FIELD_MODES.areas : modeOfField(patch.path[0])) === 'planning');
}

export const REFUSALS: Record<HistoryMode, Record<HistoryDirection, string>> = {
  // The next step is a wall edit, and wall history is not open.
  wall: { undo: 'Open Room or Wall features to undo changes to the wall.', redo: 'Open Room or Wall features to redo changes to the wall.' },
  // The next step is a planning edit, and wall history is open.
  // That may be a piece, an area, the look or the name: anything changed outside the step.
  planning: { undo: 'Leave this step to undo changes made outside it.', redo: 'Leave this step to redo changes made outside it.' },
};

export interface HistoryModes {
  /** The mode the app is in: `wall` while wall history is open. */
  currentMode(): HistoryMode;
  /** The mode of an entry. One made before this was watching is judged by what it changes. */
  modeOf(entry: HistoryEntry): HistoryMode;
  /** The mode of the next step to undo or redo, or null when there is none. */
  nextMode(direction: HistoryDirection): HistoryMode | null;
  /** True when there is a step to undo and it belongs to the current mode (or touches only the pieces: see GATING). */
  canUndoNow(): boolean;
  canRedoNow(): boolean;
  /**
   * Why Undo (or Redo) is refused though there is a step: the sentence for the tooltip.
   * Null when it is allowed, and when there is simply nothing to undo.
   */
  whyNot(direction: HistoryDirection): string | null;
  /** Undoes one step if that is allowed. False when it was refused or there was nothing. */
  undo(): boolean;
  redo(): boolean;
  /** Stops watching the store. */
  dispose(): void;
}

export function createHistoryModes(doc: DocStore, wallEdit: WallOpenStore): HistoryModes {
  const tags = new WeakMap<HistoryEntry, HistoryMode>();
  const currentMode = (): HistoryMode => (wallEdit.getState().open ? 'wall' : 'planning');
  const modeOf = (entry: HistoryEntry): HistoryMode => tags.get(entry) ?? (changesWall(entry) ? 'wall' : 'planning');
  /** Planning entries that touch only the pieces, groups, look or My frames, noted when tagged: these go in either mode. */
  const piecesOnly = new WeakSet<HistoryEntry>();
  const onlyPieces = (entry: HistoryEntry): boolean => {
    if (tags.has(entry)) return piecesOnly.has(entry);
    // One made before this was watching: judged by what it changes, against the doc as it is.
    const { doc: now } = doc.getState();
    return changesOnlyPieces(entry, (id) => Object.hasOwn(now.items, id) || Object.hasOwn(now.unplaced, id));
  };

  /** Tags the entry a change to the store has just put on top of the undo stack, if it is a new one. */
  const watch = (next: DocState, prev: DocState): void => {
    if (next.undoStack === prev.undoStack) return;
    const top = next.undoStack.at(-1);
    // Undo and redo move entries that are tagged already; `replaceDoc` leaves none.
    if (top === undefined || tags.has(top) || prev.undoStack.includes(top) || prev.redoStack.includes(top)) return;
    // The older entries this one was made out of: the step a nudge folded into, or the
    // steps `mergeLast` joined. (An entry pushed off the far end by the limit is not one.)
    const absorbed = prev.undoStack.slice(next.undoStack.length - 1).filter((entry) => !next.undoStack.includes(entry));
    // `mergeLast` does not touch the doc: nothing was committed, so the mode now says nothing.
    const committed = next.doc !== prev.doc;
    // With wall history open, an edit counts as a wall edit unless it touches only the pieces,
    // the groups, the look or My frames: those are undone while planning, wherever they were made.
    const isArea = (id: string): boolean => Object.hasOwn(prev.doc.areas, id) || Object.hasOwn(next.doc.areas, id);
    const isPiece = (id: string): boolean =>
      [prev.doc, next.doc].some((d) => Object.hasOwn(d.items, id) || Object.hasOwn(d.unplaced, id));
    const inWall = currentMode() === 'wall' && !changesOnlyPlan(top, isArea) && !changesOnlyPieces(top, isPiece);
    const wall = absorbed.some((entry) => modeOf(entry) === 'wall') || (committed && (changesWall(top) || inWall));
    tags.set(top, wall ? 'wall' : 'planning');
    if (!wall && changesOnlyPieces(top, isPiece)) piecesOnly.add(top);
  };
  const dispose = doc.subscribe(watch);

  const next = (direction: HistoryDirection): HistoryEntry | undefined => (direction === 'undo' ? doc.getState().undoStack : doc.getState().redoStack).at(-1);
  const nextMode = (direction: HistoryDirection): HistoryMode | null => {
    const entry = next(direction);
    return entry === undefined ? null : modeOf(entry);
  };
  /** Whether the next step may be taken now: it belongs to the current mode, or is a pieces-only planning step with wall history open. */
  const allowed = (direction: HistoryDirection): boolean => {
    const entry = next(direction);
    if (entry === undefined) return false;
    const mode = modeOf(entry);
    return mode === currentMode() || (mode === 'planning' && onlyPieces(entry));
  };
  const whyNot = (direction: HistoryDirection): string | null => {
    const mode = nextMode(direction);
    return mode === null || allowed(direction) ? null : REFUSALS[mode][direction];
  };

  return {
    currentMode,
    modeOf,
    nextMode,
    canUndoNow: () => allowed('undo'),
    canRedoNow: () => allowed('redo'),
    whyNot,
    undo() {
      if (!allowed('undo')) return false;
      doc.getState().undo();
      return true;
    },
    redo() {
      if (!allowed('redo')) return false;
      doc.getState().redo();
      return true;
    },
    dispose,
  };
}

const instances = new WeakMap<DocStore, { wallEdit: WallOpenStore; modes: HistoryModes }>();

/**
 * The history modes of a document store: made, and set watching, the first time it is asked
 * for, and the same one after that. Ask before the first commit (the app does, when its
 * stores are made), so that every entry is tagged as it is committed.
 */
export function historyModesFor(doc: DocStore, wallEdit: WallOpenStore): HistoryModes {
  const existing = instances.get(doc);
  if (existing !== undefined && existing.wallEdit === wallEdit) return existing.modes;
  existing?.modes.dispose();
  const modes = createHistoryModes(doc, wallEdit);
  instances.set(doc, { wallEdit, modes });
  return modes;
}
