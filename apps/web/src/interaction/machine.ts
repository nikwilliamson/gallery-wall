/**
 * The canvas pointer state machine (docs/PLAN.md section 2.4): a pure reducer over
 * normalized pointer events. No DOM and no stores; the canvas feeds it events and carries
 * out the effects it returns, so it is unit-tested on its own.
 *
 * M1.2 covers one gesture: click to select a fixture (or empty wall to clear), and drag to
 * move one fixture. M1.4 extends the same reducer with items, multi-select and the marquee.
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

export type PointerTarget =
  | { readonly kind: 'fixture'; readonly id: string; readonly drag: DragSpec }
  | { readonly kind: 'empty' };

export type InteractionEvent =
  | { readonly type: 'down'; readonly screen: Point; readonly wall: Point; readonly target: PointerTarget }
  | { readonly type: 'move'; readonly screen: Point; readonly wall: Point }
  | { readonly type: 'up' }
  | { readonly type: 'cancel' };

export type InteractionState =
  | { readonly mode: 'idle' }
  /** Pointer is down on something draggable but has not moved past the threshold. */
  | {
      readonly mode: 'pressing';
      readonly id: string;
      readonly drag: DragSpec;
      readonly startScreen: Point;
      readonly startWall: Point;
    }
  /** Dragging. `position` is where the object would land if released now. */
  | {
      readonly mode: 'moving';
      readonly id: string;
      readonly drag: DragSpec;
      readonly startWall: Point;
      readonly position: Point;
    };

export type InteractionEffect =
  /** Replace the selection. */
  | { readonly type: 'select'; readonly ids: readonly string[] }
  /** Commit a finished drag: one undo step. */
  | { readonly type: 'move'; readonly id: string; readonly to: Point };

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

const stay = (state: InteractionState): Reduction => ({ state, effects: [] });

export function reduce(state: InteractionState, event: InteractionEvent): Reduction {
  switch (event.type) {
    case 'down': {
      // A second pointer going down mid-gesture is ignored.
      if (state.mode !== 'idle') return stay(state);
      if (event.target.kind === 'empty') return { state: IDLE, effects: [{ type: 'select', ids: [] }] };
      const { id, drag } = event.target;
      return {
        state: { mode: 'pressing', id, drag, startScreen: event.screen, startWall: event.wall },
        effects: [{ type: 'select', ids: [id] }],
      };
    }

    case 'move': {
      if (state.mode === 'idle') return stay(state);
      if (state.mode === 'pressing') {
        const travelled = Math.hypot(event.screen.x - state.startScreen.x, event.screen.y - state.startScreen.y);
        if (travelled < DRAG_THRESHOLD_PX) return stay(state);
      }
      const { id, drag, startWall } = state;
      return stay({ mode: 'moving', id, drag, startWall, position: dragPosition(drag, startWall, event.wall) });
    }

    case 'up': {
      if (state.mode !== 'moving') return stay(IDLE);
      const { id, drag, position } = state;
      const moved = position.x !== drag.origin.x || position.y !== drag.origin.y;
      return { state: IDLE, effects: moved ? [{ type: 'move', id, to: position }] : [] };
    }

    case 'cancel':
      // The preview is dropped and nothing is committed.
      return stay(IDLE);
  }
}
