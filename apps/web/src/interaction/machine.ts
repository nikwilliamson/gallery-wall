/**
 * The canvas pointer state machine (docs/PLAN.md section 2.4): a pure reducer over
 * normalized pointer events. No DOM and no stores; the canvas and the library feed it
 * events and carry out the effects it returns, so it is unit-tested on its own.
 *
 * It covers three gestures: click to select a fixture or an item (or empty wall to clear),
 * drag to move one of them, and drag a piece out of the library onto the wall
 * (`placingFromLibrary`). M1.4 extends the same reducer with multi-select and the marquee.
 */
import type { Point } from '../canvas/viewport';

/** A press becomes a drag once the pointer has travelled this far on screen. */
export const DRAG_THRESHOLD_PX = 3;

/** How one object may be dragged. Built by the caller from the doc when the press starts. */
export interface DragSpec {
  /** The position being moved (wall coordinates) as it was when the press started. */
  readonly origin: Point;
  /** `'x'` keeps `origin.y`: a door stays on the floor. */
  readonly axes: 'x' | 'xy';
  /** Limits for the moved position. Where `max` is below `min`, `min` wins. */
  readonly min: Point;
  readonly max: Point;
  /** The moved position lands on multiples of this (2 = 1/8"). */
  readonly quantum: number;
}

/** A width and height in wall units. */
export interface PieceSize {
  readonly w: number;
  readonly h: number;
}

export type PointerTarget =
  | { readonly kind: 'fixture'; readonly id: string; readonly drag: DragSpec }
  /** `drag` is null for a locked item: it can be selected but not moved (SEL-1). */
  | { readonly kind: 'item'; readonly id: string; readonly drag: DragSpec | null }
  /** A press on a library entry. The piece is placed centred on the pointer, on `quantum`. */
  | { readonly kind: 'library'; readonly pieceId: string; readonly size: PieceSize; readonly quantum: number }
  | { readonly kind: 'empty' };

export type InteractionEvent =
  | { readonly type: 'down'; readonly screen: Point; readonly wall: Point; readonly target: PointerTarget }
  /**
   * `onCanvas` is false while the pointer is somewhere a library piece can't be dropped
   * (still over the library, or anywhere else outside the canvas). Absent means true.
   */
  | { readonly type: 'move'; readonly screen: Point; readonly wall: Point; readonly onCanvas?: boolean }
  | { readonly type: 'up' }
  | { readonly type: 'cancel' };

/** What kind of thing a drag is moving. */
export type MovableKind = 'fixture' | 'item';

export type InteractionState =
  | { readonly mode: 'idle' }
  /** Pointer is down on something draggable but has not moved past the threshold. */
  | {
      readonly mode: 'pressing';
      readonly kind: MovableKind;
      readonly id: string;
      readonly drag: DragSpec;
      readonly startScreen: Point;
      readonly startWall: Point;
    }
  /** Dragging. `position` is where the object would land if released now. */
  | {
      readonly mode: 'moving';
      readonly kind: MovableKind;
      readonly id: string;
      readonly drag: DragSpec;
      readonly startWall: Point;
      readonly position: Point;
    }
  /**
   * A library entry is held. Until the pointer passes the threshold (`dragging` false) it
   * may still be a click. After that, `position` is the left/bottom corner the piece would
   * get if released now, or null while the pointer is off the canvas.
   */
  | {
      readonly mode: 'placingFromLibrary';
      readonly pieceId: string;
      readonly size: PieceSize;
      readonly quantum: number;
      readonly startScreen: Point;
      readonly dragging: boolean;
      readonly position: Point | null;
    };

export type InteractionEffect =
  /** Replace the selection. */
  | { readonly type: 'select'; readonly ids: readonly string[] }
  /** Commit a finished drag: one undo step. */
  | { readonly type: 'move'; readonly kind: MovableKind; readonly id: string; readonly to: Point }
  /** Add a library piece with its left/bottom corner at `to`: one undo step. */
  | { readonly type: 'place'; readonly pieceId: string; readonly to: Point };

export interface Reduction {
  readonly state: InteractionState;
  readonly effects: readonly InteractionEffect[];
}

export const IDLE: InteractionState = { mode: 'idle' };

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/** Where a drag that started at `startWall` puts the object when the pointer is at `wall`. */
export function dragPosition(drag: DragSpec, startWall: Point, wall: Point): Point {
  const along = (origin: number, delta: number, min: number, max: number): number =>
    clamp(Math.round((origin + delta) / drag.quantum) * drag.quantum, min, max);
  return {
    x: along(drag.origin.x, wall.x - startWall.x, drag.min.x, drag.max.x),
    y: drag.axes === 'x' ? drag.origin.y : along(drag.origin.y, wall.y - startWall.y, drag.min.y, drag.max.y),
  };
}

/**
 * The left/bottom corner that centres a piece of `size` on the pointer at `wall`, on the
 * `quantum` grid. Nothing limits it: a piece may be dropped anywhere on the canvas (A-7).
 */
export function placePosition(size: PieceSize, quantum: number, wall: Point): Point {
  // `+ 0` turns a rounded -0 into 0.
  const snap = (n: number): number => Math.round(n / quantum) * quantum + 0;
  return { x: snap(wall.x - size.w / 2), y: snap(wall.y - size.h / 2) };
}

const stay = (state: InteractionState): Reduction => ({ state, effects: [] });

const travelled = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.y - from.y);

export function reduce(state: InteractionState, event: InteractionEvent): Reduction {
  switch (event.type) {
    case 'down': {
      // A second pointer going down mid-gesture is ignored.
      if (state.mode !== 'idle') return stay(state);
      const { target } = event;
      if (target.kind === 'empty') return { state: IDLE, effects: [{ type: 'select', ids: [] }] };
      if (target.kind === 'library') {
        const { pieceId, size, quantum } = target;
        return stay({
          mode: 'placingFromLibrary',
          pieceId,
          size,
          quantum,
          startScreen: event.screen,
          dragging: false,
          position: null,
        });
      }
      const { kind, id, drag } = target;
      const select: InteractionEffect = { type: 'select', ids: [id] };
      // A locked item is selected and that is all.
      if (drag === null) return { state: IDLE, effects: [select] };
      return {
        state: { mode: 'pressing', kind, id, drag, startScreen: event.screen, startWall: event.wall },
        effects: [select],
      };
    }

    case 'move': {
      if (state.mode === 'idle') return stay(state);
      if (state.mode === 'placingFromLibrary') {
        if (!state.dragging && travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
        const position = event.onCanvas === false ? null : placePosition(state.size, state.quantum, event.wall);
        return stay({ ...state, dragging: true, position });
      }
      if (state.mode === 'pressing' && travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
      const { kind, id, drag, startWall } = state;
      return stay({ mode: 'moving', kind, id, drag, startWall, position: dragPosition(drag, startWall, event.wall) });
    }

    case 'up': {
      if (state.mode === 'placingFromLibrary') {
        // Released off the canvas, or never dragged (a click, which the library handles): nothing is added.
        const { pieceId, position } = state;
        return { state: IDLE, effects: position === null ? [] : [{ type: 'place', pieceId, to: position }] };
      }
      if (state.mode !== 'moving') return stay(IDLE);
      const { kind, id, drag, position } = state;
      const moved = position.x !== drag.origin.x || position.y !== drag.origin.y;
      return { state: IDLE, effects: moved ? [{ type: 'move', kind, id, to: position }] : [] };
    }

    case 'cancel':
      // The preview is dropped and nothing is committed.
      return stay(IDLE);
  }
}
