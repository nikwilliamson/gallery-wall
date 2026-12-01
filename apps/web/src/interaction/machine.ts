/**
 * The canvas pointer state machine (docs/PLAN.md section 2.4): a pure reducer over
 * normalized pointer events. No DOM and no stores; the canvas and the library feed it
 * events and carry out the effects it returns, so it is unit-tested on its own.
 *
 * Gestures:
 * - click a piece to select it; Shift- or Cmd/Ctrl-click to toggle it in or out; click a
 *   gallery item that is already one of several selected to make it the key object that
 *   the others align to (SNAP-3), and once more to let it go;
 * - drag a piece to move it and, if it is selected, everything movable selected with it;
 *   with Alt held when the press starts, the drag moves copies and leaves the originals;
 * - click empty wall to clear the selection, or drag from it to draw a marquee;
 * - a wall feature outside wall setup is part of the wall (the scene has it locked): a click
 *   selects it, and a drag that starts on it draws a marquee as on empty wall;
 * - drag a piece out of the library onto the wall (`placingFromLibrary`);
 * - drag one of the eight handles of the one selected, unlocked gallery item to resize it
 *   (`resizing`): Shift flips the aspect lock, Alt resizes about the centre, and the size
 *   snaps to the standard sizes and the dragged edges to the smart guides.
 *
 * A move or a library drag that includes gallery items snaps to smart guides (SNAP-1): the
 * snap index is built when the drag starts, and each `move` event says how far a line
 * pulls just then (`snap`), or that snapping is off (the modifier is held).
 */
import type { Rect, SnapGuide } from '@salon/geometry';
import type { Box, Point } from '../canvas/viewport';
import { boundsOf, dragDelta, moveLimits, type MoveLimits } from './move';
import { EMPTY_SCENE, type Scene } from './scene';
import { resizeDrag, type Handle, type ResizePiece } from './resize';
import { addIds, marqueeIds } from './selection';
import { snapContext, snapOffset, type SnapContext } from './snap';

/** A press becomes a drag (or a marquee) once the pointer has travelled this far on screen. */
export const DRAG_THRESHOLD_PX = 3;

/** A width and height in wall units. */
export interface PieceSize {
  readonly w: number;
  readonly h: number;
}

/** The modifier keys held when a press starts. */
export interface Mods {
  /** Shift: add to or take from the selection. */
  readonly shift: boolean;
  /** Cmd on a Mac, Ctrl elsewhere: the same as Shift. */
  readonly toggle: boolean;
  /** Alt/Option: the drag copies. */
  readonly alt: boolean;
}

export const NO_MODS: Mods = { shift: false, toggle: false, alt: false };

export type PointerTarget =
  /** An item or a fixture, already passed through `resolveClickTarget`. */
  | { readonly kind: 'piece'; readonly id: string }
  /** A press on a library entry. The piece is placed centred on the pointer, on `quantum`. */
  | { readonly kind: 'library'; readonly pieceId: string; readonly size: PieceSize; readonly quantum: number }
  /** A resize handle of the gallery item `id`. `piece` says how that item resizes (`resizePieceOf`). */
  | { readonly kind: 'handle'; readonly id: string; readonly handle: Handle; readonly piece: ResizePiece }
  | { readonly kind: 'empty' };

export type InteractionEvent =
  | {
      readonly type: 'down';
      readonly screen: Point;
      readonly wall: Point;
      readonly target: PointerTarget;
      /** Left out: no modifiers. */
      readonly mods?: Mods;
      /** The selection as the press starts. Left out: nothing selected. */
      readonly selection?: readonly string[];
      /** The wall as the press starts. A library press uses it only to snap. */
      readonly scene?: Scene;
    }
  /**
   * `onCanvas` is false while the pointer is somewhere a library piece can't be dropped
   * (still over the library, or anywhere else outside the canvas). Absent means true.
   */
  | {
      readonly type: 'move';
      readonly screen: Point;
      readonly wall: Point;
      readonly onCanvas?: boolean;
      /**
       * How far a guide pulls, in wall units (6 screen px at the current zoom). Null or
       * left out: no snapping, just the grid (Cmd/Ctrl is held).
       */
      readonly snap?: number | null;
      /** The keys held right now, which a resize reads on every frame. Left out: none. */
      readonly mods?: Pick<Mods, 'shift' | 'alt'>;
    }
  | { readonly type: 'up' }
  | { readonly type: 'cancel' };

export type InteractionState =
  | { readonly mode: 'idle' }
  /** Pointer is down on a piece and has not moved past the threshold. */
  | {
      readonly mode: 'pressing';
      readonly id: string;
      /** The selection as the press left it. */
      readonly selection: readonly string[];
      /** The piece was already selected when it was pressed, so a release may still change the selection. */
      readonly wasSelected: boolean;
      readonly additive: boolean;
      /** Alt was held: a drag from here copies. */
      readonly copy: boolean;
      readonly scene: Scene;
      readonly startScreen: Point;
      readonly startWall: Point;
    }
  /** Dragging. `delta` is how far every moving piece would go if released now. */
  | {
      readonly mode: 'moving';
      /** The pieces that move, back to front then fixtures. In a copy drag, the originals of the copies. */
      readonly ids: readonly string[];
      /** Those of `ids` that only slide along the floor (doors): they ignore `delta.y`. */
      readonly floorBound: readonly string[];
      readonly copy: boolean;
      readonly scene: Scene;
      readonly limits: MoveLimits;
      /** The corner of the pressed piece, which the grid is measured from. */
      readonly anchor: Point;
      readonly startWall: Point;
      readonly delta: Point;
      /** What the drag snaps to, or null if it does not snap (only fixtures are moving). */
      readonly snap: SnapContext | null;
      /** The bounding box of the moving pieces where the drag started: the box that snaps. */
      readonly box: Box | null;
      /** The guides the set is on at `delta`. */
      readonly guides: readonly SnapGuide[];
    }
  /**
   * Pointer is down on empty wall, or on a locked fixture (`clicked`), and has not moved
   * past the threshold.
   */
  | {
      readonly mode: 'pressingEmpty';
      /** The locked fixture under the press, which a release without a drag selects. */
      readonly clicked?: string;
      readonly base: readonly string[];
      readonly additive: boolean;
      readonly scene: Scene;
      readonly startScreen: Point;
      readonly startWall: Point;
    }
  /** Drawing a marquee. `rect` is in wall coordinates. */
  | {
      readonly mode: 'marquee';
      /** The selection when the marquee started: what Escape puts back, and what Shift adds to. */
      readonly base: readonly string[];
      readonly additive: boolean;
      readonly scene: Scene;
      readonly startWall: Point;
      readonly rect: Box;
      readonly selected: readonly string[];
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
      readonly snap: SnapContext | null;
      /** The guides the piece is on at `position`. */
      readonly guides: readonly SnapGuide[];
    }
  /**
   * A resize handle is held. Until the pointer passes the threshold (`dragging` false)
   * nothing shows. After that, `rect` is what the piece would be if released now.
   */
  | {
      readonly mode: 'resizing';
      readonly id: string;
      readonly handle: Handle;
      readonly piece: ResizePiece;
      readonly quantum: number;
      /** What the dragged edges snap to, or null if the scene carries nothing to snap to. */
      readonly snap: SnapContext | null;
      readonly startScreen: Point;
      readonly startWall: Point;
      readonly dragging: boolean;
      readonly rect: Rect;
      /** The guides the dragged edges are on at `rect`. */
      readonly guides: readonly SnapGuide[];
      /** The standard size `rect` is exactly, as it hangs (`11 × 14`), or null. */
      readonly sizeName: string | null;
    };

export type InteractionEffect =
  /** Replace the selection. */
  | { readonly type: 'select'; readonly ids: readonly string[] }
  /** Commit a finished drag: every piece in `ids` moves by `delta`, as one undo step. */
  | { readonly type: 'move'; readonly ids: readonly string[]; readonly delta: Point }
  /** Commit a finished Alt-drag: copies of `ids`, `delta` away from them, as one undo step. */
  | { readonly type: 'duplicate'; readonly ids: readonly string[]; readonly delta: Point }
  /** Add a library piece with its left/bottom corner at `to`: one undo step. */
  | { readonly type: 'place'; readonly pieceId: string; readonly to: Point }
  /** A plain click on a gallery item that is one of several selected: it becomes the key object, or stops being it. */
  | { readonly type: 'key'; readonly id: string }
  /** Commit a finished resize: the item `id` takes `rect`, as one undo step. */
  | { readonly type: 'resize'; readonly id: string; readonly rect: Rect };

export interface Reduction {
  readonly state: InteractionState;
  readonly effects: readonly InteractionEffect[];
}

export const IDLE: InteractionState = { mode: 'idle' };

/**
 * The left/bottom corner that centres a piece of `size` on the pointer at `wall`, on the
 * `quantum` grid. Nothing limits it: a piece may be dropped anywhere on the canvas (A-7).
 */
export function placePosition(size: PieceSize, quantum: number, wall: Point): Point {
  // `+ 0` turns a rounded -0 into 0.
  const snap = (n: number): number => Math.round(n / quantum) * quantum + 0;
  return { x: snap(wall.x - size.w / 2), y: snap(wall.y - size.h / 2) };
}

/** The box with `a` and `b` at opposite corners. */
export function boxBetween(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

const stay = (state: InteractionState): Reduction => ({ state, effects: [] });

const travelled = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.y - from.y);

const sameIds = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

type Pressing = Extract<InteractionState, { mode: 'pressing' }>;
type Moving = Extract<InteractionState, { mode: 'moving' }>;

const NO_GUIDES: readonly SnapGuide[] = [];

/** The drag's offset and guides with the pointer `travel` from where it went down. */
function dragTo(drag: Pick<Moving, 'limits' | 'anchor' | 'scene' | 'snap' | 'box'>, travel: Point, threshold: number | null | undefined): Pick<Moving, 'delta' | 'guides'> {
  const { limits, anchor, scene, snap, box } = drag;
  const delta = dragDelta(limits, anchor, travel, scene.quantum);
  if (snap === null || box === null || threshold === null || threshold === undefined) return { delta, guides: NO_GUIDES };
  const snapped = snapOffset(snap, box, delta, threshold, scene.quantum, limits);
  return { delta: snapped.offset, guides: snapped.guides };
}

/**
 * The drag a press turns into, or null if the pressed piece does not drag. A plain drag
 * moves every unlocked piece in the selection, and starts only from an unlocked one: a
 * locked piece selects but never moves (SEL-1), and outside wall setup the scene has every
 * fixture locked, so one selected along with gallery pieces stays behind. An Alt-drag
 * copies every gallery item in the selection, locked or not (the originals stay put either
 * way), and never a fixture.
 */
function startMoving(press: Pressing, wall: Point, threshold: number | null | undefined): InteractionState | null {
  const { scene, selection, copy, startWall } = press;
  const pressed = scene.pieces.find((p) => p.id === press.id);
  if (pressed === undefined) return null;
  if (copy ? pressed.kind !== 'item' : pressed.locked) return null;
  const movers = scene.pieces.filter((p) => selection.includes(p.id) && (copy ? p.kind === 'item' : !p.locked));
  const limits = moveLimits(movers, scene.wall);
  const anchor = { x: pressed.rect.x, y: pressed.rect.y };
  const ids = movers.map((m) => m.id);
  // Snapping is for hanging pieces: a drag of fixtures alone, or one that takes a door
  // along (which keeps to the floor, so the set does not move as one box), stays on the grid.
  const snaps = movers.some((m) => m.kind === 'item') && movers.every((m) => m.axes === 'xy');
  const drag = { limits, anchor, scene, snap: snaps ? snapContext(scene, ids, copy) : null, box: boundsOf(movers.map((m) => m.rect)) };
  return {
    mode: 'moving',
    ids,
    floorBound: movers.filter((m) => m.axes === 'x').map((m) => m.id),
    copy,
    startWall,
    ...drag,
    ...dragTo(drag, { x: wall.x - startWall.x, y: wall.y - startWall.y }, threshold),
  };
}

/** Where a held library piece would land with the pointer at `wall`, and the guides it is on there. */
function placeAt(state: Extract<InteractionState, { mode: 'placingFromLibrary' }>, wall: Point, threshold: number | null | undefined): { position: Point; guides: readonly SnapGuide[] } {
  const position = placePosition(state.size, state.quantum, wall);
  if (state.snap === null || threshold === null || threshold === undefined) return { position, guides: NO_GUIDES };
  const snapped = snapOffset(state.snap, { x: 0, y: 0, ...state.size }, position, threshold, state.quantum);
  return { position: snapped.offset, guides: snapped.guides };
}

/** The marquee stretched to the pointer, and the selection it makes if that has changed. */
function drawMarquee(
  from: Extract<InteractionState, { mode: 'pressingEmpty' | 'marquee' }>,
  before: readonly string[],
  wall: Point,
): Reduction {
  const { base, additive, scene, startWall } = from;
  const rect = boxBetween(startWall, wall);
  const hits = marqueeIds(scene, rect);
  const selected = additive ? addIds(base, hits) : hits;
  return {
    state: { mode: 'marquee', base, additive, scene, startWall, rect, selected },
    effects: sameIds(before, selected) ? [] : [{ type: 'select', ids: selected }],
  };
}

export function reduce(state: InteractionState, event: InteractionEvent): Reduction {
  switch (event.type) {
    case 'down': {
      // A second pointer going down mid-gesture is ignored.
      if (state.mode !== 'idle') return stay(state);
      const { target, mods = NO_MODS, selection = [], scene = EMPTY_SCENE } = event;
      const additive = mods.shift || mods.toggle;
      if (target.kind === 'empty') {
        // Nothing changes yet: a release clears the selection, a drag draws a marquee.
        return stay({
          mode: 'pressingEmpty',
          base: selection,
          additive,
          scene,
          startScreen: event.screen,
          startWall: event.wall,
        });
      }
      if (target.kind === 'handle') {
        // Handles are only drawn on an unlocked gallery item; a press that claims otherwise is ignored.
        const owner = scene.pieces.find((p) => p.id === target.id);
        if (owner === undefined || owner.kind !== 'item' || owner.locked) return stay(state);
        return stay({
          mode: 'resizing',
          id: target.id,
          handle: target.handle,
          piece: target.piece,
          quantum: scene.quantum,
          // Everything but the piece itself is a target.
          snap: snapContext(scene, [target.id], false),
          startScreen: event.screen,
          startWall: event.wall,
          dragging: false,
          rect: target.piece.rect,
          guides: NO_GUIDES,
          sizeName: null,
        });
      }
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
          // Everything on the wall is a target: nothing there is moving.
          snap: snapContext(scene, [], false),
          guides: NO_GUIDES,
        });
      }
      // A fixture the scene has locked (wall setup is closed) is part of the wall: nothing
      // changes yet. A release selects it as a click would; a drag draws a marquee.
      if (scene.pieces.some((p) => p.id === target.id && p.kind === 'fixture' && p.locked)) {
        return stay({
          mode: 'pressingEmpty',
          clicked: target.id,
          base: selection,
          additive,
          scene,
          startScreen: event.screen,
          startWall: event.wall,
        });
      }
      // An unselected piece is selected on the press, so a drag that follows moves it.
      // A selected one keeps the selection as it is until the release shows this was a click.
      const wasSelected = selection.includes(target.id);
      const next = wasSelected ? selection : additive ? [...selection, target.id] : [target.id];
      return {
        state: {
          mode: 'pressing',
          id: target.id,
          selection: next,
          wasSelected,
          additive,
          copy: mods.alt,
          scene,
          startScreen: event.screen,
          startWall: event.wall,
        },
        effects: wasSelected ? [] : [{ type: 'select', ids: next }],
      };
    }

    case 'move': {
      switch (state.mode) {
        case 'idle':
          return stay(state);
        case 'placingFromLibrary': {
          if (!state.dragging && travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
          if (event.onCanvas === false) return stay({ ...state, dragging: true, position: null, guides: NO_GUIDES });
          return stay({ ...state, dragging: true, ...placeAt(state, event.wall, event.snap) });
        }
        case 'resizing': {
          if (!state.dragging && travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
          const travel = { x: event.wall.x - state.startWall.x, y: event.wall.y - state.startWall.y };
          const { shift = false, alt = false } = event.mods ?? {};
          const resized = resizeDrag(state.piece, state.handle, travel, { shift, alt }, { context: state.snap, threshold: event.snap ?? null }, state.quantum);
          return stay({ ...state, dragging: true, ...resized });
        }
        case 'pressing': {
          if (travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
          return stay(startMoving(state, event.wall, event.snap) ?? state);
        }
        case 'moving': {
          const travel = { x: event.wall.x - state.startWall.x, y: event.wall.y - state.startWall.y };
          return stay({ ...state, ...dragTo(state, travel, event.snap) });
        }
        case 'pressingEmpty':
          if (travelled(state.startScreen, event.screen) < DRAG_THRESHOLD_PX) return stay(state);
          // The threshold is passed: this is a marquee from here on.
          return drawMarquee(state, state.base, event.wall);
        case 'marquee':
          return drawMarquee(state, state.selected, event.wall);
      }
      return stay(state);
    }

    case 'up': {
      switch (state.mode) {
        case 'placingFromLibrary': {
          // Released off the canvas, or never dragged (a click, which the library handles): nothing is added.
          const { pieceId, position } = state;
          return { state: IDLE, effects: position === null ? [] : [{ type: 'place', pieceId, to: position }] };
        }
        case 'resizing': {
          // A press that never became a drag, or one dragged back to where it started, changes nothing.
          const { id, rect, piece } = state;
          const same = rect.x === piece.rect.x && rect.y === piece.rect.y && rect.w === piece.rect.w && rect.h === piece.rect.h;
          return { state: IDLE, effects: !state.dragging || same ? [] : [{ type: 'resize', id, rect }] };
        }
        case 'pressing': {
          // A click on a piece that was already selected: with Shift it leaves the selection.
          // Without it the selection stays as it is, and if there is more than one piece in it
          // this gallery item becomes the key object, as in Illustrator (a fixture never does:
          // align leaves fixtures out). To get down to one piece, click empty wall first.
          const { id, selection, wasSelected, additive, scene } = state;
          if (!wasSelected) return stay(IDLE);
          if (additive) return { state: IDLE, effects: [{ type: 'select', ids: selection.filter((other) => other !== id) }] };
          const isItem = scene.pieces.some((p) => p.id === id && p.kind === 'item');
          return { state: IDLE, effects: selection.length > 1 && isItem ? [{ type: 'key', id }] : [] };
        }
        case 'moving': {
          const { ids, delta, copy } = state;
          if (ids.length === 0 || (delta.x === 0 && delta.y === 0)) return stay(IDLE);
          return { state: IDLE, effects: [{ type: copy ? 'duplicate' : 'move', ids, delta }] };
        }
        case 'pressingEmpty': {
          const { clicked, base, additive } = state;
          if (clicked !== undefined) {
            // A click on a locked fixture: it is selected alone, or with Shift toggled in or
            // out. One that is already selected stays as it is (a fixture is never the key object).
            const selected = base.includes(clicked);
            if (additive) return { state: IDLE, effects: [{ type: 'select', ids: selected ? base.filter((id) => id !== clicked) : [...base, clicked] }] };
            return { state: IDLE, effects: selected ? [] : [{ type: 'select', ids: [clicked] }] };
          }
          // A click on empty wall clears the selection; with Shift held it is left alone.
          return { state: IDLE, effects: additive || base.length === 0 ? [] : [{ type: 'select', ids: [] }] };
        }
        case 'marquee':
        case 'idle':
          return stay(IDLE);
      }
      return stay(IDLE);
    }

    case 'cancel':
      // The preview is dropped and nothing is committed. A marquee puts the selection back.
      if (state.mode === 'marquee' && !sameIds(state.selected, state.base)) {
        return { state: IDLE, effects: [{ type: 'select', ids: state.base }] };
      }
      return stay(IDLE);
  }
}
