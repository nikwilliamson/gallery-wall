import { sx } from '@salon/geometry';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { FixtureId, ItemId } from '../doc/types';
import { fixtureDragSpec } from '../interaction/fixtureDrag';
import { itemDragSpec } from '../interaction/itemDrag';
import { IDLE, reduce, type InteractionEvent, type InteractionState, type PointerTarget } from '../interaction/machine';
import { moveFixture } from '../store/actions/fixtures';
import { moveItem } from '../store/actions/items';
import { docStore } from '../store/useDocStore';
import { transientStore } from '../store/useTransientStore';
import { uiStore } from '../store/useUiStore';
import { screenToWall, type Point, type Size } from './viewport';

export interface CanvasPointerHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
}

/** The item or fixture under the pointer, read from the `data-kind` / `data-id` the layers render. */
function targetAt(e: ReactPointerEvent<HTMLElement>): PointerTarget {
  const hit = e.target instanceof Element ? e.target.closest('[data-kind="item"], [data-kind="fixture"]') : null;
  const id = hit?.getAttribute('data-id') ?? null;
  if (hit === null || id === null) return { kind: 'empty' };
  const doc = docStore.getState().doc;
  if (hit.getAttribute('data-kind') === 'item') {
    const item = doc.items[id as ItemId];
    return item === undefined ? { kind: 'empty' } : { kind: 'item', id: item.id, drag: itemDragSpec(doc, item) };
  }
  const fixture = doc.fixtures[id as FixtureId];
  return fixture === undefined ? { kind: 'empty' } : { kind: 'fixture', id: fixture.id, drag: fixtureDragSpec(doc, fixture) };
}

/**
 * Selecting and moving items and fixtures with the primary pointer. All the decisions are
 * made by the pure reducer in `interaction/machine.ts`; this turns DOM events into its
 * events and carries out its effects: selection goes to the UI store, the drag preview to
 * the transient store, and the finished move to the doc as one commit.
 *
 * `enabled` is false while a pan owns the primary button (space held).
 */
export function useCanvasPointer(view: Size | null, enabled: boolean): CanvasPointerHandlers {
  const state = useRef<InteractionState>(IDLE);
  const pointer = useRef<number | null>(null);

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type === 'select') {
        uiStore.getState().setSelection(effect.ids as Array<ItemId | FixtureId>);
      } else if (effect.type === 'move') {
        const to = { x: sx(effect.to.x), y: sx(effect.to.y) };
        if (effect.kind === 'item') moveItem(docStore, effect.id as ItemId, to);
        else moveFixture(docStore, effect.id as FixtureId, to);
      }
    }
    const preview = next.mode === 'moving' ? { id: next.id, to: next.position } : null;
    const transient = transientStore.getState();
    transient.setFixtureMove(next.mode === 'moving' && next.kind === 'fixture' ? preview : null);
    transient.setItemMove(next.mode === 'moving' && next.kind === 'item' ? preview : null);
  };

  // A drag left in flight (the canvas unmounting mid-gesture) must not leave a preview behind.
  useEffect(
    () => () => {
      transientStore.getState().setFixtureMove(null);
      transientStore.getState().setItemMove(null);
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
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dispatch({ type });
  };

  return {
    onPointerDown(e) {
      if (!enabled || e.button !== 0 || pointer.current !== null) return;
      const at = points(e);
      if (at === null) return;
      const target = targetAt(e);
      dispatch({ type: 'down', ...at, target });
      if (state.current.mode !== 'idle') {
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    },
    onPointerMove(e) {
      if (pointer.current !== e.pointerId) return;
      const at = points(e);
      if (at !== null) dispatch({ type: 'move', ...at });
    },
    onPointerUp: (e) => finish(e, 'up'),
    onPointerCancel: (e) => finish(e, 'cancel'),
  };
}
