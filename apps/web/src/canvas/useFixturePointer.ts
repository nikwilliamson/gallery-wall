import { sx } from '@salon/geometry';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { FixtureId } from '../doc/types';
import { fixtureDragSpec } from '../interaction/fixtureDrag';
import { IDLE, reduce, type InteractionEvent, type InteractionState, type PointerTarget } from '../interaction/machine';
import { moveFixture } from '../store/actions/fixtures';
import { docStore } from '../store/useDocStore';
import { transientStore } from '../store/useTransientStore';
import { uiStore } from '../store/useUiStore';
import { screenToWall, type Point, type Size } from './viewport';

export interface FixturePointerHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
}

/** The fixture under the pointer, read from the `data-kind` / `data-id` the layer renders. */
function targetAt(e: ReactPointerEvent<HTMLElement>): PointerTarget {
  const hit = e.target instanceof Element ? e.target.closest('[data-kind="fixture"]') : null;
  const id = hit?.getAttribute('data-id') ?? null;
  const doc = docStore.getState().doc;
  const fixture = id === null ? undefined : doc.fixtures[id as FixtureId];
  return fixture === undefined ? { kind: 'empty' } : { kind: 'fixture', id: fixture.id, drag: fixtureDragSpec(doc, fixture) };
}

/**
 * Selecting and moving fixtures with the primary pointer. All the decisions are made by
 * the pure reducer in `interaction/machine.ts`; this turns DOM events into its events and
 * carries out its effects: selection goes to the UI store, the drag preview to the
 * transient store, and the finished move to the doc as one commit.
 *
 * `enabled` is false while a pan owns the primary button (space held).
 */
export function useFixturePointer(view: Size | null, enabled: boolean): FixturePointerHandlers {
  const state = useRef<InteractionState>(IDLE);
  const pointer = useRef<number | null>(null);

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type === 'select') uiStore.getState().setSelection(effect.ids as FixtureId[]);
      else moveFixture(docStore, effect.id as FixtureId, { x: sx(effect.to.x), y: sx(effect.to.y) });
    }
    transientStore
      .getState()
      .setFixtureMove(next.mode === 'moving' ? { id: next.id, to: next.position } : null);
  };

  // A drag left in flight (the canvas unmounting mid-gesture) must not leave a preview behind.
  useEffect(() => () => transientStore.getState().setFixtureMove(null), []);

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
      if (target.kind === 'fixture') {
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
