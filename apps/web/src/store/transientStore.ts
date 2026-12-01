/**
 * In-flight gestures (docs/PLAN.md section 2.3). A drag writes its preview here on each
 * pointer move and commits to the doc once, on release: one undo step, and autosave stays
 * quiet during the gesture. No React here; see `useTransientStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Point } from '../canvas/viewport';

/** Something being dragged: where its left/bottom corner (a fixture's body) would land. */
export interface MovePreview {
  readonly id: string;
  readonly to: Point;
}

/** Kept under its M1.2 name for the fixture layer. */
export type FixtureMovePreview = MovePreview;

/** A library piece being dragged over the canvas: the outline it would occupy if dropped now. */
export interface PlacingPreview {
  readonly pieceId: string;
  readonly shape: 'rect' | 'round' | 'oval';
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

export interface TransientState {
  readonly fixtureMove: MovePreview | null;
  readonly itemMove: MovePreview | null;
  readonly placing: PlacingPreview | null;
  setFixtureMove(preview: MovePreview | null): void;
  setItemMove(preview: MovePreview | null): void;
  setPlacing(preview: PlacingPreview | null): void;
}

export type TransientStore = StoreApi<TransientState>;

const sameMove = (a: MovePreview | null, b: MovePreview | null): boolean =>
  a === b || (a !== null && b !== null && a.id === b.id && a.to.x === b.to.x && a.to.y === b.to.y);

const samePlacing = (a: PlacingPreview | null, b: PlacingPreview | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.pieceId === b.pieceId &&
    a.shape === b.shape &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.w === b.rect.w &&
    a.rect.h === b.rect.h);

export function createTransientStore(): TransientStore {
  return createStore<TransientState>()((set, get) => ({
    fixtureMove: null,
    itemMove: null,
    placing: null,
    // Pointer moves arrive faster than the preview changes, so an unchanged one is not a new state.
    setFixtureMove(preview) {
      if (!sameMove(get().fixtureMove, preview)) set({ fixtureMove: preview });
    },
    setItemMove(preview) {
      if (!sameMove(get().itemMove, preview)) set({ itemMove: preview });
    },
    setPlacing(preview) {
      if (!samePlacing(get().placing, preview)) set({ placing: preview });
    },
  }));
}
