import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { FixtureId, ItemId, WallDoc } from '../doc/types';
import { beginGesture } from '../interaction/gesture';
import { IDLE, reduce, type InteractionEvent, type InteractionState, type PointerTarget } from '../interaction/machine';
import { collisionPreviewer } from '../interaction/preview';
import { sceneOf } from '../interaction/scene';
import { resolveClickTarget } from '../interaction/selection';
import { readoutsFor, snapThreshold } from '../interaction/snap';
import { duplicatePieces, movePieces } from '../store/actions/selection';
import { docStore } from '../store/useDocStore';
import { transientStore } from '../store/useTransientStore';
import { uiStore } from '../store/useUiStore';
import { snapHeldOff, watchSnapModifier } from './snapModifier';
import { screenToWall, type Point, type Size } from './viewport';

export interface CanvasPointerHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  onPointerLeave(e: ReactPointerEvent<HTMLElement>): void;
}

/** The id of the item or fixture under the pointer, read from the `data-kind` / `data-id` the layers render. */
function idAt(e: ReactPointerEvent<HTMLElement>): string | null {
  const hit = e.target instanceof Element ? e.target.closest('[data-kind="item"], [data-kind="fixture"]') : null;
  return hit?.getAttribute('data-id') ?? null;
}

/** What a press here is on. Every click goes through `resolveClickTarget`. */
function targetAt(e: ReactPointerEvent<HTMLElement>): PointerTarget {
  const raw = idAt(e);
  const id = raw === null ? null : resolveClickTarget(docStore.getState().doc, uiStore.getState(), raw);
  return id === null ? { kind: 'empty' } : { kind: 'piece', id };
}

/**
 * Selecting and moving items and fixtures with the primary pointer: mouse, pen or one
 * finger (the canvas is `touch-action: none`, so a one-finger drag arrives as pointer
 * events: on a piece it moves it, on empty wall it draws the marquee; A-22). All the
 * decisions are made by the pure reducer in `interaction/machine.ts`; this turns DOM events
 * into its events and carries out its effects: selection goes to the UI store, the drag
 * and marquee previews to the transient store, and the finished move or copy to the doc as
 * one commit.
 *
 * `enabled` is false while a pan owns the primary button (space held).
 */
export function useCanvasPointer(view: Size | null, enabled: boolean): CanvasPointerHandlers {
  const state = useRef<InteractionState>(IDLE);
  const pointer = useRef<number | null>(null);
  const endGesture = useRef<(() => void) | null>(null);
  /** The collision preview of the drag in flight, made when it starts (see `collisionPreviewer`). */
  const collisions = useRef<{ ids: readonly string[]; doc: WallDoc; at: ReturnType<typeof collisionPreviewer> } | null>(null);
  /** Where the pointer last was, so the drag can be worked out again when only a key changed. */
  const lastMove = useRef<{ screen: Point; wall: Point } | null>(null);
  /** Cmd/Ctrl is held: the drag keeps to the grid and ignores the guides. */
  const snapOff = useRef(false);

  /** How far a guide pulls right now, in wall units, or null while snapping is off. */
  const snapNow = (): number | null => {
    const viewport = uiStore.getState().viewport;
    return snapOff.current || viewport === null ? null : snapThreshold(viewport.zoom);
  };

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type === 'select') uiStore.getState().setSelection(effect.ids as Array<ItemId | FixtureId>);
      else if (effect.type === 'move') movePieces(docStore, effect.ids, effect.delta);
      else if (effect.type === 'duplicate') duplicatePieces(docStore, uiStore, effect.ids, effect.delta);
    }
    const transient = transientStore.getState();
    if (next.mode === 'moving') {
      const set = { ids: next.ids, floorBound: next.floorBound, copy: next.copy };
      // `ids` is the same array for the whole drag; the doc only changes under one if it is undone mid-drag.
      const doc = docStore.getState().doc;
      if (collisions.current?.ids !== next.ids || collisions.current.doc !== doc) {
        collisions.current = { ids: next.ids, doc, at: collisionPreviewer(doc, set) };
      }
      transient.setMove({ set, offset: next.delta, collisions: collisions.current.at(next.delta) });
      const { snap, box, delta, guides } = next;
      transient.setSnap(
        snap === null || box === null
          ? null
          : { guides, readouts: readoutsFor({ ...box, x: box.x + delta.x, y: box.y + delta.y }, snap.statics, snap.wall, guides) },
      );
    } else {
      collisions.current = null;
      transient.setMove(null);
      transient.setSnap(null);
    }
    transient.setMarquee(next.mode === 'marquee' ? next.rect : null);
  };

  // A gesture left in flight (the canvas unmounting mid-drag) must not leave a preview behind.
  useEffect(
    () => () => {
      endGesture.current?.();
      const transient = transientStore.getState();
      transient.setMove(null);
      transient.setSnap(null);
      transient.setMarquee(null);
      transient.setHoverLocked(null);
    },
    [],
  );

  const points = (e: ReactPointerEvent<HTMLElement>): { screen: Point; wall: Point } | null => {
    const viewport = uiStore.getState().viewport;
    if (view === null || viewport === null) return null;
    const box = e.currentTarget.getBoundingClientRect();
    const screen = { x: e.clientX - box.left, y: e.clientY - box.top };
    return { screen, wall: screenToWall(viewport, view, screen) };
  };

  const finish = (e: ReactPointerEvent<HTMLElement>, type: 'up' | 'cancel'): void => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    lastMove.current = null;
    endGesture.current?.();
    endGesture.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dispatch({ type });
  };

  /** A locked piece under an idle pointer shows its lock badge (LOCK-2). */
  const hover = (e: ReactPointerEvent<HTMLElement>): void => {
    const id = idAt(e);
    const item = id === null ? undefined : docStore.getState().doc.items[id as ItemId];
    transientStore.getState().setHoverLocked(item?.locked === true ? item.id : null);
  };

  return {
    onPointerDown(e) {
      if (!enabled || e.button !== 0 || pointer.current !== null) return;
      const at = points(e);
      if (at === null) return;
      dispatch({
        type: 'down',
        ...at,
        target: targetAt(e),
        mods: { shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey, alt: e.altKey },
        selection: uiStore.getState().selection,
        scene: sceneOf(docStore.getState().doc),
      });
      if (state.current.mode === 'idle') return;
      pointer.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      snapOff.current = snapHeldOff(e);
      // Escape cancels the gesture; the pointer is still down, and what it does next is ignored.
      const endEscape = beginGesture(() => dispatch({ type: 'cancel' }));
      // Pressing or letting go of Cmd/Ctrl mid-drag turns snapping off or on where the pointer is.
      const endKeys = watchSnapModifier((off) => {
        if (off === snapOff.current) return;
        snapOff.current = off;
        if (lastMove.current !== null) dispatch({ type: 'move', ...lastMove.current, snap: snapNow() });
      });
      endGesture.current = () => {
        endKeys();
        endEscape();
      };
    },
    onPointerMove(e) {
      if (pointer.current === null) return hover(e);
      if (pointer.current !== e.pointerId) return;
      const at = points(e);
      if (at === null) return;
      snapOff.current = snapHeldOff(e);
      lastMove.current = at;
      dispatch({ type: 'move', ...at, snap: snapNow() });
    },
    onPointerUp: (e) => finish(e, 'up'),
    onPointerCancel: (e) => finish(e, 'cancel'),
    onPointerLeave() {
      transientStore.getState().setHoverLocked(null);
    },
  };
}
