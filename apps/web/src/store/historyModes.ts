/**
 * Undo history, partitioned by mode (G5). The document store keeps one linear history of
 * patches and knows nothing of Edit wall; this module, beside it, says which entries are
 * WALL edits and which are PLANNING edits, and refuses an undo or redo that would cross
 * from one to the other.
 *
 * TAGGING. Every undo entry gets a mode when it is made:
 * - `wall`: committed while the wall was open for editing (Edit wall, or onboarding's room
 *   step), or changing the wall, its trim, the spacing rules or a wall feature wherever it
 *   was committed from (`doc.wall`, `doc.constraints`, `doc.fixtures`);
 * - `planning`: everything else. Layout and keep-clear areas (`doc.areas`, `doc.areaOrder`)
 *   are part of the plan, not of the wall: a commit that changes nothing but areas (adding,
 *   moving, resizing, renaming or removing one, its layout settings, the suggested areas) is
 *   a planning edit wherever it was committed from, so it is undone while planning.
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
 * belongs to the other mode, and likewise Redo. In planning, undo stops at the wall edits
 * under the pieces ("Open Edit wall to undo changes to the wall."); with the wall open, it
 * stops at an edit to the pieces. Nothing is lost: switching mode makes the step available.
 *
 * No React here. `useHistoryModes.ts` has the app's one instance and the hook.
 */
import type { WallDoc } from '../doc/types';
import type { DocState, DocStore, HistoryEntry } from './docStore';

export type HistoryMode = 'wall' | 'planning';

export type HistoryDirection = 'undo' | 'redo';

/** The one thing this needs from the wall-edit store: whether the wall is open for editing. */
export interface WallOpenStore {
  getState(): { readonly open: boolean };
}

/**
 * Which mode a change to each field of the doc belongs to:
 * - `wall`: the wall, its trim, the spacing rules (the ceiling margin among them) and wall
 *   features. A commit that touches any of these is a wall edit, wherever it came from.
 * - `planning`: the areas. A commit that touches nothing else (besides `updatedAt`) is a
 *   planning edit, wherever it came from.
 * - `either`: the mode the commit was made in decides (pieces, groups, the name, ...).
 */
export const FIELD_MODES: Readonly<Record<keyof WallDoc, HistoryMode | 'either'>> = {
  schemaVersion: 'either',
  id: 'either',
  name: 'either',
  createdAt: 'either',
  updatedAt: 'either',
  displayUnit: 'either',
  wall: 'wall',
  constraints: 'wall',
  fixtures: 'wall',
  items: 'either',
  itemOrder: 'either',
  groups: 'either',
  areas: 'planning',
  areaOrder: 'planning',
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

/**
 * Whether the entry changes the areas and nothing else of note: `updatedAt` is only the time,
 * and an area's own position reference (`positionRefs`, by its id: `isArea`) is the area's.
 */
export function changesOnlyPlan(entry: Pick<HistoryEntry, 'patches'>, isArea: (id: string) => boolean = () => false): boolean {
  const ofNote = entry.patches.filter((patch) => patch.path[0] !== 'updatedAt');
  return (
    ofNote.length > 0 &&
    ofNote.every((patch) => modeOfField(patch.path[0]) === 'planning' || (patch.path[0] === 'positionRefs' && typeof patch.path[1] === 'string' && isArea(patch.path[1])))
  );
}

export const REFUSALS: Record<HistoryMode, Record<HistoryDirection, string>> = {
  // The next step is a wall edit, and the wall is not open.
  wall: { undo: 'Open Edit wall to undo changes to the wall.', redo: 'Open Edit wall to redo changes to the wall.' },
  // The next step is an edit to the pieces, and the wall is open.
  planning: { undo: 'Close Edit wall to undo changes to your pieces.', redo: 'Close Edit wall to redo changes to your pieces.' },
};

export interface HistoryModes {
  /** The mode the app is in: `wall` while the wall is open for editing. */
  currentMode(): HistoryMode;
  /** The mode of an entry. One made before this was watching is judged by what it changes. */
  modeOf(entry: HistoryEntry): HistoryMode;
  /** The mode of the next step to undo or redo, or null when there is none. */
  nextMode(direction: HistoryDirection): HistoryMode | null;
  /** True when there is a step to undo and it belongs to the current mode. */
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
    const wall =
      absorbed.some((entry) => modeOf(entry) === 'wall') ||
      (committed && (changesWall(top) || (currentMode() === 'wall' && !changesOnlyPlan(top, (id) => Object.hasOwn(prev.doc.areas, id) || Object.hasOwn(next.doc.areas, id)))));
    tags.set(top, wall ? 'wall' : 'planning');
  };
  const dispose = doc.subscribe(watch);

  const next = (direction: HistoryDirection): HistoryEntry | undefined => (direction === 'undo' ? doc.getState().undoStack : doc.getState().redoStack).at(-1);
  const nextMode = (direction: HistoryDirection): HistoryMode | null => {
    const entry = next(direction);
    return entry === undefined ? null : modeOf(entry);
  };
  const allowed = (direction: HistoryDirection): boolean => nextMode(direction) === currentMode();
  const whyNot = (direction: HistoryDirection): string | null => {
    const mode = nextMode(direction);
    return mode === null || mode === currentMode() ? null : REFUSALS[mode][direction];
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
