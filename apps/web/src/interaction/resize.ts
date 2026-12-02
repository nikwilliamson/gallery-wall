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
 * - A TV is its screen plus a bezel that does not scale. Its proportions are the screen's, so
 *   all of the above is worked out on the screen and the bezel put back round the result. It
 *   snaps to the TV presets in place of the frame sizes.
 * - An area (`resizePieceOfArea`) has free proportions, is never under `MIN_AREA_SIDE` a
 *   side, has no standard sizes, and its dragged edges stop at the wall's.
 */
import { guidesAt, rect, snapEdges, sx, SX_PER_INCH, type DraggedEdges, type Rect, type SnapGuide, type Sx } from '@salon/geometry';
import type { Box, Point } from '../canvas/viewport';
import { FLOATER_GAP, frameSize, frameSizeName, nearestFrameSize, openingFor, sizePresetFor } from '../doc/framing';
import { MIN_AREA_SIDE } from '../doc/areas';
import { MAX_DIAGONAL_INCHES, MAX_LENGTH } from '../doc/limits';
import { tvPresetSizes, tvScreenOf } from '../doc/tv';
import type { GalleryItem, ItemType, LayoutAreaDoc } from '../doc/types';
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
 * At most `max`, where one is given: the moving end stops on the last grid line inside it.
 */
function sideLength(pos: number, size: number, anchor: Anchor, raw: number, quantum: number, min: number, paired: boolean, max = Infinity): number {
  const centred = anchor === 'center' || paired;
  let length: number;
  if (centred) {
    const step = Math.max(roundTo((raw - size) / 2, quantum), ceilTo((min - size) / 2, quantum));
    length = size + 2 * step;
  } else {
    const ended = anchor === 'lo' ? roundTo(pos + raw, quantum) - pos : pos + size - roundTo(pos + size - raw, quantum);
    length = Math.max(ended, min);
  }
  if (length <= max) return length;
  // Back by whole steps of the moving end (both ends, about the middle), and never below where it started.
  const step = centred ? 2 * quantum : quantum;
  return Math.max(length - Math.ceil((length - max) / step) * step, Math.min(size, length));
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
  /** The most each side may come to (`maxResizeSize`). Left out: no limit. */
  readonly max?: { readonly w: number; readonly h: number };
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
    const h = sideLength(start.y, start.h, anchorOf(d.y, opts.fromCenter), (length * start.h) / start.w, opts.quantum, minH, false, opts.max?.h);
    return { w: length, h };
  }
  const w = sideLength(start.x, start.w, anchorOf(d.x, opts.fromCenter), (length * start.w) / start.h, opts.quantum, minW, false, opts.max?.w);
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

  const maxW = opts.max?.w ?? Infinity;
  const maxH = opts.max?.h ?? Infinity;

  if (!opts.lockAspect) {
    const w = d.x === 0 ? start.w : sideLength(start.x, start.w, ax, rawW, quantum, minW, false, maxW);
    const h = d.y === 0 ? start.h : sideLength(start.y, start.h, ay, rawH, quantum, minH, false, maxH);
    return placeResized(start, handle, fromCenter, w, h, quantum);
  }

  const square = start.w === start.h;
  // The least scale that keeps both sides at their minimum.
  const least = Math.max(minW / start.w, minH / start.h);
  const scaleX = d.x === 0 ? -Infinity : rawW / start.w;
  const scaleY = d.y === 0 ? -Infinity : rawH / start.h;
  // The most that keeps both sides within their maximum; the least wins if the two ever cross.
  const most = Math.min(maxW / start.w, maxH / start.h);
  const scale = Math.max(Math.min(Math.max(scaleX, scaleY), most), least);
  const driver = scaleX >= scaleY ? 'x' : 'y';
  // When either side is anchored at its middle, the driven side moves two steps at a time
  // too, so that a square piece can stay square with both on the grid.
  const paired = ax === 'center' || ay === 'center';
  const floor = square ? Math.max(minW, minH) : driver === 'x' ? minW : minH;
  const ceiling = square ? Math.min(maxW, maxH) : driver === 'x' ? maxW : maxH;
  const length =
    driver === 'x'
      ? sideLength(start.x, start.w, ax, scale * start.w, quantum, floor, paired, ceiling)
      : sideLength(start.y, start.h, ay, scale * start.h, quantum, floor, paired, ceiling);
  const { w, h } = lockedSizes(start, handle, opts, driver, length);
  return placeResized(start, handle, fromCenter, w, h, quantum);
}

// ── What each type of piece does ──────────────────────────────────

/**
 * Whether a corner drag keeps the piece's proportions without Shift held. Frames, mirrors
 * and TVs are bought in their proportions, so they do, and Shift releases them; canvases
 * and objects are free, and Shift locks them (a circle is always a circle: see
 * `isRound`). A shelf is free too: a side handle changes its length, the top or bottom
 * one its thickness.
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
  /** A round mirror or a circle object: every handle scales it as a whole, and no key releases that. */
  readonly uniform: boolean;
  /** The least size each side may take: 1", or more for a piece with moulding, mat or a frame. */
  readonly min: { readonly w: number; readonly h: number };
  /** The most each side may come to (`maxResizeSize`). Left out: no limit. */
  readonly max?: { readonly w: number; readonly h: number };
  /** Snaps to the standard frame sizes, and names the one it is on. */
  readonly standardSizes: boolean;
  /**
   * A band all round the piece that keeps its width while the piece is resized (a TV's
   * bezel): the proportions held are those of what is inside it. Left out: none.
   */
  readonly inset?: number;
  /** Sizes of its own the piece snaps to and is named by (the TV presets), as outer sizes. */
  readonly presets?: readonly NamedSize[];
  /** A box the dragged edges stop at (an area's wall). Left out: none. */
  readonly within?: Box;
}

export interface NamedSize {
  readonly name: string;
  readonly w: number;
  readonly h: number;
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
 * canvas some face inside its floater, a TV a screen inside its bezel. A piece that is already smaller than that (typed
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
  if (item.type === 'tv') {
    // A screen of at least `minSize` inside the bezel, and still covering what is marked behind it.
    w = ceilTo(Math.max(minSize + 2 * item.bezel, item.utility?.offset.w ?? 0), quantum);
    h = ceilTo(Math.max(minSize + 2 * item.bezel, item.utility?.offset.h ?? 0), quantum);
  }
  if (isRound(item)) w = h = Math.max(w, h);
  return { w: Math.min(w, item.rect.w), h: Math.min(h, item.rect.h) };
}

/**
 * The largest size the piece may be resized to: what a saved wall may hold (`doc/limits.ts`),
 * so no drag makes a wall that will not open again. Any piece: 100 ft a side. A TV: the
 * outline in its present proportions whose corner-to-corner is the schema's 200" diagonal,
 * so its screen, which is inside that, is never more whichever sides are dragged. As with
 * the least size, a piece that is already bigger (imported so) is not forced to shrink:
 * its own size is then the ceiling.
 */
export function maxResizeSize(item: GalleryItem, quantum: number): { w: number; h: number } {
  let w: number = MAX_LENGTH;
  let h: number = MAX_LENGTH;
  if (item.type === 'tv') {
    const diagonal = MAX_DIAGONAL_INCHES * SX_PER_INCH;
    const scale = diagonal / Math.hypot(item.rect.w, item.rect.h);
    w = Math.floor((item.rect.w * scale) / quantum) * quantum;
    h = Math.floor((item.rect.h * scale) / quantum) * quantum;
  }
  if (isRound(item)) w = h = Math.min(w, h);
  return { w: Math.max(w, item.rect.w), h: Math.max(h, item.rect.h) };
}

/** A piece that is as wide as it is tall by its nature: a round mirror, a circle object. */
export function isRound(item: GalleryItem): boolean {
  return (item.type === 'mirror' && item.shape === 'round') || (item.type === 'object' && item.shape === 'circle');
}

export function resizePieceOf(item: GalleryItem, quantum: number): ResizePiece {
  return {
    rect: item.rect,
    lockByDefault: aspectLockedByDefault(item.type),
    uniform: isRound(item),
    min: minResizeSize(item, quantum),
    max: maxResizeSize(item, quantum),
    standardSizes: item.type === 'frame' || item.type === 'canvas',
    ...(item.type === 'tv' ? tvResize(item) : {}),
  };
}

/**
 * How an area resizes: free proportions with every handle, at least `MIN_AREA_SIDE` each
 * way (or its own size, if it is already smaller), no standard sizes, and kept to `wall`.
 */
export function resizePieceOfArea(area: Pick<LayoutAreaDoc, 'rect'>, wall: Box): ResizePiece {
  return {
    rect: area.rect,
    lockByDefault: false,
    uniform: false,
    min: { w: Math.min(MIN_AREA_SIDE, area.rect.w), h: Math.min(MIN_AREA_SIDE, area.rect.h) },
    standardSizes: false,
    within: wall,
  };
}

/**
 * `r` with the edges that are past `within` brought back to it. Only an edge that moved can
 * be out (the piece starts inside), so this never takes a side under its minimum.
 */
function keptWithin(r: Rect, within: Box | undefined): Rect {
  if (within === undefined) return r;
  const x0 = Math.max(r.x, within.x);
  const y0 = Math.max(r.y, within.y);
  const x1 = Math.min(r.x + r.w, within.x + within.w);
  const y1 = Math.min(r.y + r.h, within.y + within.h);
  if (x0 === r.x && y0 === r.y && x1 === r.x + r.w && y1 === r.y + r.h) return r;
  return rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
}

/** A TV scales its screen inside a fixed bezel (when it has a screen at all) and snaps to the TV presets. */
function tvResize(item: Extract<GalleryItem, { type: 'tv' }>): Pick<ResizePiece, 'inset' | 'presets'> {
  const hasScreen = item.bezel > 0 && tvScreenOf(item.rect.w, item.rect.h, item.bezel) !== null;
  return { ...(hasScreen ? { inset: item.bezel } : {}), presets: tvPresetSizes(item.bezel) };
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

/**
 * The one of `sizes` nearest `w` x `h` and within `threshold` of it on every side that is
 * `free` to change; a side that is not free has to match exactly.
 */
export function nearestNamedSize(
  sizes: readonly NamedSize[],
  w: number,
  h: number,
  threshold: number,
  free: { readonly w: boolean; readonly h: boolean },
): NamedSize | null {
  let best: NamedSize | null = null;
  let bestOff = Infinity;
  for (const size of sizes) {
    const dw = Math.abs(size.w - w);
    const dh = Math.abs(size.h - h);
    if (dw > (free.w ? threshold : 0) || dh > (free.h ? threshold : 0)) continue;
    if (Math.max(dw, dh) < bestOff) {
      best = size;
      bestOff = Math.max(dw, dh);
    }
  }
  return best;
}

/** `r` with a band `by` wide added all round (taken off, when negative). */
const outset = (r: Rect | Box, by: number): Rect => rect(r.x - by, r.y - by, r.w + 2 * by, r.h + 2 * by);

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
  inset: number,
): Rect | null {
  const d = DIRECTIONS[handle];
  // The edges that meet the guides are the piece's own, outside any inset.
  const { dx, dy } = snapEdges(outset(base, inset), draggedEdges(handle), context.index, sx(threshold), opts.quantum);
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
  if (w > (opts.max?.w ?? Infinity) || h > (opts.max?.h ?? Infinity)) return null;
  return placeResized(piece.rect, handle, opts.fromCenter, w, h, opts.quantum);
}

/**
 * Where a resize stands with the pointer `travel` from where it went down: the rect, the
 * guides its dragged edges are on, and the standard size it is at, if any.
 *
 * Snapping, when it is on: a standard frame size within the threshold on every side being
 * dragged wins (frames and canvases only; a TV takes the TV presets instead); failing that, the dragged edges go to the smart
 * guides in range. A standard size is taken exactly, so an A-series size, which is not a
 * whole number of eighths, can leave the dragged corner 1/16" off the grid: the anchored
 * corner is what stays put.
 */
export function resizeDrag(held: ResizePiece, handle: Handle, travel: Point, mods: ResizeMods, snap: ResizeSnap, quantum: number): Resized {
  // With an inset, everything below works on what is inside it; `outer` puts the band back.
  const inset = held.inset ?? 0;
  const piece: ResizePiece =
    inset === 0
      ? held
      : {
          ...held,
          rect: outset(held.rect, -inset),
          min: { w: held.min.w - 2 * inset, h: held.min.h - 2 * inset },
          ...(held.max === undefined ? {} : { max: { w: held.max.w - 2 * inset, h: held.max.h - 2 * inset } }),
        };
  const outer = (r: Rect): Rect => (inset === 0 ? r : outset(r, inset));

  const lockAspect = lockAspectFor(piece, handle, mods.shift);
  const opts: ResizeOptions = {
    lockAspect,
    minSize: sx(MIN_RESIZE),
    quantum: sx(quantum),
    fromCenter: mods.alt,
    min: piece.min,
    ...(piece.max === undefined ? {} : { max: piece.max }),
  };
  const base = resizeRect(piece.rect, handle, travel, opts);
  const nameOf = (r: Rect): string | null => {
    if (piece.standardSizes) return standardSizeName(r.w, r.h);
    return piece.presets?.find((p) => p.w === r.w && p.h === r.h)?.name ?? null;
  };
  /** `r` is the rect inside the inset. */
  const done = (r: Rect, guides: readonly SnapGuide[]): Resized => {
    const kept = keptWithin(outer(r), held.within);
    return { rect: kept, guides, sizeName: nameOf(kept) };
  };
  const { context, threshold } = snap;
  if (threshold === null) return done(base, NO_GUIDES);
  const guidesOn = (r: Rect): readonly SnapGuide[] => (context === null ? NO_GUIDES : guidesAt(outer(r), context.index, draggedEdges(handle)));

  if (!piece.uniform && (piece.standardSizes || piece.presets !== undefined)) {
    const d = DIRECTIONS[handle];
    // A locked drag changes both sides whichever handle it is.
    const free = { w: d.x !== 0 || lockAspect, h: d.y !== 0 || lockAspect };
    const dragged = outer(base);
    const standard = piece.standardSizes
      ? nearestFrameSize(dragged.w, dragged.h, threshold, free)
      : nearestNamedSize(piece.presets ?? [], dragged.w, dragged.h, threshold, free);
    const fits = standard !== null && standard.w <= (held.max?.w ?? Infinity) && standard.h <= (held.max?.h ?? Infinity);
    if (standard !== null && fits && standard.w >= held.min.w && standard.h >= held.min.h) {
      const snapped = placeResized(piece.rect, handle, mods.alt, standard.w - 2 * inset, standard.h - 2 * inset, quantum);
      return done(snapped, guidesOn(snapped));
    }
  }
  const guided = context === null ? null : snapToGuides(piece, handle, opts, base, context, threshold, inset);
  const result = guided ?? base;
  return done(result, guidesOn(result));
}
