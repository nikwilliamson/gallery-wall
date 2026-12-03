/**
 * UI state that is not part of the document and is never undone (docs/PLAN.md section 2.3):
 * the canvas viewport, the selection and the entered group.
 * No React here: this is a vanilla Zustand store. See `useUiStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Point, Viewport } from '../canvas/viewport';
import { EMPTY_FILTER, type CatalogFilter } from '../doc/catalog';
import type { FillRunState } from '../doc/fillMessages';
import type { Orientation } from '../doc/framing';
import type { LayoutFitFailure, LayoutSummary } from '../doc/layoutMessages';
import type { RowAlign, StraightLines } from '../doc/toLayoutRequest';
import type { AreaId, FixtureId, GroupId, ItemId, LayoutMode, Sx } from '../doc/types';
import type { AlignTarget, DistributeBy } from '../interaction/arrange';
import { NO_SCALE_CUE, sameScaleCue, type ScaleCuePrefs } from './scaleCuePrefs';

/** What can be selected: a gallery item, a wall feature, a group, or a layout or keep-clear area (always alone). */
export type SelectableId = ItemId | FixtureId | GroupId | AreaId;

export type { AlignTarget, DistributeBy } from '../interaction/arrange';

/**
 * Where auto-distribute stands. `revision` is the doc store's revision the outcome belongs
 * to: once the doc has changed again, the message is about a wall that no longer exists
 * and the panel stops showing it. `groupId` is set on a group run (A-15): its outcome
 * shows in that group's inspector, and a run on the wall shows in "Arrange automatically".
 * A run along a shelf (LAYOUT-12) carries the shelf's id there in the same way, and shows
 * in the shelf's inspector, and one inside a layout area carries the area's id, for the area's.
 */
export type LayoutRunState =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly mode: LayoutMode; readonly since: number; readonly groupId?: LayoutRunOwner }
  | { readonly status: 'done'; readonly summary: LayoutSummary; readonly revision: number; readonly groupId?: LayoutRunOwner }
  | { readonly status: 'failed'; readonly failure: LayoutFitFailure; readonly revision: number; readonly groupId?: LayoutRunOwner }
  | { readonly status: 'error'; readonly mode: LayoutMode | null; readonly message: string; readonly revision: number; readonly groupId?: LayoutRunOwner };

/** Whose inspector a run's outcome shows in: a group, a shelf or a layout area. */
export type LayoutRunOwner = GroupId | ItemId | AreaId;

export const LAYOUT_IDLE: LayoutRunState = { status: 'idle' };

export interface UiState {
  /** Null until the canvas has been measured and the wall fitted to it. */
  readonly viewport: Viewport | null;
  /**
   * Selected items, fixtures and groups in the order they were picked, or one area on its
   * own: plain ids, told apart by which part of the doc has them (see `interaction/selection.ts`).
   */
  readonly selection: readonly SelectableId[];
  /**
   * The key object (SNAP-3): the selected piece or group the others align to, which itself
   * stays put. Set by clicking a piece of a multi-selection once more; any change to the
   * selection clears it. Null: align to the selection's bounds.
   */
  readonly keyObjectId: ItemId | GroupId | null;
  /**
   * A sentence the canvas shows over the wall: why the last command was refused ("Groups
   * nest one level deep…"). It goes when the selection next changes or a command clears it.
   */
  readonly notice: string | null;
  /** What a single piece aligns against: the whole wall, or the layout area inside its margins. A preference, so `reset` keeps it. */
  readonly alignTarget: AlignTarget;
  /** What Distribute makes equal: the gaps between pieces, or the spacing of their centers. A preference, so `reset` keeps it. */
  readonly distributeBy: DistributeBy;
  /** The group whose members are directly selectable (GROUP-2), or null at wall level. */
  readonly enteredGroupId: GroupId | null;
  /** Which way up the library hands out its pieces. A preference, so `reset` keeps it. */
  readonly libraryOrientation: Orientation;
  /** Which of the library's frame tabs is open: retailers' frames, or the standard sizes. A preference, so `reset` keeps it. */
  readonly libraryFrameTab: 'real' | 'any';
  /**
   * What the frame picker shows: its search and filters. Fill the wall draws from the same
   * frames. A preference, so `reset` keeps it.
   */
  readonly catalogFilter: CatalogFilter;
  /** The finish the shopper chose on a product's tile, by product key (`CatalogProduct.key`): kept for the session, so `reset` keeps it. */
  readonly chosenFinishes: Readonly<Record<string, string>>;
  /**
   * How far the last duplicate put its copies from their originals (SEL-6), in wall units:
   * set by an Alt-drag or by Cmd/Ctrl+D, and what the next Cmd/Ctrl+D repeats. Null until
   * the first duplicate on this wall.
   */
  readonly lastDuplicateOffset: Point | null;
  /** The auto-distribute run in flight, or how the last one ended. */
  readonly layout: LayoutRunState;
  /** The Fill the wall run in flight, or how the last one ended. */
  readonly fill: FillRunState;
  /** The gap auto-distribute uses, when it is not the wall's minimum gap. It never changes the wall's own rule. */
  readonly layoutGap: Sx | null;
  /** Grid: a different gap across and up, or null for one gap. */
  readonly layoutGridGaps: { readonly x: Sx; readonly y: Sx } | null;
  /** Row: which edges line up. A preference, so `reset` keeps it. */
  readonly layoutRowAlign: RowAlign;
  /** Salon: how much rows and columns that line up count ("Straight lines"). A preference, so `reset` keeps it. */
  readonly layoutStraightLines: StraightLines;
  /** Whether "Arrange automatically" is unfolded while a single piece is selected. A preference, so `reset` keeps it. */
  readonly layoutPanelOpen: boolean;
  /**
   * The scale cue (WALL-6) for the wall that is open: which one shows, and where each was
   * dragged to. Kept per wall in localStorage (`scaleCuePrefs.ts`), so `reset` leaves it alone.
   */
  readonly scaleCue: ScaleCuePrefs;
  /** Whether the keyboard shortcuts dialog is showing. */
  readonly shortcutsOpen: boolean;

  setScaleCue(prefs: ScaleCuePrefs): void;
  setShortcutsOpen(open: boolean): void;
  setLayout(state: LayoutRunState): void;
  setFill(state: FillRunState): void;
  setLayoutGap(gap: Sx | null): void;
  setLayoutGridGaps(gaps: { readonly x: Sx; readonly y: Sx } | null): void;
  setLayoutRowAlign(align: RowAlign): void;
  setLayoutStraightLines(lines: StraightLines): void;
  setLayoutPanelOpen(open: boolean): void;
  setViewport(viewport: Viewport): void;
  /** Applies `change` to the current viewport. Does nothing before the first fit. */
  updateViewport(change: (viewport: Viewport) => Viewport): void;
  /** Replaces the selection. A selection that actually changes drops the key object. */
  setSelection(ids: readonly SelectableId[]): void;
  /**
   * Makes `id` the key object, or, if it is the key object already, clears that. Ignored
   * unless `id` is one of several selected pieces.
   */
  toggleKeyObject(id: ItemId | GroupId): void;
  setNotice(notice: string | null): void;
  setAlignTarget(target: AlignTarget): void;
  setDistributeBy(by: DistributeBy): void;
  setEnteredGroup(id: GroupId | null): void;
  setLibraryOrientation(orientation: Orientation): void;
  setLibraryFrameTab(tab: 'real' | 'any'): void;
  setCatalogFilter(filter: CatalogFilter): void;
  chooseFinish(productKey: string, finish: string): void;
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
    notice: null,
    alignTarget: 'area',
    distributeBy: 'gaps',
    enteredGroupId: null,
    libraryOrientation: 'portrait',
    libraryFrameTab: 'real',
    catalogFilter: EMPTY_FILTER,
    chosenFinishes: {},
    lastDuplicateOffset: null,
    layout: LAYOUT_IDLE,
    fill: { status: 'idle' },
    layoutGap: null,
    layoutGridGaps: null,
    layoutRowAlign: 'center',
    layoutStraightLines: 'some',
    layoutPanelOpen: false,
    scaleCue: NO_SCALE_CUE,
    shortcutsOpen: false,

    setScaleCue(prefs) {
      if (!sameScaleCue(prefs, get().scaleCue)) set({ scaleCue: { kind: prefs.kind, person: prefs.person, sofa: prefs.sofa } });
    },
    setShortcutsOpen(open) {
      if (open !== get().shortcutsOpen) set({ shortcutsOpen: open });
    },
    setLayout(state) {
      set({ layout: state });
    },
    setFill(state) {
      set({ fill: state });
    },
    setLayoutGap(gap) {
      if (gap !== get().layoutGap) set({ layoutGap: gap });
    },
    setLayoutGridGaps(gaps) {
      set({ layoutGridGaps: gaps === null ? null : { x: gaps.x, y: gaps.y } });
    },
    setLayoutRowAlign(align) {
      if (align !== get().layoutRowAlign) set({ layoutRowAlign: align });
    },
    setLayoutStraightLines(lines) {
      if (lines !== get().layoutStraightLines) set({ layoutStraightLines: lines });
    },
    setLayoutPanelOpen(open) {
      if (open !== get().layoutPanelOpen) set({ layoutPanelOpen: open });
    },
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
      set({ selection: ids.filter((id, i) => ids.indexOf(id) === i), keyObjectId: null, notice: null });
    },
    setNotice(notice) {
      if (notice !== get().notice) set({ notice });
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
      if (id !== get().enteredGroupId) set({ enteredGroupId: id });
    },
    setLibraryOrientation(orientation) {
      if (orientation !== get().libraryOrientation) set({ libraryOrientation: orientation });
    },
    setLibraryFrameTab(tab) {
      if (tab !== get().libraryFrameTab) set({ libraryFrameTab: tab });
    },
    setCatalogFilter(filter) {
      if (filter !== get().catalogFilter) set({ catalogFilter: filter });
    },
    chooseFinish(productKey, finish) {
      if (get().chosenFinishes[productKey] !== finish) set({ chosenFinishes: { ...get().chosenFinishes, [productKey]: finish } });
    },
    setLastDuplicateOffset(offset) {
      set({ lastDuplicateOffset: offset === null ? null : { x: offset.x, y: offset.y } });
    },
    reset() {
      set({
        viewport: null,
        selection: [],
        keyObjectId: null,
        notice: null,
        enteredGroupId: null,
        lastDuplicateOffset: null,
        layout: LAYOUT_IDLE,
        fill: { status: 'idle' },
        layoutGap: null,
        layoutGridGaps: null,
        shortcutsOpen: false,
      });
    },
  }));
}
