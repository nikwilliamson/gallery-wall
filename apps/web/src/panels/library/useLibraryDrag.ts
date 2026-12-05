import { sx } from '@salon/geometry';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { snapHeldOff, watchSnapModifier } from '../../canvas/snapModifier';
import { canvasHit } from '../../canvas/surface';
import { POSITION_QUANTUM } from '../../doc/fixtures';
import type { Orientation } from '../../doc/framing';
import { pieceOutline, pieceSize, type LibraryPiece } from '../../doc/library';
import type { GalleryItem } from '../../doc/types';
import { beginGesture } from '../../interaction/gesture';
import { IDLE, reduce, type InteractionEvent, type InteractionState } from '../../interaction/machine';
import { sceneOf } from '../../interaction/scene';
import { readoutsFor, snapThreshold } from '../../interaction/snap';
import { addLibraryPiece, placeLibraryPiece } from '../../store/actions/items';
import { placeUnplaced } from '../../store/actions/owned';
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
 * else, or pressing Escape, adds nothing. Over the wall the piece snaps to the same guides
 * as a piece dragged on the canvas, so it lands already aligned; Cmd/Ctrl turns that off.
 *
 * Pointer events, not HTML5 drag-and-drop, so the same code serves mouse, pen and touch.
 */
export function useLibraryDrag(orientation: Orientation): {
  /** The id of the piece being dragged (past the click threshold), for styling its entry. */
  dragging: string | null;
  handlersFor(piece: LibraryPiece): LibraryDragHandlers;
  /**
   * The same for a piece kept in My frames: it lands under the pointer through `placeUnplaced`, and a
   * click or Enter calls `onActivate`.
   */
  handlersForUnplaced(item: GalleryItem, onActivate: () => void): LibraryDragHandlers;
} {
  const state = useRef<InteractionState>(IDLE);
  const pointer = useRef<number | null>(null);
  const held = useRef<LibraryPiece | null>(null);
  /** Set while a piece from My frames is carried: the drop places that piece instead of making a library one. */
  const owned = useRef<GalleryItem | null>(null);
  /** Set once a press has become a drag (or been cancelled), so the click that follows it adds nothing. */
  const swallowClick = useRef(false);
  const stopListening = useRef<(() => void) | null>(null);
  const lastMove = useRef<Extract<InteractionEvent, { type: 'move' }> | null>(null);
  const snapOff = useRef(false);
  const [dragging, setDragging] = useState<string | null>(null);

  /** How far a guide pulls right now, in wall units, or null while snapping is off. */
  const snapNow = (): number | null => {
    const viewport = uiStore.getState().viewport;
    return snapOff.current || viewport === null ? null : snapThreshold(viewport.zoom);
  };

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type !== 'place') continue;
      if (owned.current !== null) {
        placeUnplaced(docStore, uiStore, owned.current.id, { x: sx(effect.to.x), y: sx(effect.to.y) });
        continue;
      }
      // The held piece itself: a product's size is not one of the library's own pieces, so its id alone would not do.
      placeLibraryPiece(docStore, uiStore, held.current ?? effect.pieceId, orientation, { x: sx(effect.to.x), y: sx(effect.to.y) });
    }

    const placing = next.mode === 'placingFromLibrary' ? next : null;
    if (placing?.dragging === true) swallowClick.current = true;
    setDragging(placing?.dragging === true ? placing.pieceId : null);
    const piece = held.current;
    const transient = transientStore.getState();
    if (placing === null || placing.position === null || piece === null) {
      transient.setPlacing(null);
      transient.setSnap(null);
      return;
    }
    const rect = { x: placing.position.x, y: placing.position.y, w: placing.size.w, h: placing.size.h };
    transient.setPlacing({ pieceId: placing.pieceId, shape: pieceOutline(piece), rect });
    const { snap, guides } = placing;
    transient.setSnap(snap === null ? null : { guides, readouts: readoutsFor(rect, snap, guides) });
  };

  const end = (type: 'up' | 'cancel'): void => {
    pointer.current = null;
    lastMove.current = null;
    stopListening.current?.();
    stopListening.current = null;
    dispatch({ type });
    held.current = null;
    owned.current = null;
  };

  // The panel going away mid-drag must not leave a ghost on the wall or a gesture registered.
  useEffect(
    () => () => {
      stopListening.current?.();
      transientStore.getState().setPlacing(null);
      transientStore.getState().setSnap(null);
    },
    [],
  );

  const api = {
    dragging,
    handlersFor: (piece: LibraryPiece, own?: { item: GalleryItem; onActivate: () => void }): LibraryDragHandlers => ({
      onPointerDown(e) {
        if (e.button !== 0 || pointer.current !== null) return;
        pointer.current = e.pointerId;
        held.current = piece;
        owned.current = own?.item ?? null;
        swallowClick.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        dispatch({
          type: 'down',
          screen: { x: e.clientX, y: e.clientY },
          wall: { x: 0, y: 0 },
          target: { kind: 'library', pieceId: piece.id, size: own === undefined ? pieceSize(piece, orientation) : { w: own.item.rect.w, h: own.item.rect.h }, quantum: POSITION_QUANTUM },
          // What is on the wall now, for the piece to snap to.
          scene: sceneOf(docStore.getState().doc),
        });

        snapOff.current = snapHeldOff(e);
        // Escape drops the piece. The pointer is still down, so its release must not count as a click.
        const endEscape = beginGesture(() => {
          if (state.current.mode !== 'placingFromLibrary') return;
          swallowClick.current = true;
          dispatch({ type: 'cancel' });
        });
        // Pressing or letting go of Cmd/Ctrl mid-drag turns snapping off or on where the pointer is.
        const endKeys = watchSnapModifier((off) => {
          if (off === snapOff.current) return;
          snapOff.current = off;
          if (lastMove.current !== null) dispatch({ ...lastMove.current, snap: snapNow() });
        });
        stopListening.current = () => {
          endKeys();
          endEscape();
        };
      },
      onPointerMove(e) {
        if (pointer.current !== e.pointerId) return;
        const hit = canvasHit(e.clientX, e.clientY);
        snapOff.current = snapHeldOff(e);
        const move = {
          type: 'move',
          screen: { x: e.clientX, y: e.clientY },
          wall: hit?.wall ?? { x: 0, y: 0 },
          onCanvas: hit?.onCanvas ?? false,
        } as const;
        lastMove.current = move;
        dispatch({ ...move, snap: snapNow() });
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
        if (afterDrag) return;
        if (own === undefined) addLibraryPiece(docStore, uiStore, piece, orientation);
        else own.onActivate();
      },
    }),
  };
  return {
    ...api,
    // A piece from My frames is carried as a stand-in library piece: its id, and the outline of its shape. Its own size is used above.
    handlersForUnplaced: (item, onActivate) =>
      api.handlersFor(
        {
          id: item.id,
          kind: 'object',
          name: item.label,
          label: item.label,
          w: item.rect.w,
          h: item.rect.h,
          sizeId: null,
          shape: item.type === 'mirror' ? item.shape : null,
          ...(item.type === 'object' ? { objectShape: item.shape } : {}),
        },
        { item, onActivate },
      ),
  };
}
