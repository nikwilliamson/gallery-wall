/**
 * The document store (docs/PLAN.md section 2.3). It holds only the `WallDoc`; every change
 * goes through `commit`, which records Immer patches so undo and redo are exact.
 * No React here: this is a vanilla Zustand store. See `useDocStore.ts` for the hook.
 */
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { WallDoc } from '../doc/types';

enablePatches();

/** Undo entries kept; the oldest is dropped beyond this (A-16). */
export const UNDO_LIMIT = 200;

export interface HistoryEntry {
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inversePatches: readonly Patch[];
}

export interface DocState {
  readonly doc: WallDoc;
  /** Oldest first; the last entry is the next one to undo. */
  readonly undoStack: readonly HistoryEntry[];
  /** The last entry is the next one to redo. */
  readonly redoStack: readonly HistoryEntry[];
  /** Goes up by one each time `doc` changes (commit, undo, redo, replaceDoc). */
  readonly revision: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;

  /**
   * Applies `recipe` to a draft of the doc as one undo step. A recipe that changes nothing
   * is ignored. `doc.updatedAt` is set as part of the same step, so undo restores it too.
   */
  commit(label: string, recipe: (draft: Draft<WallDoc>) => void): void;
  undo(): void;
  redo(): void;
  /** Swaps in another doc (load, import, new) and clears both history stacks. */
  replaceDoc(doc: WallDoc): void;
}

export type DocStore = StoreApi<DocState>;

export interface DocStoreDeps {
  /** Clock for `updatedAt`, as an ISO string. */
  now?: () => string;
}

export function createDocStore(initial: WallDoc, deps: DocStoreDeps = {}): DocStore {
  const now = deps.now ?? (() => new Date().toISOString());

  return createStore<DocState>()((set, get) => ({
    doc: initial,
    undoStack: [],
    redoStack: [],
    revision: 0,
    canUndo: false,
    canRedo: false,

    commit(label, recipe) {
      const { doc, undoStack, revision } = get();
      const [changed, patches, inversePatches] = produceWithPatches(doc, (draft) => {
        // Braces matter: a value returned from an Immer recipe would replace the doc.
        recipe(draft);
      });
      if (patches.length === 0) return;

      const [next, stampPatches, stampInverse] = produceWithPatches(changed, (draft) => {
        draft.updatedAt = now();
      });
      const entry: HistoryEntry = {
        label,
        patches: [...patches, ...stampPatches],
        // Inverse patches undo in reverse order: the timestamp first, then the edit.
        inversePatches: [...stampInverse, ...inversePatches],
      };
      set({
        doc: next,
        undoStack: [...undoStack, entry].slice(-UNDO_LIMIT),
        redoStack: [],
        revision: revision + 1,
        canUndo: true,
        canRedo: false,
      });
    },

    undo() {
      const { doc, undoStack, redoStack, revision } = get();
      const entry = undoStack.at(-1);
      if (entry === undefined) return;
      const remaining = undoStack.slice(0, -1);
      set({
        doc: applyPatches(doc, entry.inversePatches),
        undoStack: remaining,
        redoStack: [...redoStack, entry],
        revision: revision + 1,
        canUndo: remaining.length > 0,
        canRedo: true,
      });
    },

    redo() {
      const { doc, undoStack, redoStack, revision } = get();
      const entry = redoStack.at(-1);
      if (entry === undefined) return;
      const remaining = redoStack.slice(0, -1);
      set({
        doc: applyPatches(doc, entry.patches),
        undoStack: [...undoStack, entry],
        redoStack: remaining,
        revision: revision + 1,
        canUndo: true,
        canRedo: remaining.length > 0,
      });
    },

    replaceDoc(doc) {
      set({
        doc,
        undoStack: [],
        redoStack: [],
        revision: get().revision + 1,
        canUndo: false,
        canRedo: false,
      });
    },
  }));
}
