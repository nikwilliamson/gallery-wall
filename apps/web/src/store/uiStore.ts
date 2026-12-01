/**
 * UI state that is not part of the document and is never undone (docs/PLAN.md section 2.3):
 * the canvas viewport, the selection and the entered group.
 * No React here: this is a vanilla Zustand store. See `useUiStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Viewport } from '../canvas/viewport';
import type { Orientation } from '../doc/framing';
import type { FixtureId, GroupId, ItemId } from '../doc/types';

export type SelectableId = ItemId | FixtureId | GroupId;

export interface UiState {
  /** Null until the canvas has been measured and the wall fitted to it. */
  readonly viewport: Viewport | null;
  readonly selection: readonly SelectableId[];
  /** The group whose members are directly selectable (GROUP-2), or null at wall level. */
  readonly enteredGroupId: GroupId | null;
  /** Which way up the library hands out its pieces. A preference, so `reset` keeps it. */
  readonly libraryOrientation: Orientation;

  setViewport(viewport: Viewport): void;
  /** Applies `change` to the current viewport. Does nothing before the first fit. */
  updateViewport(change: (viewport: Viewport) => Viewport): void;
  setSelection(ids: readonly SelectableId[]): void;
  setEnteredGroup(id: GroupId | null): void;
  setLibraryOrientation(orientation: Orientation): void;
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

    setViewport(viewport) {
      if (!sameViewport(get().viewport, viewport)) set({ viewport });
    },
    updateViewport(change) {
      const current = get().viewport;
      if (current !== null) get().setViewport(change(current));
    },
    setSelection(ids) {
      set({ selection: [...ids] });
    },
    setEnteredGroup(id) {
      set({ enteredGroupId: id });
    },
    setLibraryOrientation(orientation) {
      if (orientation !== get().libraryOrientation) set({ libraryOrientation: orientation });
    },
    reset() {
      set({ viewport: null, selection: [], enteredGroupId: null });
    },
  }));
}
