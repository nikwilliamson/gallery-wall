/**
 * The canvas camera (docs/PLAN.md section 2.3). Pure math, no DOM.
 *
 * Three coordinate spaces:
 * - wall: sixteenths of an inch, origin at the wall's bottom-left corner, +y up (the doc's space);
 * - svg: the same units with the origin at the wall's top-left corner and +y down (the viewBox);
 * - screen: CSS pixels from the top-left corner of the canvas element, +y down.
 *
 * This module is the only place that flips y. Everything else works in wall coordinates and
 * converts at the edge with the functions here.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A rectangle given by its left/bottom corner (wall space) or left/top corner (svg space). */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Viewport {
  /** The wall point shown at the centre of the canvas. */
  readonly centre: Point;
  /** Screen pixels per sixteenth of an inch. */
  readonly zoom: number;
}

export interface ZoomLimits {
  readonly min: number;
  readonly max: number;
}

/** Wall y (up from the floor) ↔ svg y (down from the top of the wall). Its own inverse. */
export function flipY(y: number, wallHeight: number): number {
  return wallHeight - y;
}

/** A wall-space rect as svg-space `x, y, width, height` (y is the rect's top edge). */
export function rectToSvg(r: Box, wallHeight: number): { x: number; y: number; width: number; height: number } {
  return { x: r.x, y: flipY(r.y + r.h, wallHeight), width: r.w, height: r.h };
}

export function wallToScreen(viewport: Viewport, view: Size, p: Point): Point {
  return {
    x: view.width / 2 + (p.x - viewport.centre.x) * viewport.zoom,
    y: view.height / 2 - (p.y - viewport.centre.y) * viewport.zoom,
  };
}

export function screenToWall(viewport: Viewport, view: Size, p: Point): Point {
  return {
    x: viewport.centre.x + (p.x - view.width / 2) / viewport.zoom,
    y: viewport.centre.y - (p.y - view.height / 2) / viewport.zoom,
  };
}

/** The part of svg space the canvas shows: the SVG `viewBox` for this viewport. */
export function visibleSvgBox(viewport: Viewport, view: Size, wallHeight: number): Box {
  const w = view.width / viewport.zoom;
  const h = view.height / viewport.zoom;
  return {
    x: viewport.centre.x - w / 2,
    y: flipY(viewport.centre.y, wallHeight) - h / 2,
    w,
    h,
  };
}

/** Smallest zoom `fitToView` will return, so a canvas with no room still yields a usable viewport. */
const MIN_FIT_ZOOM = 1e-6;

/**
 * Centres `wall` in the view at the largest zoom that leaves `paddingPx` clear on every side.
 * If the view is smaller than the padding, the padding is ignored.
 */
export function fitToView(wall: Box, view: Size, paddingPx: number): Viewport {
  const centre = { x: wall.x + wall.w / 2, y: wall.y + wall.h / 2 };
  const fit = (pad: number): number =>
    Math.min((view.width - 2 * pad) / wall.w, (view.height - 2 * pad) / wall.h);
  let zoom = fit(paddingPx);
  if (!(zoom > 0)) zoom = fit(0);
  if (!(zoom > 0) || !Number.isFinite(zoom)) zoom = MIN_FIT_ZOOM;
  return { centre, zoom };
}

export function clampZoom(zoom: number, limits: ZoomLimits): number {
  return Math.min(limits.max, Math.max(limits.min, zoom));
}

/**
 * Multiplies the zoom by `factor` (clamped to `limits`) while keeping the wall point under
 * `screenPoint` exactly where it is on screen.
 */
export function zoomAt(
  viewport: Viewport,
  view: Size,
  screenPoint: Point,
  factor: number,
  limits: ZoomLimits,
): Viewport {
  const zoom = clampZoom(viewport.zoom * factor, limits);
  if (zoom === viewport.zoom) return viewport;
  const anchor = screenToWall(viewport, view, screenPoint);
  // Solve wallToScreen({ centre, zoom }, anchor) === screenPoint for the new centre.
  return {
    centre: {
      x: anchor.x - (screenPoint.x - view.width / 2) / zoom,
      y: anchor.y + (screenPoint.y - view.height / 2) / zoom,
    },
    zoom,
  };
}

/** Moves the content by a screen-pixel delta, as a drag does: the wall follows the pointer. */
export function pan(viewport: Viewport, dxPx: number, dyPx: number): Viewport {
  if (dxPx === 0 && dyPx === 0) return viewport;
  return {
    centre: {
      x: viewport.centre.x - dxPx / viewport.zoom,
      y: viewport.centre.y + dyPx / viewport.zoom,
    },
    zoom: viewport.zoom,
  };
}

/** `WheelEvent.deltaMode` values. */
const DELTA_LINE = 1;
const DELTA_PAGE = 2;
const PX_PER_LINE = 16;
const PX_PER_PAGE = 400;
/** Zoom per pixel of wheel travel: one 100 px mouse-wheel notch is about 16%. */
const WHEEL_ZOOM_RATE = 0.0015;
/** Pinch gestures arrive as ctrl+wheel with small deltas, so they get a higher rate. */
const PINCH_ZOOM_RATE = 0.01;
/** Largest step one wheel event may make, in either direction. */
const MAX_WHEEL_STEP = 2;

/** The zoom factor for one wheel event. Scrolling up (negative delta) zooms in. */
export function wheelZoomFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  const px = deltaY * (deltaMode === DELTA_LINE ? PX_PER_LINE : deltaMode === DELTA_PAGE ? PX_PER_PAGE : 1);
  const factor = Math.exp(-px * (pinch ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE));
  return Math.min(MAX_WHEEL_STEP, Math.max(1 / MAX_WHEEL_STEP, factor));
}
