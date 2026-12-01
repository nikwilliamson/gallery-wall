/**
 * In-flight gestures (docs/PLAN.md section 2.3). A drag writes its preview here on each
 * pointer move and commits to the doc once, on release: one undo step, and autosave stays
 * quiet during the gesture. No React here; see `useTransientStore.ts` for the hook.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Box, Point } from '../canvas/viewport';
import type { Severity } from '../doc/collisions';

/**
 * The pieces a drag is moving. This object is the same one from the first frame of a drag
 * to the last, so what is drawn from it is drawn once; only `moveOffset` changes per frame.
 */
export interface MoveSet {
  /** Item and fixture ids. In a copy drag these are the originals, which stay where they are. */
  readonly ids: readonly string[];
  /** Those of `ids` that slide along the floor only (doors): they ignore the offset's y. */
  readonly floorBound: readonly string[];
  /** An Alt-drag: copies of `ids` are what moves. */
  readonly copy: boolean;
}

/** A library piece being dragged over the canvas: the outline it would occupy if dropped now. */
export interface PlacingPreview {
  readonly pieceId: string;
  readonly shape: 'rect' | 'round' | 'oval';
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** What a drag in progress looks like right now. */
export interface MovePreview {
  readonly set: MoveSet;
  /** How far the set is from where it started, in wall units (+y up). */
  readonly offset: Point;
  /** The worst collision of each item with the set where it is now, by item id (a copy's is `previewCopyId(original)`). */
  readonly collisions: ReadonlyMap<string, Severity>;
}

export interface TransientState {
  /** The pieces being dragged, or null. */
  readonly moving: MoveSet | null;
  readonly moveOffset: Point;
  /** Collisions as they would be if the drag ended now. Null when nothing is being dragged. */
  readonly moveCollisions: ReadonlyMap<string, Severity> | null;
  /** The marquee being drawn, in wall coordinates. */
  readonly marquee: Box | null;
  /** The locked piece under the pointer, which shows its lock (LOCK-2). */
  readonly hoverLockedId: string | null;
  readonly placing: PlacingPreview | null;

  /** Sets or clears the drag preview. `moving` keeps its identity while the set is the same one. */
  setMove(preview: MovePreview | null): void;
  setMarquee(marquee: Box | null): void;
  setHoverLocked(id: string | null): void;
  setPlacing(preview: PlacingPreview | null): void;
}

export type TransientStore = StoreApi<TransientState>;

const ZERO: Point = { x: 0, y: 0 };

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

const sameSet = (a: MoveSet | null, b: MoveSet): boolean =>
  a !== null && a.copy === b.copy && sameList(a.ids, b.ids) && sameList(a.floorBound, b.floorBound);

const sameMap = <V>(a: ReadonlyMap<string, V> | null, b: ReadonlyMap<string, V>): boolean => {
  if (a === null || a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
};

const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

const samePlacing = (a: PlacingPreview | null, b: PlacingPreview | null): boolean =>
  a === b || (a !== null && b !== null && a.pieceId === b.pieceId && a.shape === b.shape && sameBox(a.rect, b.rect));

export function createTransientStore(): TransientStore {
  return createStore<TransientState>()((set, get) => ({
    moving: null,
    moveOffset: ZERO,
    moveCollisions: null,
    marquee: null,
    hoverLockedId: null,
    placing: null,

    // Pointer moves arrive faster than a preview changes, so each part is replaced only
    // when it differs: subscribers to one part are not woken by another.
    setMove(preview) {
      const current = get();
      if (preview === null) {
        if (current.moving !== null) set({ moving: null, moveOffset: ZERO, moveCollisions: null });
        return;
      }
      const next: { -readonly [K in 'moving' | 'moveOffset' | 'moveCollisions']?: TransientState[K] } = {};
      if (!sameSet(current.moving, preview.set)) next.moving = preview.set;
      if (current.moveOffset.x !== preview.offset.x || current.moveOffset.y !== preview.offset.y) {
        next.moveOffset = { x: preview.offset.x, y: preview.offset.y };
      }
      if (!sameMap(current.moveCollisions, preview.collisions)) next.moveCollisions = preview.collisions;
      if (Object.keys(next).length > 0) set(next);
    },
    setMarquee(marquee) {
      if (!sameBox(get().marquee, marquee)) set({ marquee });
    },
    setHoverLocked(id) {
      if (get().hoverLockedId !== id) set({ hoverLockedId: id });
    },
    setPlacing(preview) {
      if (!samePlacing(get().placing, preview)) set({ placing: preview });
    },
  }));
}
