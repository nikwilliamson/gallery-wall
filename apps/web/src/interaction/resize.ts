/**
 * Resizing one piece by a handle (SEL-5): the arithmetic of the drag, what each type of
 * piece locks and how small it may get, and what the dragged size snaps to. Pure; the state
 * machine calls `resizeDrag` on every frame of a `resizing` gesture.
 *
 * The rules:
 * - The side or corner opposite the handle stays exactly where it is. With Alt held
 *   (`fromCenter`) the centre stays instead and both sides move.
 * - A dragged edge lands on the `quantum` grid (1/8"), so a piece that starts on the grid
 *   stays on it. A piece is never made smaller than `minSize` (1"), nor than its own
 *   moulding, mat or frame allow.
 * - With the aspect ratio locked, the two sides scale together, by whichever of the pointer's
 *   two movements asks for more. An edge handle then grows the other side evenly about its
 *   middle. The second side is the first times the starting ratio, rounded to the grid, so
 *   the ratio holds to within 1/8"; a square stays exactly square.
 * - The dragged size snaps to a standard frame size, then the dragged edges to smart guides.
 */
import { guidesAt, rect, snapEdges, sx, type DraggedEdges, type Rect, type SnapGuide, type Sx } from '@salon/geometry';
import type { Box, Point } from '../canvas/viewport';
import { FLOATER_GAP, frameSize, frameSizeName, nearestFrameSize, openingFor, sizePresetFor } from '../doc/framing';
import type { GalleryItem, ItemType } from '../doc/types';
import type { SnapContext } from './snap';

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/** Clockwise from the top-left corner. */
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** A piece is never resized below this on either side: 1". */
export const MIN_RESIZE = 16;

interface Direction {
  /** -1: the handle is on the left edge; 1: the right; 0: neither. */
  readonly x: -1 | 0 | 1;
  /** -1: the bottom edge; 1: the top (wall y points up); 0: neither. */
  readonly y: -1 | 0 | 1;
}

const DIRECTIONS: Record<Handle, Direction> = {
  nw: { x: -1, y: 1 },
  n: { x: 0, y: 1 },
  ne: { x: 1, y: 1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: -1 },
  s: { x: 0, y: -1 },
  sw: { x: -1, y: -1 },
  w: { x: -1, y: 0 },
};

export function handleDirection(handle: Handle): Direction {
  return DIRECTIONS[handle];
}

export function isCornerHandle(handle: Handle): boolean {
  return DIRECTIONS[handle].x !== 0 && DIRECTIONS[handle].y !== 0;
}

/** The edges a handle drags, for snapping: 'lo' is the left or bottom edge, 'hi' the right or top. */
export function draggedEdges(handle: Handle): DraggedEdges {
  const side = (d: number): 'lo' | 'hi' | null => (d < 0 ? 'lo' : d > 0 ? 'hi' : null);
  return { x: side(DIRECTIONS[handle].x), y: side(DIRECTIONS[handle].y) };
}

/** The part of the box that stays put on one axis: its low edge, its high edge or its middle. */
type Anchor = 'lo' | 'hi' | 'center';

const anchorOf = (direction: number, fromCenter: boolean): Anchor => (fromCenter || direction === 0 ? 'center' : direction > 0 ? 'lo' : 'hi');

// `+ 0` turns a -0 into 0.
const roundTo = (n: number, quantum: number): number => Math.round(n / quantum) * quantum + 0;
const ceilTo = (n: number, quantum: number): number => Math.ceil(n / quantum) * quantum + 0;

/**
 * The size nearest `raw` that a side starting at `pos`, `size` long may take, at least `min`.
 * - About its middle (`paired`): both ends move by the same whole grid step, so the middle
 *   stays exactly where it is and the size changes two steps at a time.
 * - From one end: the other end goes to the nearest grid line.
 */
function sideLength(pos: number, size: number, anchor: Anchor, raw: number, quantum: number, min: number, paired: boolean): number {
  if (anchor === 'center' || paired) {
    const step = Math.max(roundTo((raw - size) / 2, quantum), ceilTo((min - size) / 2, quantum));
    return size + 2 * step;
  }
  const length = anchor === 'lo' ? roundTo(pos + raw, quantum) - pos : pos + size - roundTo(pos + size - raw, quantum);
  return Math.max(length, min);
}

/** Where a side that started at `pos`, `size` long begins once it is `length` long. */
function sideStart(pos: number, size: number, anchor: Anchor, length: number, quantum: number): number {
  if (anchor === 'lo') return pos;
  if (anchor === 'hi') return pos + size - length;
  // Twice the start that keeps the middle. An odd value has no whole start: take the
  // neighbor that is on the grid, so the middle moves 1/32" and the corner stays put.
  const start2 = 2 * pos + size - length;
  if (start2 % 2 === 0) return start2 / 2 + 0;
  const below = Math.floor(start2 / 2);
  return below % quantum === 0 ? below : below + 1;
}

export interface ResizeOptions {
  /** The two sides scale together. */
  readonly lockAspect: boolean;
  /** The least either side may be. */
  readonly minSize: Sx;
  /** Dragged edges land on multiples of this (2 = 1/8"). */
  readonly quantum: Sx;
  /** Alt: the centre stays where it is and both sides move. */
  readonly fromCenter: boolean;
  /** A larger least size per side, where the piece needs one (a frame's moulding and mat). */
  readonly min?: { readonly w: number; readonly h: number };
}

/** `start` at `w` × `h`, with whatever `handle` leaves anchored still where it was. */
export function placeResized(start: Box, handle: Handle, fromCenter: boolean, w: number, h: number, quantum: number): Rect {
  const d = DIRECTIONS[handle];
  return rect(
    sideStart(start.x, start.w, anchorOf(d.x, fromCenter), w, quantum),
    sideStart(start.y, start.h, anchorOf(d.y, fromCenter), h, quantum),
    w,
    h,
  );
}

/**
 * The second side of an aspect-locked resize, given the first: `driver` is the axis the
 * drag set, `length` what it came to.
 */
function lockedSizes(start: Box, handle: Handle, opts: ResizeOptions, driver: 'x' | 'y', length: number): { w: number; h: number } {
  const d = DIRECTIONS[handle];
  const minW = Math.max(opts.minSize, opts.min?.w ?? 0);
  const minH = Math.max(opts.minSize, opts.min?.h ?? 0);
  if (start.w === start.h) return { w: length, h: length };
  if (driver === 'x') {
    const h = sideLength(start.y, start.h, anchorOf(d.y, opts.fromCenter), (length * start.h) / start.w, opts.quantum, minH, false);
    return { w: length, h };
  }
  const w = sideLength(start.x, start.w, anchorOf(d.x, opts.fromCenter), (length * start.w) / start.h, opts.quantum, minW, false);
  return { w, h: length };
}

/**
 * The rect a drag of `handle` gives: `pointerDelta` is how far the pointer has travelled
 * since the press, in wall units (+y up). See the rules at the top of this file.
 */
export function resizeRect(start: Rect | Box, handle: Handle, pointerDelta: Point, opts: ResizeOptions): Rect {
  const d = DIRECTIONS[handle];
  const { quantum, fromCenter } = opts;
  const ax = anchorOf(d.x, fromCenter);
  const ay = anchorOf(d.y, fromCenter);
  const minW = Math.max(opts.minSize, opts.min?.w ?? 0);
  const minH = Math.max(opts.minSize, opts.min?.h ?? 0);
  // A side anchored at its middle grows at both ends, so it follows the pointer at twice the rate.
  const rawW = start.w + d.x * pointerDelta.x * (ax === 'center' ? 2 : 1);
  const rawH = start.h + d.y * pointerDelta.y * (ay === 'center' ? 2 : 1);

  if (!opts.lockAspect) {
    const w = d.x === 0 ? start.w : sideLength(start.x, start.w, ax, rawW, quantum, minW, false);
    const h = d.y === 0 ? start.h : sideLength(start.y, start.h, ay, rawH, quantum, minH, false);
    return placeResized(start, handle, fromCenter, w, h, quantum);
  }

  const square = start.w === start.h;
  // The least scale that keeps both sides at their minimum.
  const least = Math.max(minW / start.w, minH / start.h);
  const scaleX = d.x === 0 ? -Infinity : rawW / start.w;
  const scaleY = d.y === 0 ? -Infinity : rawH / start.h;
  const scale = Math.max(scaleX, scaleY, least);
  const driver = scaleX >= scaleY ? 'x' : 'y';
  // When either side is anchored at its middle, the driven side moves two steps at a time
  // too, so that a square piece can stay square with both on the grid.
  const paired = ax === 'center' || ay === 'center';
  const floor = square ? Math.max(minW, minH) : driver === 'x' ? minW : minH;
  const length =
    driver === 'x'
      ? sideLength(start.x, start.w, ax, scale * start.w, quantum, floor, paired)
      : sideLength(start.y, start.h, ay, scale * start.h, quantum, floor, paired);
  const { w, h } = lockedSizes(start, handle, opts, driver, length);
  return placeResized(start, handle, fromCenter, w, h, quantum);
}

// ── What each type of piece does ──────────────────────────────────

/**
 * Whether a corner drag keeps the piece's proportions without Shift held. Frames, mirrors
 * and TVs are bought in their proportions, so they do, and Shift releases them; canvases
 * and objects are free, and Shift locks them. Shelves just get longer.
 */
export function aspectLockedByDefault(type: ItemType): boolean {
  return type === 'frame' || type === 'mirror' || type === 'tv';
}

/** What the machine needs to know about the piece a handle belongs to. */
export interface ResizePiece {
  /** The piece's rect as the drag starts. */
  readonly rect: Rect;
  /** A corner drag keeps the proportions unless Shift is held; when false, only while it is. */
  readonly lockByDefault: boolean;
  /** A round mirror: every handle scales it as a whole, and no key releases that. */
  readonly uniform: boolean;
  /** The least size each side may take: 1", or more for a piece with moulding, mat or a frame. */
  readonly min: { readonly w: number; readonly h: number };
  /** Snaps to the standard frame sizes, and names the one it is on. */
  readonly standardSizes: boolean;
}

/** As far as a search for a least valid size goes: more than any moulding and mat add up to. */
const SEARCH_LIMIT = 16 * 400;

/** The least multiple of `quantum`, from `from` up, that `valid` accepts. */
function leastValid(valid: (n: number) => boolean, from: number, quantum: number): number {
  let n = ceilTo(from, quantum);
  while (!valid(n) && n < SEARCH_LIMIT) n += quantum;
  return n;
}

/**
 * The smallest size the piece may be resized to: 1", or the least at which the checks the
 * inspector's fields make still pass. A frame keeps a positive opening inside its moulding
 * and mat (which do not scale with the frame), a mirror some glass inside its frame, and a
 * canvas some face inside its floater. A piece that is already smaller than that (typed
 * so, or imported) is not forced to grow: its own size is then the floor.
 */
export function minResizeSize(item: GalleryItem, quantum: number, minSize: number = MIN_RESIZE): { w: number; h: number } {
  const BIG = sx(SEARCH_LIMIT * 4);
  let w = minSize;
  let h = minSize;
  if (item.type === 'frame') {
    const { frameWidth, mat, rotation } = item;
    w = leastValid((n) => openingFor({ w: sx(n), h: BIG }, frameWidth, mat, rotation) !== null, minSize, quantum);
    h = leastValid((n) => openingFor({ w: BIG, h: sx(n) }, frameWidth, mat, rotation) !== null, minSize, quantum);
  } else if (item.type === 'mirror' || (item.type === 'canvas' && item.floater !== null)) {
    const band = item.type === 'mirror' ? item.frameWidth : (item.floater?.width ?? 0) + FLOATER_GAP;
    w = h = leastValid((n) => 2 * band < n, minSize, quantum);
  }
  if (item.type === 'mirror' && item.shape === 'round') w = h = Math.max(w, h);
  return { w: Math.min(w, item.rect.w), h: Math.min(h, item.rect.h) };
}

export function resizePieceOf(item: GalleryItem, quantum: number): ResizePiece {
  return {
    rect: item.rect,
    lockByDefault: aspectLockedByDefault(item.type),
    uniform: item.type === 'mirror' && item.shape === 'round',
    min: minResizeSize(item, quantum),
    standardSizes: item.type === 'frame' || item.type === 'canvas',
  };
}

/**
 * Whether this drag keeps the proportions. A round mirror always does. Otherwise an edge
 * handle never does: it changes one side only. A corner follows the type's default, and
 * Shift flips it.
 */
export function lockAspectFor(piece: Pick<ResizePiece, 'lockByDefault' | 'uniform'>, handle: Handle, shift: boolean): boolean {
  if (piece.uniform) return true;
  if (!isCornerHandle(handle)) return false;
  return piece.lockByDefault !== shift;
}

// ── The drag ──────────────────────────────────────────────────────

export interface ResizeMods {
  /** Flips the aspect lock on a corner handle. */
  readonly shift: boolean;
  /** Resizes about the centre. */
  readonly alt: boolean;
}

export interface ResizeSnap {
  /** What the dragged edges snap to, or null for nothing. */
  readonly context: SnapContext | null;
  /** How far a line or a standard size pulls, in wall units; null while snapping is off (Cmd/Ctrl). */
  readonly threshold: number | null;
}

export interface Resized {
  readonly rect: Rect;
  /** The guides the dragged edges are on. */
  readonly guides: readonly SnapGuide[];
  /** The standard size the piece is exactly at, named the way it hangs (`11 × 14`), or null. */
  readonly sizeName: string | null;
}

const NO_GUIDES: readonly SnapGuide[] = [];

/** The name of the standard size a `w` × `h` piece is, the way it hangs. */
export function standardSizeName(w: Sx, h: Sx): string | null {
  const size = frameSize(sizePresetFor(w, h));
  return size === null ? null : frameSizeName(size, w, h);
}

/**
 * `base` with its dragged edges moved onto the guides in range. A free resize snaps each
 * edge on its own. A locked one snaps the edge that is nearer its line and scales the other
 * side to match. Null when nothing is in range or the result would be too small.
 */
function snapToGuides(
  piece: ResizePiece,
  handle: Handle,
  opts: ResizeOptions,
  base: Rect,
  context: SnapContext,
  threshold: number,
): Rect | null {
  const d = DIRECTIONS[handle];
  const { dx, dy } = snapEdges(base, draggedEdges(handle), context.index, sx(threshold), opts.quantum);
  if (dx === 0 && dy === 0) return null;
  // An edge moving by `by` changes its side by that much, or twice that about the centre.
  const grown = (length: number, direction: number, by: number): number => length + direction * by * (opts.fromCenter ? 2 : 1);
  let w = grown(base.w, d.x, dx);
  let h = grown(base.h, d.y, dy);
  if (opts.lockAspect) {
    const useX = dx !== 0 && (dy === 0 || Math.abs(dx) <= Math.abs(dy));
    ({ w, h } = lockedSizes(piece.rect, handle, opts, useX ? 'x' : 'y', useX ? w : h));
  }
  if (w < Math.max(opts.minSize, piece.min.w) || h < Math.max(opts.minSize, piece.min.h)) return null;
  return placeResized(piece.rect, handle, opts.fromCenter, w, h, opts.quantum);
}

/**
 * Where a resize stands with the pointer `travel` from where it went down: the rect, the
 * guides its dragged edges are on, and the standard size it is at, if any.
 *
 * Snapping, when it is on: a standard frame size within the threshold on every side being
 * dragged wins (frames and canvases only); failing that, the dragged edges go to the smart
 * guides in range. A standard size is taken exactly, so an A-series size, which is not a
 * whole number of eighths, can leave the dragged corner 1/16" off the grid: the anchored
 * corner is what stays put.
 */
export function resizeDrag(piece: ResizePiece, handle: Handle, travel: Point, mods: ResizeMods, snap: ResizeSnap, quantum: number): Resized {
  const lockAspect = lockAspectFor(piece, handle, mods.shift);
  const opts: ResizeOptions = { lockAspect, minSize: sx(MIN_RESIZE), quantum: sx(quantum), fromCenter: mods.alt, min: piece.min };
  const base = resizeRect(piece.rect, handle, travel, opts);
  const done = (r: Rect, guides: readonly SnapGuide[]): Resized => ({
    rect: r,
    guides,
    sizeName: piece.standardSizes ? standardSizeName(r.w, r.h) : null,
  });
  const { context, threshold } = snap;
  if (threshold === null) return done(base, NO_GUIDES);
  const guidesOn = (r: Rect): readonly SnapGuide[] => (context === null ? NO_GUIDES : guidesAt(r, context.index, draggedEdges(handle)));

  if (piece.standardSizes && !piece.uniform) {
    const d = DIRECTIONS[handle];
    // A locked drag changes both sides whichever handle it is.
    const free = { w: d.x !== 0 || lockAspect, h: d.y !== 0 || lockAspect };
    const standard = nearestFrameSize(base.w, base.h, threshold, free);
    if (standard !== null && standard.w >= piece.min.w && standard.h >= piece.min.h) {
      const snapped = placeResized(piece.rect, handle, mods.alt, standard.w, standard.h, quantum);
      return done(snapped, guidesOn(snapped));
    }
  }
  const guided = context === null ? null : snapToGuides(piece, handle, opts, base, context, threshold);
  const result = guided ?? base;
  return done(result, guidesOn(result));
}
