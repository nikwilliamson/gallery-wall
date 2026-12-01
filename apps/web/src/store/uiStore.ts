/**
 * UI state that is not part of the document and is never undone (docs/PLAN.md section 2.3):
 * the canvas viewport, the selection and the entered group.
 * No React here: this is a vanilla Zustand store. See `useUiStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Point, Viewport } from '../canvas/viewport';
import type { Orientation } from '../doc/framing';
import type { FixtureId, GroupId, ItemId } from '../doc/types';
import type { AlignTarget, DistributeBy } from '../interaction/arrange';

export type SelectableId = ItemId | FixtureId | GroupId;

export type { AlignTarget, DistributeBy } from '../interaction/arrange';

export interface UiState {
  /** Null until the canvas has been measured and the wall fitted to it. */
  readonly viewport: Viewport | null;
  /** Selected items and fixtures in the order they were picked. */
  readonly selection: readonly SelectableId[];
  /**
   * The key object (SNAP-3): the selected piece the others align to, which itself stays
   * put. Set by clicking a piece of a multi-selection once more; any change to the
   * selection clears it. Null: align to the selection's bounds.
   */
  readonly keyObjectId: ItemId | null;
  /** What a single piece aligns against: the whole wall, or the layout area inside its margins. A preference, so `reset` keeps it. */
  readonly alignTarget: AlignTarget;
  /** What Distribute makes equal: the gaps between pieces, or the spacing of their centers. A preference, so `reset` keeps it. */
  readonly distributeBy: DistributeBy;
  /** The group whose members are directly selectable (GROUP-2), or null at wall level. */
  readonly enteredGroupId: GroupId | null;
  /** Which way up the library hands out its pieces. A preference, so `reset` keeps it. */
  readonly libraryOrientation: Orientation;
  /**
   * How far the last duplicate put its copies from their originals (SEL-6), in wall units:
   * set by an Alt-drag or by Cmd/Ctrl+D, and what the next Cmd/Ctrl+D repeats. Null until
   * the first duplicate on this wall.
   */
  readonly lastDuplicateOffset: Point | null;

  setViewport(viewport: Viewport): void;
  /** Applies `change` to the current viewport. Does nothing before the first fit. */
  updateViewport(change: (viewport: Viewport) => Viewport): void;
  /** Replaces the selection. A selection that actually changes drops the key object. */
  setSelection(ids: readonly SelectableId[]): void;
  /**
   * Makes `id` the key object, or, if it is the key object already, clears that. Ignored
   * unless `id` is one of several selected pieces.
   */
  toggleKeyObject(id: ItemId): void;
  setAlignTarget(target: AlignTarget): void;
  setDistributeBy(by: DistributeBy): void;
  setEnteredGroup(id: GroupId | null): void;
  setLibraryOrientation(orientation: Orientation): void;
  setLastDuplicateOffset(offset: Point | null): void;
  /** Back to the initial state, for when another doc is opened. */
  reset(): void;
}

export type UiStore = StoreApi<UiState>;

const sameViewport = (a: Viewport | null, b: Viewport): boolean =>
  a !== null && a.zoom === b.zoom && a.centre.x === b.centre.x && a.centre.y === b.centre.y;

export function createUiStore(): UiStore {
  return createStore<UiState>()((set, get) => ({
    viewport: null,
    selection: [],
    keyObjectId: null,
    alignTarget: 'area',
    distributeBy: 'gaps',
    enteredGroupId: null,
    libraryOrientation: 'portrait',
    lastDuplicateOffset: null,

    setViewport(viewport) {
      if (!sameViewport(get().viewport, viewport)) set({ viewport });
    },
    updateViewport(change) {
      const current = get().viewport;
      if (current !== null) get().setViewport(change(current));
    },
    setSelection(ids) {
      // The same ids in the same order are not a new selection: a marquee reports on every move.
      const current = get().selection;
      if (current.length === ids.length && current.every((id, i) => id === ids[i])) return;
      // An id is in a selection once.
      set({ selection: ids.filter((id, i) => ids.indexOf(id) === i), keyObjectId: null });
    },
    toggleKeyObject(id) {
      const { selection, keyObjectId } = get();
      if (selection.length < 2 || !selection.includes(id)) return;
      set({ keyObjectId: keyObjectId === id ? null : id });
    },
    setAlignTarget(target) {
      if (target !== get().alignTarget) set({ alignTarget: target });
    },
    setDistributeBy(by) {
      if (by !== get().distributeBy) set({ distributeBy: by });
    },
    setEnteredGroup(id) {
      set({ enteredGroupId: id });
    },
    setLibraryOrientation(orientation) {
      if (orientation !== get().libraryOrientation) set({ libraryOrientation: orientation });
    },
    setLastDuplicateOffset(offset) {
      set({ lastDuplicateOffset: offset === null ? null : { x: offset.x, y: offset.y } });
    },
    reset() {
      set({ viewport: null, selection: [], keyObjectId: null, enteredGroupId: null, lastDuplicateOffset: null });
    },
  }));
}
