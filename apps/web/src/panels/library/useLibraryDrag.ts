import { sx } from '@salon/geometry';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { canvasHit } from '../../canvas/surface';
import { POSITION_QUANTUM } from '../../doc/fixtures';
import type { Orientation } from '../../doc/framing';
import { pieceSize, type LibraryPiece } from '../../doc/library';
import { IDLE, reduce, type InteractionEvent, type InteractionState } from '../../interaction/machine';
import { addLibraryPiece, placeLibraryPiece } from '../../store/actions/items';
import { docStore } from '../../store/useDocStore';
import { transientStore } from '../../store/useTransientStore';
import { uiStore } from '../../store/useUiStore';

export interface LibraryDragHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  onClick(e: ReactMouseEvent<HTMLElement>): void;
}

/**
 * Adding a library piece two ways (SEL-2). A click adds it at its default position. A drag
 * carries it onto the wall: the entry captures the pointer, so it keeps getting the moves
 * after the pointer has left the panel; each one asks the canvas which wall point is under
 * it, and the reducer (`placingFromLibrary`) turns that into the ghost shown on the wall and,
 * on release over the canvas, one `place` effect, which is one commit. Releasing anywhere
 * else, or pressing Escape, adds nothing.
 *
 * Pointer events, not HTML5 drag-and-drop, so the same code serves mouse, pen and touch.
 */
export function useLibraryDrag(orientation: Orientation): {
  /** The id of the piece being dragged (past the click threshold), for styling its entry. */
  dragging: string | null;
  handlersFor(piece: LibraryPiece): LibraryDragHandlers;
} {
  const state = useRef<InteractionState>(IDLE);
  const pointer = useRef<number | null>(null);
  const held = useRef<LibraryPiece | null>(null);
  /** Set once a press has become a drag (or been cancelled), so the click that follows it adds nothing. */
  const swallowClick = useRef(false);
  const stopListening = useRef<(() => void) | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type !== 'place') continue;
      placeLibraryPiece(docStore, uiStore, effect.pieceId, orientation, { x: sx(effect.to.x), y: sx(effect.to.y) });
    }

    const placing = next.mode === 'placingFromLibrary' ? next : null;
    if (placing?.dragging === true) swallowClick.current = true;
    setDragging(placing?.dragging === true ? placing.pieceId : null);
    const piece = held.current;
    transientStore.getState().setPlacing(
      placing === null || placing.position === null || piece === null
        ? null
        : {
            pieceId: placing.pieceId,
            shape: piece.shape ?? 'rect',
            rect: { x: placing.position.x, y: placing.position.y, w: placing.size.w, h: placing.size.h },
          },
    );
  };

  const end = (type: 'up' | 'cancel'): void => {
    pointer.current = null;
    stopListening.current?.();
    stopListening.current = null;
    dispatch({ type });
    held.current = null;
  };

  // The panel going away mid-drag must not leave a ghost on the wall or a key listener behind.
  useEffect(
    () => () => {
      stopListening.current?.();
      transientStore.getState().setPlacing(null);
    },
    [],
  );

  return {
    dragging,
    handlersFor: (piece) => ({
      onPointerDown(e) {
        if (e.button !== 0 || pointer.current !== null) return;
        pointer.current = e.pointerId;
        held.current = piece;
        swallowClick.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        dispatch({
          type: 'down',
          screen: { x: e.clientX, y: e.clientY },
          wall: { x: 0, y: 0 },
          target: { kind: 'library', pieceId: piece.id, size: pieceSize(piece, orientation), quantum: POSITION_QUANTUM },
        });

        // Escape drops the piece. The pointer is still down, so its release must not count as a click.
        const onKeyDown = (key: KeyboardEvent): void => {
          if (key.key !== 'Escape' || state.current.mode !== 'placingFromLibrary') return;
          key.preventDefault();
          swallowClick.current = true;
          dispatch({ type: 'cancel' });
        };
        window.addEventListener('keydown', onKeyDown);
        stopListening.current = () => window.removeEventListener('keydown', onKeyDown);
      },
      onPointerMove(e) {
        if (pointer.current !== e.pointerId) return;
        const hit = canvasHit(e.clientX, e.clientY);
        dispatch({
          type: 'move',
          screen: { x: e.clientX, y: e.clientY },
          wall: hit?.wall ?? { x: 0, y: 0 },
          onCanvas: hit?.onCanvas ?? false,
        });
      },
      onPointerUp(e) {
        if (pointer.current !== e.pointerId) return;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        end('up');
      },
      onPointerCancel(e) {
        if (pointer.current !== e.pointerId) return;
        swallowClick.current = true;
        end('cancel');
      },
      onClick(e) {
        // A click made from the keyboard (Enter or Space on the entry) has `detail` 0 and no
        // pointer behind it, so it is never the tail end of a drag.
        const afterDrag = swallowClick.current && e.detail !== 0;
        swallowClick.current = false;
        if (!afterDrag) addLibraryPiece(docStore, uiStore, piece.id, orientation);
      },
    }),
  };
}
