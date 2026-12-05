import { wallBounds } from '@salon/geometry';
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { areaOf } from '../doc/areas';
import { POSITION_QUANTUM } from '../doc/fixtures';
import { isEffectivelyLocked } from '../doc/groups';
import type { GroupId, ItemId, WallDoc } from '../doc/types';
import { beginGesture } from '../interaction/gesture';
import { IDLE, reduce, type InteractionEvent, type InteractionState, type PointerTarget } from '../interaction/machine';
import { collisionPreviewer, resizeCollisionPreviewer } from '../interaction/preview';
import { HANDLES, resizePieceOf, resizePieceOfArea, type Handle } from '../interaction/resize';
import { sceneOf } from '../interaction/scene';
import { liveEnteredGroup, resolveClick } from '../interaction/selection';
import { readoutsFor, snapThreshold } from '../interaction/snap';
import { resizeArea } from '../store/actions/areas';
import { updateItem } from '../store/actions/items';
import { duplicatePieces, movePieces } from '../store/actions/selection';
import { docStore } from '../store/useDocStore';
import { transientStore } from '../store/useTransientStore';
import type { SelectableId } from '../store/uiStore';
import { uiStore } from '../store/useUiStore';
import { wallEditStore } from '../wallEdit/useWallEditStore';
import { heldKeys, watchHeldKeys, type HeldKeys } from './snapModifier';
import { screenToWall, type Point, type Size } from './viewport';

export interface CanvasPointerHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  onPointerLeave(e: ReactPointerEvent<HTMLElement>): void;
  onDoubleClick(e: ReactMouseEvent<HTMLElement>): void;
}

/**
 * The id of the item, fixture or area under the pointer, read from the `data-kind` /
 * `data-id` the layers render. Only an area's outline and name tab take the pointer, so a
 * press inside an area finds what is under it there, as if the area were not drawn.
 */
function idAt(e: ReactPointerEvent<HTMLElement>): string | null {
  const hit = e.target instanceof Element ? e.target.closest('[data-kind="item"], [data-kind="fixture"], [data-kind="area"]') : null;
  return hit?.getAttribute('data-id') ?? null;
}

/**
 * The same for a double-click. Its two presses each captured the pointer, so the event
 * arrives with the canvas itself as its target, not the piece: the piece is found from
 * where the pointer is.
 */
function idUnder(e: ReactMouseEvent<HTMLElement>): string | null {
  const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-kind="item"], [data-kind="fixture"]');
  return hit?.getAttribute('data-id') ?? null;
}

/** The resize handle under the pointer, if it belongs to an unlocked gallery item or to an area. */
function handleAt(e: ReactPointerEvent<HTMLElement>): PointerTarget | null {
  const hit = e.target instanceof Element ? e.target.closest('[data-handle]') : null;
  const handle = hit?.getAttribute('data-handle') as Handle | null | undefined;
  const id = hit?.getAttribute('data-handle-for');
  if (handle === null || handle === undefined || id === null || id === undefined || !HANDLES.includes(handle)) return null;
  const { doc } = docStore.getState();
  const area = areaOf(doc, id);
  if (area !== undefined) return { kind: 'handle', id: area.id, handle, piece: resizePieceOfArea(area, wallBounds(doc.wall)) };
  const item = Object.hasOwn(doc.items, id) ? doc.items[id as ItemId] : undefined;
  // A lock on the piece or on a group around it pins its size too (LOCK-1, LOCK-2).
  if (item === undefined || isEffectivelyLocked(doc, item.id)) return null;
  return { kind: 'handle', id: item.id, handle, piece: resizePieceOf(item, POSITION_QUANTUM) };
}

/**
 * What a press here is on. Every click on a piece goes through `resolveClick`: a piece in
 * a group stands for the group, unless that group is entered. A press on a piece outside
 * the entered group leaves that group there and then (one level, or to the wall), and the
 * selection made inside it goes with it, so the press starts from a clean slate.
 *
 * Except a Shift- or Cmd/Ctrl-press on a wall feature (G4): that toggles the feature in or
 * out of the selection and nothing else, so it neither leaves the group nor drops what is
 * selected in it. A wall feature is in no group, and it never moves with the pieces.
 */
function targetAt(e: ReactPointerEvent<HTMLElement>): PointerTarget {
  const handle = handleAt(e);
  if (handle !== null) return handle;
  const raw = idAt(e);
  const ui = uiStore.getState();
  const { doc } = docStore.getState();
  const click = raw === null ? null : resolveClick(doc, ui, raw);
  if (click === null) return { kind: 'empty' };
  const togglesFeature = (e.shiftKey || e.metaKey || e.ctrlKey) && Object.hasOwn(doc.fixtures, click.target);
  if (!togglesFeature && click.enteredGroupId !== liveEnteredGroup(doc, ui.enteredGroupId)) {
    ui.setSelection([]);
    ui.setEnteredGroup(click.enteredGroupId);
  }
  return { kind: 'piece', id: click.target };
}

/**
 * Selecting and moving items and fixtures with the primary pointer: mouse, pen or one
 * finger (the canvas is `touch-action: none`, so a one-finger drag arrives as pointer
 * events: on a piece it moves it, on empty wall it draws the marquee; A-22). All the
 * decisions are made by the pure reducer in `interaction/machine.ts`; this turns DOM events
 * into its events and carries out its effects: selection goes to the UI store, the drag
 * and marquee previews to the transient store, and the finished move or copy to the doc as
 * one commit. A drag that starts on a resize handle goes the same way: the preview of the
 * resized piece to the transient store, the finished size to the doc as one commit.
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
  /** The collision preview of the resize in flight, made when it starts. */
  const resizeCollisions = useRef<{ id: string; doc: WallDoc; at: ReturnType<typeof resizeCollisionPreviewer> } | null>(null);
  /**
   * The keys held: Cmd/Ctrl keeps the drag to the grid and ignores the guides; Shift and
   * Alt change how a resize behaves.
   */
  const keys = useRef<HeldKeys>({ snapOff: false, shift: false, alt: false });
  /**
   * The doc's revision when the pointer went down. Everything the gesture knows (the scene,
   * the piece being resized, the limits) was read from that doc, so once the doc has changed
   * under it (an undo, an auto-arrange result, another wall opened) the gesture is cancelled:
   * nothing is committed and the preview goes.
   */
  const startRevision = useRef<number | null>(null);
  const docChanged = (): boolean => startRevision.current !== null && docStore.getState().revision !== startRevision.current;

  /** How far a guide pulls right now, in wall units, or null while snapping is off. */
  const snapNow = (): number | null => {
    const viewport = uiStore.getState().viewport;
    return keys.current.snapOff || viewport === null ? null : snapThreshold(viewport.zoom);
  };
  /** The `move` event for the pointer at `at` with the keys as they are held now. */
  const moveEvent = (at: { screen: Point; wall: Point }): InteractionEvent => ({
    type: 'move',
    ...at,
    snap: snapNow(),
    mods: { shift: keys.current.shift, alt: keys.current.alt },
  });

  /** The wall as the machine sees it now: which pieces stand for a group, and what is locked. */
  const scene = () => sceneOf(docStore.getState().doc, wallEditStore.getState(), uiStore.getState().enteredGroupId);

  const dispatch = (event: InteractionEvent): void => {
    const { state: next, effects } = reduce(state.current, event);
    state.current = next;
    for (const effect of effects) {
      if (effect.type === 'select') uiStore.getState().setSelection(effect.ids as SelectableId[]);
      else if (effect.type === 'key') uiStore.getState().toggleKeyObject(effect.id as ItemId | GroupId);
      else if (effect.type === 'enter') uiStore.getState().setEnteredGroup(effect.id as GroupId | null);
      // The scene already left wall features out unless the wall is open for editing; the action checks again.
      // An area moves on its own, through the same action.
      else if (effect.type === 'move') movePieces(docStore, effect.ids, effect.delta, wallEditStore.getState());
      else if (effect.type === 'duplicate') duplicatePieces(docStore, uiStore, effect.ids, effect.delta);
      // One commit, labelled "Resize Frame 3"; a frame's size preset follows the new size.
      else if (effect.type === 'resize') {
        const area = areaOf(docStore.getState().doc, effect.id);
        if (area !== undefined) resizeArea(docStore, area.id, effect.rect);
        else updateItem(docStore, effect.id as ItemId, { rect: effect.rect });
      }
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
          : { guides, readouts: readoutsFor({ ...box, x: box.x + delta.x, y: box.y + delta.y }, snap, guides) },
      );
    } else {
      collisions.current = null;
      transient.setMove(null);
    }
    if (next.mode === 'resizing' && next.dragging) {
      const doc = docStore.getState().doc;
      if (resizeCollisions.current?.id !== next.id || resizeCollisions.current.doc !== doc) {
        resizeCollisions.current = { id: next.id, doc, at: resizeCollisionPreviewer(doc, next.id) };
      }
      transient.setResize({ id: next.id, rect: next.rect, sizeName: next.sizeName, collisions: resizeCollisions.current.at(next.rect) });
      // The guides the dragged edges are on. The four gap readouts are left out while the
      // size readout is up: they come back when the piece is at rest.
      transient.setSnap({ guides: next.guides, readouts: null });
    } else {
      resizeCollisions.current = null;
      transient.setResize(null);
      if (next.mode !== 'moving') transient.setSnap(null);
    }
    transient.setMarquee(next.mode === 'marquee' ? next.rect : null);
  };

  // A gesture left in flight (the canvas unmounting mid-drag) must not leave a preview behind.
  useEffect(
    () => () => {
      endGesture.current?.();
      const transient = transientStore.getState();
      transient.setMove(null);
      transient.setResize(null);
      transient.setSnap(null);
      transient.setMarquee(null);
      transient.setHoverLocked(null);
      transient.setHovered(null);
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
    // A release over a doc that changed since the press commits nothing.
    dispatch({ type: docChanged() ? 'cancel' : type });
    startRevision.current = null;
  };

  /** A locked piece under an idle pointer shows its lock badge, and a piece its group holds shows the group's (LOCK-2). */
  const hover = (e: ReactPointerEvent<HTMLElement>): void => {
    const id = idAt(e);
    const { doc } = docStore.getState();
    const item = id === null ? undefined : doc.items[id as ItemId];
    const transient = transientStore.getState();
    transient.setHoverLocked(item !== undefined && isEffectivelyLocked(doc, item.id) ? item.id : null);
    // Hover-to-measure: the object under a mouse or pen. A finger has no hover.
    transient.setHovered(e.pointerType === 'touch' ? null : id);
  };

  return {
    onPointerDown(e) {
      if (!enabled || e.button !== 0 || pointer.current !== null) return;
      const at = points(e);
      if (at === null) return;
      // A press is the start of something else: the hover measurement goes until the pointer next moves freely.
      transientStore.getState().setHovered(null);
      // Worked out first: a press outside the entered group leaves it, which changes the selection and the scene.
      const target = targetAt(e);
      dispatch({
        type: 'down',
        ...at,
        target,
        mods: { shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey, alt: e.altKey },
        selection: uiStore.getState().selection,
        // Outside the wall-features step the scene has every wall feature locked: it selects but does not drag.
        scene: scene(),
      });
      if (state.current.mode === 'idle') return;
      pointer.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      keys.current = heldKeys(e);
      startRevision.current = docStore.getState().revision;
      // The doc changing under the gesture cancels it there and then, so the preview does not linger.
      const endWatch = docStore.subscribe(() => {
        if (docChanged() && state.current.mode !== 'idle') dispatch({ type: 'cancel' });
      });
      // Escape cancels the gesture; the pointer is still down, and what it does next is ignored.
      const endEscape = beginGesture(() => dispatch({ type: 'cancel' }));
      // Pressing or letting go of a modifier mid-drag takes effect where the pointer is:
      // Cmd/Ctrl turns snapping off or on, Shift and Alt change a resize.
      const endKeys = watchHeldKeys((held) => {
        const was = keys.current;
        if (held.snapOff === was.snapOff && held.shift === was.shift && held.alt === was.alt) return;
        keys.current = held;
        if (lastMove.current !== null) dispatch(moveEvent(lastMove.current));
      });
      endGesture.current = () => {
        endWatch();
        endKeys();
        endEscape();
      };
    },
    onPointerMove(e) {
      if (pointer.current === null) return hover(e);
      if (pointer.current !== e.pointerId) return;
      if (docChanged()) return dispatch({ type: 'cancel' });
      const at = points(e);
      if (at === null) return;
      keys.current = heldKeys(e);
      lastMove.current = at;
      dispatch(moveEvent(at));
    },
    onPointerUp: (e) => finish(e, 'up'),
    onPointerCancel: (e) => finish(e, 'cancel'),
    onPointerLeave() {
      transientStore.getState().setHovered(null);
      transientStore.getState().setHoverLocked(null);
    },
    onDoubleClick(e) {
      // GROUP-2: on a piece that stands for a group, enter the group and pick the member under the pointer.
      if (!enabled || e.button !== 0) return;
      const id = idUnder(e);
      if (id !== null) dispatch({ type: 'doubleClick', id, scene: scene() });
    },
  };
}
