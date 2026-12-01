/**
 * In-flight gestures (docs/PLAN.md section 2.3). A drag writes its preview here on each
 * pointer move and commits to the doc once, on release: one undo step, and autosave stays
 * quiet during the gesture. No React here; see `useTransientStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Point } from '../canvas/viewport';

/** A fixture being dragged: where its body's left/bottom corner would land. */
export interface FixtureMovePreview {
  readonly id: string;
  readonly to: Point;
}

export interface TransientState {
  readonly fixtureMove: FixtureMovePreview | null;
  setFixtureMove(preview: FixtureMovePreview | null): void;
}

export type TransientStore = StoreApi<TransientState>;

export function createTransientStore(): TransientStore {
  return createStore<TransientState>()((set, get) => ({
    fixtureMove: null,
    setFixtureMove(preview) {
      const current = get().fixtureMove;
      const same =
        current === preview ||
        (current !== null &&
          preview !== null &&
          current.id === preview.id &&
          current.to.x === preview.to.x &&
          current.to.y === preview.to.y);
      if (!same) set({ fixtureMove: preview });
    },
  }));
}
