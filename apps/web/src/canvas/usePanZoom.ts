import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { uiStore } from '../store/useUiStore';
import { pan, wheelZoomFactor, zoomAt, type ZoomLimits } from './viewport';

export interface PanZoom {
  /** True while space is held with the canvas (or nothing) focused: a primary drag pans. */
  readonly spaceHeld: boolean;
  readonly panning: boolean;
  readonly handlers: {
    onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
    onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
    onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
    onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  };
}

const MIDDLE_BUTTON = 1;

/**
 * Zoom and pan input for the canvas element:
 * - wheel (mouse wheel, two-finger scroll, or pinch, which arrives as ctrl+wheel) zooms about the cursor;
 * - middle-button drag, or space + primary drag, pans.
 * All the math is in `viewport.ts`; this only turns events into calls on the UI store.
 */
export function usePanZoom(ref: RefObject<HTMLElement | null>, limits: ZoomLimits): PanZoom {
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const limitsRef = useRef(limits);
  useEffect(() => {
    limitsRef.current = limits;
  }, [limits]);

  // React attaches wheel listeners as passive, and zooming has to cancel the page scroll.
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const view = { width: box.width, height: box.height };
      const cursor = { x: e.clientX - box.left, y: e.clientY - box.top };
      const factor = wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey);
      uiStore.getState().updateViewport((vp) => zoomAt(vp, view, cursor, factor, limitsRef.current));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref]);

  // Space arms panning only while focus is on the canvas or nowhere, so it still types a
  // space in a field and still presses a focused button.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return;
      const active = document.activeElement;
      const el = ref.current;
      if (active !== null && active !== document.body && active !== el) return;
      e.preventDefault();
      setSpaceHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const release = (): void => setSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
    };
  }, [ref]);

  const end = (e: ReactPointerEvent<HTMLElement>): void => {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return {
    spaceHeld,
    panning,
    handlers: {
      onPointerDown(e) {
        const wantsPan = e.button === MIDDLE_BUTTON || (e.button === 0 && spaceHeld);
        if (!wantsPan || drag.current !== null) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        setPanning(true);
      },
      onPointerMove(e) {
        const d = drag.current;
        if (d === null || d.pointerId !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        drag.current = { pointerId: d.pointerId, x: e.clientX, y: e.clientY };
        uiStore.getState().updateViewport((vp) => pan(vp, dx, dy));
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}
