/**
 * Where the canvas is on the page, for gestures that start outside it: a piece dragged out
 * of the library needs to know when the pointer is over the wall and which wall point it
 * is on. The canvas registers its element here while it is mounted.
 */
import { uiStore } from '../store/useUiStore';
import { screenToWall, type Point } from './viewport';

let surface: HTMLElement | null = null;

export function setCanvasSurface(el: HTMLElement | null): void {
  surface = el;
}

export interface CanvasHit {
  /** True when the client point is inside the canvas pane. */
  readonly onCanvas: boolean;
  /** The wall point under it (meaningful only when `onCanvas`). */
  readonly wall: Point;
}

/** The wall point under a client (page viewport) point. Null while there is no canvas to hit. */
export function canvasHit(clientX: number, clientY: number): CanvasHit | null {
  const viewport = uiStore.getState().viewport;
  if (surface === null || viewport === null) return null;
  const box = surface.getBoundingClientRect();
  const view = { width: surface.clientWidth, height: surface.clientHeight };
  const screen = { x: clientX - box.left, y: clientY - box.top };
  const onCanvas = screen.x >= 0 && screen.y >= 0 && screen.x <= box.width && screen.y <= box.height;
  return { onCanvas, wall: screenToWall(viewport, view, screen) };
}
