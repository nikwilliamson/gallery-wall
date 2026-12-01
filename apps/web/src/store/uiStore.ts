/**
 * UI state that is not part of the document and is never undone (docs/PLAN.md section 2.3):
 * the canvas viewport, the selection and the entered group.
 * No React here: this is a vanilla Zustand store. See `useUiStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Point, Viewport } from '../canvas/viewport';
import type { Orientation } from '../doc/framing';
import type { FixtureId, GroupId, ItemId } from '../doc/types';

export type SelectableId = ItemId | FixtureId | GroupId;

export interface UiState {
  /** Null until the canvas has been measured and the wall fitted to it. */
  readonly viewport: Viewport | null;
  /** Selected items and fixtures in the order they were picked: the last one clicked is last (the key object, M1.8). */
  readonly selection: readonly SelectableId[];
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
  setSelection(ids: readonly SelectableId[]): void;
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
      set({ selection: ids.filter((id, i) => ids.indexOf(id) === i) });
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
      set({ viewport: null, selection: [], enteredGroupId: null, lastDuplicateOffset: null });
    },
  }));
}
