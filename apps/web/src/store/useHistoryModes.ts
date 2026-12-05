import { wallEditStore, useWallEditStore } from '../wallEdit/useWallEditStore';
import { historyModesFor, type HistoryModes } from './historyModes';
import { docStore, useDocStore } from './useDocStore';

/**
 * The app's history modes (G5): which undo entries are wall edits and which are planning
 * edits, and whether Undo and Redo are allowed just now. Made with the stores, before
 * anything is committed, so every entry is tagged as it is made.
 */
export const historyModes: HistoryModes = historyModesFor(docStore, wallEditStore);

export interface HistoryGate {
  /** There is a step, and it belongs to the mode the app is in. */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** There is a step but it belongs to the other mode: the sentence that says how to get to it. */
  readonly undoRefusal: string | null;
  readonly redoRefusal: string | null;
  readonly undoLabel: string | undefined;
  readonly redoLabel: string | undefined;
}

/** Subscribes a component to what Undo and Redo can do now. It follows the two stacks and whether the wall is open. */
export function useHistoryGate(): HistoryGate {
  const undoTop = useDocStore((s) => s.undoStack.at(-1));
  const redoTop = useDocStore((s) => s.redoStack.at(-1));
  // Read so the component follows wall history opening and closing (the room and wall-features steps); the answers come from `historyModes`.
  useWallEditStore((s) => s.open);
  return {
    canUndo: historyModes.canUndoNow(),
    canRedo: historyModes.canRedoNow(),
    undoRefusal: historyModes.whyNot('undo'),
    redoRefusal: historyModes.whyNot('redo'),
    undoLabel: undoTop?.label,
    redoLabel: redoTop?.label,
  };
}
