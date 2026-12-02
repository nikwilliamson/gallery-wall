import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { uiStore } from '../store/useUiStore';
import { pan, wheelZoomFactor, zoomAt, type ZoomLimits } from './viewport';

export interface PanZoom {
  /**
   * True while Space is held and panning is armed: the canvas shows the grab cursor. Not
   * while the key went down in a text field or on a control, which keep it for themselves.
   */
  readonly spaceHeld: boolean;
  readonly panning: boolean;
  /**
   * Whether the Space key is physically down right now, wherever focus was when it went
   * down. A primary press on the canvas then pans, armed or not.
   */
  spaceDown(): boolean;
  readonly handlers: {
    /** True when the press started a pan, so it is nothing else. */
    onPointerDown(e: ReactPointerEvent<HTMLElement>): boolean;
    onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
    onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
    onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  };
}

const MIDDLE_BUTTON = 1;

/** Where Space types a space: the key is the field's. */
const TEXT_ENTRY = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"]';
/** What Space presses, ticks or picks: the key is the control's. So is every key inside a menu or a dialog. */
const SPACE_CONTROL =
  'button, a[href], summary, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="slider"], [role="menu"], [role="dialog"], [role="alertdialog"]';

/**
 * True when a Space keystroke at `target` belongs to what has focus: it types a space in a
 * text field, and activates a button, checkbox, radio or the like. Such a keydown is left
 * alone (not cancelled, and it does not arm the grab cursor).
 */
export function spaceBelongsTo(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`${TEXT_ENTRY}, ${SPACE_CONTROL}`) !== null;
}

/**
 * Zoom and pan input for the canvas element:
 * - wheel (mouse wheel, two-finger scroll, or pinch, which arrives as ctrl+wheel) zooms about the cursor;
 * - middle-button drag, or space + primary drag, pans.
 * All the math is in `viewport.ts`; this only turns events into calls on the UI store.
 */
export function usePanZoom(ref: RefObject<HTMLElement | null>, limits: ZoomLimits): PanZoom {
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceDown = useRef(false);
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

  // Space is followed at the window, wherever focus is (G2): after a click on a zoom button,
  // a Layers row or a typed position, focus is not on the canvas, and Space + drag must
  // still pan and never move the piece under the cursor. The keystroke itself is left to a
  // text field (it types a space) and to a control (it presses the button): there it is not
  // cancelled and arms nothing. But the key is still known to be down, so a primary press
  // on the canvas while it is held pans all the same; that press takes focus to the canvas,
  // so the control is not activated when the key comes up.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return;
      spaceDown.current = true;
      if (spaceBelongsTo(e.target)) return;
      e.preventDefault();
      setSpaceHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return;
      spaceDown.current = false;
      setSpaceHeld(false);
    };
    // The key may come up while another window has the keyboard: never leave it stuck down.
    const release = (): void => {
      spaceDown.current = false;
      setSpaceHeld(false);
    };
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
    spaceDown: () => spaceDown.current,
    handlers: {
      onPointerDown(e) {
        const wantsPan = e.button === MIDDLE_BUTTON || (e.button === 0 && spaceDown.current);
        if (!wantsPan) return false;
        // A second pointer during a pan is still not a press on a piece.
        if (drag.current !== null) return true;
        e.preventDefault();
        // Cancelling the press also cancels the focus change it would bring, so focus is moved
        // by hand: a button the Space key went down on must not be pressed when the key comes
        // up, and a text field the key typed into is left (its draft is settled as on any blur).
        if (e.button === 0 && document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        setPanning(true);
        return true;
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
