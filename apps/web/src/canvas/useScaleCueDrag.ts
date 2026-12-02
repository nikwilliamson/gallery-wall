import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { beginGesture } from '../interaction/gesture';
import { uiStore } from '../store/useUiStore';
import { clampCueX, cueX, type ScaleCueKind } from './scaleCue';

/** The pointer handlers return true when the event was the cue's, so the canvas leaves it at that. */
export interface ScaleCueDrag {
  /** Where the cue is being held mid-drag (its left edge, wall units), or null when it is at rest. */
  readonly previewX: number | null;
  onPointerDown(e: ReactPointerEvent<HTMLElement>): boolean;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): boolean;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): boolean;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): boolean;
}

/**
 * Dragging the scale cue along the floor. The cue follows the pointer as a preview and its
 * place is stored, as a preference of this wall, on release; Escape or a cancelled pointer
 * puts it back. It only ever moves sideways, and never leaves the wall. Nothing here
 * touches the document or the selection.
 */
export function useScaleCueDrag(wallWidth: number): ScaleCueDrag {
  const drag = useRef<{ pointerId: number; kind: ScaleCueKind; startClientX: number; startX: number; x: number } | null>(null);
  const endGesture = useRef<(() => void) | null>(null);
  const [previewX, setPreviewX] = useState<number | null>(null);

  const stop = (): void => {
    drag.current = null;
    endGesture.current?.();
    endGesture.current = null;
    setPreviewX(null);
  };
  useEffect(() => () => endGesture.current?.(), []);

  const finish = (e: ReactPointerEvent<HTMLElement>, keep: boolean): boolean => {
    const d = drag.current;
    if (d === null || d.pointerId !== e.pointerId) return false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    stop();
    if (keep && d.x !== d.startX) {
      const ui = uiStore.getState();
      ui.setScaleCue({ ...ui.scaleCue, [d.kind]: d.x });
    }
    return true;
  };

  return {
    previewX,
    onPointerDown(e) {
      if (e.button !== 0 || drag.current !== null) return false;
      const hit = e.target instanceof Element ? e.target.closest('[data-kind="scale-cue"]') : null;
      const { scaleCue, viewport } = uiStore.getState();
      if (hit === null || scaleCue.kind === null || viewport === null) return false;
      const startX = cueX(scaleCue.kind, scaleCue[scaleCue.kind], wallWidth);
      drag.current = { pointerId: e.pointerId, kind: scaleCue.kind, startClientX: e.clientX, startX, x: startX };
      e.currentTarget.setPointerCapture(e.pointerId);
      endGesture.current = beginGesture(stop);
      return true;
    },
    onPointerMove(e) {
      const d = drag.current;
      if (d === null || d.pointerId !== e.pointerId) return false;
      const zoom = uiStore.getState().viewport?.zoom ?? 1;
      d.x = clampCueX(d.kind, d.startX + (e.clientX - d.startClientX) / zoom, wallWidth);
      setPreviewX(d.x);
      return true;
    },
    onPointerUp: (e) => finish(e, true),
    onPointerCancel: (e) => finish(e, false),
  };
}
