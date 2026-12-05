/**
 * The document store (docs/PLAN.md section 2.3). It holds only the `WallDoc`; every edit
 * goes through `commit`, which records Immer patches so undo and redo are exact. The one
 * change that is not an edit (`amend`) leaves the history alone.
 * No React here: this is a vanilla Zustand store. See `useDocStore.ts` for the hook.
 */
import { applyPatches, enablePatches, produce, produceWithPatches, type Draft, type Patch } from 'immer';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { WallDoc } from '../doc/types';

enablePatches();

/** Undo entries kept; the oldest is dropped beyond this (A-16). */
export const UNDO_LIMIT = 200;

/** Commits sharing a `coalesceKey` fold into one undo step while each follows the last within this. */
export const COALESCE_WINDOW_MS = 500;

export interface CommitOptions {
  /**
   * Folds this commit into the previous undo step when that step was committed with the
   * same key no more than `COALESCE_WINDOW_MS` ago and is still the next one to undo.
   * A run of arrow-key nudges is one step this way. Left out, every commit is its own step.
   */
  readonly coalesceKey?: string;
}

export interface HistoryEntry {
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inversePatches: readonly Patch[];
}

/**
 * Whether every step in both history stacks changes only the display unit (`displayUnit`),
 * and so the history holds no work: true with both stacks empty. A unit switch is a view
 * choice, so start-again need not ask about it.
 */
export function historyIsOnlyUnitSwitches(state: Pick<DocState, 'undoStack' | 'redoStack'>): boolean {
  return [...state.undoStack, ...state.redoStack].every((entry) => entry.patches.every((patch) => patch.path[0] === 'displayUnit'));
}

export interface DocState {
  readonly doc: WallDoc;
  /** Oldest first; the last entry is the next one to undo. */
  readonly undoStack: readonly HistoryEntry[];
  /** The last entry is the next one to redo. */
  readonly redoStack: readonly HistoryEntry[];
  /** Goes up by one each time `doc` changes (commit, undo, redo, amend, replaceDoc). */
  readonly revision: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;

  /**
   * Applies `recipe` to a draft of the doc as one undo step. A recipe that changes nothing
   * is ignored. `doc.updatedAt` is stamped with the time of the change, as it is by `undo`
   * and `redo`: it says when the doc last changed, however it changed, so it is not part of
   * the undo step and undo never rewinds it.
   */
  commit(label: string, recipe: (draft: Draft<WallDoc>) => void, options?: CommitOptions): void;
  undo(): void;
  redo(): void;
  /**
   * Folds the last `count` undo steps into one, under `label`: one Undo then takes all of
   * them back, and one Redo puts them all on again. The doc is not touched. Does nothing
   * with fewer than two steps asked for, or fewer than `count` on the stack.
   */
  mergeLast(count: number, label: string): void;
  /**
   * Applies `recipe` to a draft of the doc with no undo step: the change is saved like any
   * other (the doc changes, `updatedAt` is stamped, `revision` goes up), but neither history
   * stack is touched, so Undo and Redo go on as they were. For a change that is not an edit
   * of the wall, such as Finish marking it set up (`setup`). The recipe must not change
   * anything an undo step's patches touch. A recipe that changes nothing is ignored.
   */
  amend(recipe: (draft: Draft<WallDoc>) => void): void;
  /** Swaps in another doc (load, import, new) and clears both history stacks. */
  replaceDoc(doc: WallDoc): void;
}

export type DocStore = StoreApi<DocState>;

export interface DocStoreDeps {
  /** Clock for `updatedAt`, as an ISO string. */
  now?: () => string;
  /** Clock for coalescing, in milliseconds. */
  nowMs?: () => number;
}

export function createDocStore(initial: WallDoc, deps: DocStoreDeps = {}): DocStore {
  const now = deps.now ?? (() => new Date().toISOString());
  const nowMs = deps.nowMs ?? (() => Date.now());
  /**
   * `doc` as changed just now. `updatedAt` orders the walls ("most recent" at start-up and
   * in Open recent), so every change stamps it, an undo or a redo as much as an edit, and it
   * never goes backwards: not when a step is undone, and not when the clock is set back.
   * The stamp is put on outside Immer's patches, so the history holds only the edits.
   */
  const stamped = (doc: WallDoc): WallDoc => {
    const at = now();
    return { ...doc, updatedAt: at > doc.updatedAt ? at : doc.updatedAt };
  };
  /** The undo entry the next commit with the same key may fold into, and when it was last added to. */
  let open: { key: string; at: number; entry: HistoryEntry } | null = null;

  return createStore<DocState>()((set, get) => ({
    doc: initial,
    undoStack: [],
    redoStack: [],
    revision: 0,
    canUndo: false,
    canRedo: false,

    commit(label, recipe, options = {}) {
      const { doc, undoStack, revision } = get();
      const [changed, patches, inversePatches] = produceWithPatches(doc, (draft) => {
        // Braces matter: a value returned from an Immer recipe would replace the doc.
        recipe(draft);
      });
      if (patches.length === 0) return;

      const next = stamped(changed);
      const { coalesceKey } = options;
      const at = nowMs();
      const last = undoStack.at(-1);
      // Still the top of the stack: nothing else was committed, and any undo has been redone.
      const fold =
        coalesceKey !== undefined && open !== null && open.key === coalesceKey && open.entry === last && at - open.at <= COALESCE_WINDOW_MS
          ? open.entry
          : null;
      const entry: HistoryEntry = {
        label: fold?.label ?? label,
        patches: [...(fold?.patches ?? []), ...patches],
        // Inverse patches undo in reverse order: the newest edit first.
        inversePatches: [...inversePatches, ...(fold?.inversePatches ?? [])],
      };
      open = coalesceKey === undefined ? null : { key: coalesceKey, at, entry };
      set({
        doc: next,
        undoStack: [...(fold === null ? undoStack : undoStack.slice(0, -1)), entry].slice(-UNDO_LIMIT),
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
        doc: stamped(applyPatches(doc, entry.inversePatches)),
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
        doc: stamped(applyPatches(doc, entry.patches)),
        undoStack: [...undoStack, entry],
        redoStack: remaining,
        revision: revision + 1,
        canUndo: true,
        canRedo: remaining.length > 0,
      });
    },

    mergeLast(count, label) {
      const { undoStack } = get();
      if (!Number.isInteger(count) || count < 2 || undoStack.length < count) return;
      const tail = undoStack.slice(-count);
      const entry: HistoryEntry = {
        label,
        patches: tail.flatMap((e) => e.patches),
        // Undone in reverse: the last step's inverse first.
        inversePatches: [...tail].reverse().flatMap((e) => e.inversePatches),
      };
      open = null;
      set({ undoStack: [...undoStack.slice(0, -count), entry] });
    },
    amend(recipe) {
      const { doc, revision } = get();
      const changed = produce(doc, (draft) => {
        // Braces matter, as in `commit`.
        recipe(draft);
      });
      if (changed === doc) return;
      set({ doc: stamped(changed), revision: revision + 1 });
    },

    replaceDoc(doc) {
      open = null;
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
