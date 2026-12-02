/**
 * In-flight gestures (docs/PLAN.md section 2.3). A drag writes its preview here on each
 * pointer move and commits to the doc once, on release: one undo step, and autosave stays
 * quiet during the gesture. No React here; see `useTransientStore.ts` for the hook.
 */
import type { Rect, SnapGuide } from '@salon/geometry';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Box, Point } from '../canvas/viewport';
import type { Severity } from '../doc/collisions';
import type { MarkedReadout, MarkedReadouts } from '../interaction/snap';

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

/** What snapping shows for the gesture in flight (SNAP-1, SNAP-2). */
export interface SnapPreview {
  /** The guides the moving box is on. */
  readonly guides: readonly SnapGuide[];
  /** The gap on each side of the moving box, or null to show none. */
  readonly readouts: MarkedReadouts | null;
}

/** A resize in progress: the one piece being resized, as it would be if released now. */
export interface ResizePreview {
  readonly id: string;
  readonly rect: Rect;
  /** The standard size the piece is exactly at (`11 × 14`), or null. */
  readonly sizeName: string | null;
  /** Collisions as they would be if the resize ended now. */
  readonly collisions: ReadonlyMap<string, Severity>;
}

/** The piece being resized and the rect it is drawn at. The same object while neither changes. */
export interface Resizing {
  readonly id: string;
  readonly rect: Rect;
  readonly sizeName: string | null;
}

export interface TransientState {
  /** The pieces being dragged, or null. */
  readonly moving: MoveSet | null;
  readonly moveOffset: Point;
  /** Collisions as they would be if the drag ended now. Null when nothing is being dragged. */
  readonly moveCollisions: ReadonlyMap<string, Severity> | null;
  /** The piece being resized, or null. */
  readonly resizing: Resizing | null;
  /** Collisions as they would be if the resize ended now. Null when nothing is being resized. */
  readonly resizeCollisions: ReadonlyMap<string, Severity> | null;
  /** The marquee being drawn, in wall coordinates. */
  readonly marquee: Box | null;
  /** The locked piece under the pointer, which shows its lock (LOCK-2). */
  readonly hoverLockedId: string | null;
  /**
   * The item or wall feature under an idle mouse pointer (the object itself, not its group),
   * which hover-to-measure reads. Null during a gesture, off the wall and for touch.
   */
  readonly hoveredId: string | null;
  readonly placing: PlacingPreview | null;
  /** The smart guides the moving box is on right now. Empty when nothing is being dragged. */
  readonly guides: readonly SnapGuide[];
  /** The gaps around the moving box right now. Null when nothing is being dragged. */
  readonly readouts: MarkedReadouts | null;

  /** Sets or clears the drag preview. `moving` keeps its identity while the set is the same one. */
  setMove(preview: MovePreview | null): void;
  /** Sets or clears the resize preview. Each part keeps its identity while it is unchanged. */
  setResize(preview: ResizePreview | null): void;
  setMarquee(marquee: Box | null): void;
  setHoverLocked(id: string | null): void;
  setHovered(id: string | null): void;
  setPlacing(preview: PlacingPreview | null): void;
  /** Sets or clears the guides and gap readouts. Each keeps its identity while it is unchanged. */
  setSnap(preview: SnapPreview | null): void;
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

const NO_GUIDES: readonly SnapGuide[] = [];

const sameGuides = (a: readonly SnapGuide[], b: readonly SnapGuide[]): boolean =>
  a.length === b.length &&
  a.every((g, i) => {
    const o = b[i];
    return (
      o !== undefined &&
      g.axis === o.axis &&
      g.pos2 === o.pos2 &&
      g.kind === o.kind &&
      g.from === o.from &&
      g.to === o.to &&
      g.sourceId === o.sourceId &&
      g.edge === o.edge
    );
  });

const sameReadout = (a: MarkedReadout | undefined, b: MarkedReadout | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.distance === b.distance &&
    a.toId === b.toId &&
    a.toKind === b.toKind &&
    a.mark === b.mark &&
    a.from.x === b.from.x &&
    a.from.y === b.from.y &&
    a.to.x === b.to.x &&
    a.to.y === b.to.y);

const sameReadouts = (a: MarkedReadouts | null, b: MarkedReadouts | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    sameReadout(a.left, b.left) &&
    sameReadout(a.right, b.right) &&
    sameReadout(a.top, b.top) &&
    sameReadout(a.bottom, b.bottom));

export function createTransientStore(): TransientStore {
  return createStore<TransientState>()((set, get) => ({
    moving: null,
    moveOffset: ZERO,
    moveCollisions: null,
    resizing: null,
    resizeCollisions: null,
    marquee: null,
    hoverLockedId: null,
    hoveredId: null,
    placing: null,
    guides: NO_GUIDES,
    readouts: null,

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
    setResize(preview) {
      const current = get();
      if (preview === null) {
        if (current.resizing !== null) set({ resizing: null, resizeCollisions: null });
        return;
      }
      const next: { -readonly [K in 'resizing' | 'resizeCollisions']?: TransientState[K] } = {};
      const was = current.resizing;
      if (was === null || was.id !== preview.id || was.sizeName !== preview.sizeName || !sameBox(was.rect, preview.rect)) {
        next.resizing = { id: preview.id, rect: preview.rect, sizeName: preview.sizeName };
      }
      if (!sameMap(current.resizeCollisions, preview.collisions)) next.resizeCollisions = preview.collisions;
      if (Object.keys(next).length > 0) set(next);
    },
    setMarquee(marquee) {
      if (!sameBox(get().marquee, marquee)) set({ marquee });
    },
    setHoverLocked(id) {
      if (get().hoverLockedId !== id) set({ hoverLockedId: id });
    },
    setHovered(id) {
      if (get().hoveredId !== id) set({ hoveredId: id });
    },
    setPlacing(preview) {
      if (!samePlacing(get().placing, preview)) set({ placing: preview });
    },
    setSnap(preview) {
      const current = get();
      const guides = preview === null || preview.guides.length === 0 ? NO_GUIDES : preview.guides;
      const readouts = preview?.readouts ?? null;
      const next: { -readonly [K in 'guides' | 'readouts']?: TransientState[K] } = {};
      if (!sameGuides(current.guides, guides)) next.guides = guides;
      if (!sameReadouts(current.readouts, readouts)) next.readouts = readouts;
      if (Object.keys(next).length > 0) set(next);
    },
  }));
}
