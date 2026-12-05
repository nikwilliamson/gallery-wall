/**
 * The shapes each gallery item is drawn from, in wall coordinates (sixteenths, +y up).
 * Pure rect math: the item components only map these to SVG, and the same boxes will feed
 * the PDF. Every result is clamped so a doc with impossible numbers (moulding wider than
 * the frame) still draws something sensible and never a negative size.
 */
import { FLOATER_GAP, matInsets } from '../../doc/framing';
import {
  archPoints,
  coreRatioOf,
  cornerRadiusOf,
  freeformPoints,
  freeformSeedOf,
  polygonPointsOf,
  radialPoints,
  rotatedPoints,
  type UnitPoint,
} from '../../doc/objects';
import { bracketXs } from '../../doc/shelves';
import type { CanvasItem, FrameItem, MirrorItem, ObjectItem, ShelfItem, TvItem } from '../../doc/types';
import type { Box } from '../viewport';

/** `box` shrunk by the given amount on each side, held at zero size about where it collapses. */
export function insetBox(box: Box, left: number, bottom: number, right: number, top: number): Box {
  const l = Math.max(0, left);
  const b = Math.max(0, bottom);
  const w = Math.max(0, box.w - l - Math.max(0, right));
  const h = Math.max(0, box.h - b - Math.max(0, top));
  return { x: Math.min(box.x + l, box.x + box.w), y: Math.min(box.y + b, box.y + box.h), w, h };
}

const inset = (box: Box, d: number): Box => insetBox(box, d, d, d, d);

/** The widest band that fits all round a box: half its shorter side. */
const maxBand = (box: Box): number => Math.min(box.w, box.h) / 2;

export interface FrameGeometry {
  /** The whole frame: the outside of the moulding. */
  readonly outer: Box;
  /** Inside the moulding: the mat's outer edge, or the opening when there is no mat. */
  readonly sight: Box;
  /** What the artwork shows through. Equal to `sight` without a mat. */
  readonly opening: Box;
  readonly hasMat: boolean;
}

/**
 * Moulding, mat and opening as nested boxes, as the frame hangs. Unrotated, the mat's
 * `top` comes off the top edge (the higher y) and its `bottom` off the bottom. A frame at
 * `rotation` 90 has been turned a quarter turn clockwise, and its mat with it: the bottom
 * width is on the left and the top width on the right (`matInsets`).
 */
export function frameGeometry(item: Pick<FrameItem, 'rect' | 'frameWidth' | 'mat'> & { readonly rotation?: 0 | 90 }): FrameGeometry {
  const outer: Box = item.rect;
  const sight = inset(outer, Math.min(item.frameWidth, maxBand(outer)));
  const { mat } = item;
  if (mat === null) return { outer, sight, opening: sight, hasMat: false };
  const m = matInsets(mat, item.rotation ?? 0);
  return { outer, sight, opening: insetBox(sight, m.left, m.bottom, m.right, m.top), hasMat: true };
}

export { FLOATER_GAP };

export interface CanvasGeometry {
  readonly outer: Box;
  /** Inside the floater frame: the gap shows here around the face. Null without a floater. */
  readonly recess: Box | null;
  /** The painted face of the canvas. */
  readonly face: Box;
}

/** A canvas is its face; with a floater, a thin frame, then a small gap, then the face. */
export function canvasGeometry(item: Pick<CanvasItem, 'rect' | 'floater'>): CanvasGeometry {
  const outer: Box = item.rect;
  if (item.floater === null) return { outer, recess: null, face: outer };
  const recess = inset(outer, Math.min(item.floater.width, maxBand(outer)));
  // The gap gives way before the face does: it takes at most a quarter of what is left.
  const face = inset(recess, Math.min(FLOATER_GAP, maxBand(recess) / 2));
  return { outer, recess, face };
}

export interface Ellipse {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

export type MirrorGeometry =
  | { readonly shape: 'rect'; readonly outer: Box; readonly glass: Box }
  | { readonly shape: 'round' | 'oval'; readonly outer: Ellipse; readonly glass: Ellipse };

/**
 * A mirror's frame ring and glass. A round mirror is the circle inscribed in its bounding
 * box (A-23), centred; an oval is the ellipse that fills the box.
 */
export function mirrorGeometry(item: Pick<MirrorItem, 'rect' | 'shape' | 'frameWidth'>): MirrorGeometry {
  const box: Box = item.rect;
  const band = Math.min(item.frameWidth, maxBand(box));
  if (item.shape === 'rect') return { shape: 'rect', outer: box, glass: inset(box, band) };
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const r = maxBand(box);
  const [rx, ry] = item.shape === 'round' ? [r, r] : [box.w / 2, box.h / 2];
  return { shape: item.shape, outer: { cx, cy, rx, ry }, glass: { cx, cy, rx: rx - band, ry: ry - band } };
}

export interface TvGeometry {
  /** The whole TV: the outside of the bezel. */
  readonly outer: Box;
  /** Inside the bezel. */
  readonly screen: Box;
  /** What is marked behind the TV, in wall coordinates and cut to the TV's outline; null when nothing is. */
  readonly utility: Box | null;
  /** Where the label goes: the screen, or the taller part of it above or below the marker. */
  readonly labelBox: Box;
  /** Where the marker's caption goes when it does not fit inside the marker: the strip of screen under it, or over it. */
  readonly captionBox: Box | null;
}

/** The part of `a` inside `b`; a zero-size box at `a`'s clamped corner when they do not meet. */
function clipBox(a: Box, b: Box): Box {
  const x = Math.max(b.x, Math.min(a.x, b.x + b.w));
  const y = Math.max(b.y, Math.min(a.y, b.y + b.h));
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}

/**
 * A TV's bezel and screen, and the marker for the outlet or cable box behind it, whose
 * offset is measured from the TV's left and bottom edges. The label keeps clear of the
 * marker: it takes the screen above it or below it, whichever is taller.
 */
export function tvGeometry(item: Pick<TvItem, 'rect' | 'bezel' | 'utility'>): TvGeometry {
  const outer: Box = item.rect;
  const screen = inset(outer, Math.min(item.bezel, maxBand(outer)));
  if (item.utility === null) return { outer, screen, utility: null, labelBox: screen, captionBox: null };
  const { offset } = item.utility;
  const utility = clipBox({ x: outer.x + offset.x, y: outer.y + offset.y, w: offset.w, h: offset.h }, outer);
  const top = screen.y + screen.h;
  const above: Box = { x: screen.x, y: utility.y + utility.h, w: screen.w, h: Math.max(0, top - (utility.y + utility.h)) };
  const below: Box = { x: screen.x, y: screen.y, w: screen.w, h: Math.max(0, utility.y - screen.y) };
  const labelAbove = above.h >= below.h;
  // The caption goes on the other side of the marker from the label, in a strip as wide as the screen.
  const captionBox = labelAbove ? below : above;
  return { outer, screen, utility, labelBox: labelAbove ? above : below, captionBox: captionBox.h > 0 ? captionBox : null };
}

export interface WallPoint {
  readonly x: number;
  readonly y: number;
}

export type ObjectGeometry = (
  | { readonly shape: 'rect'; readonly box: Box }
  | { readonly shape: 'roundedRect'; readonly box: Box; readonly radius: number }
  | { readonly shape: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly shape: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly shape: 'polygon'; readonly points: readonly WallPoint[] }
  | {
      readonly shape: 'radial';
      /** The rays' outline. */
      readonly points: readonly WallPoint[];
      /** The centre disc the rays come out of. */
      readonly core: Ellipse;
    }
) & {
  /** Where the label goes: centered on the bounding box, inside the shape. */
  readonly labelBox: Box;
};

/** `box` scaled about its center. */
const scaled = (box: Box, by: number): Box => ({ x: box.x + (box.w * (1 - by)) / 2, y: box.y + (box.h * (1 - by)) / 2, w: box.w * by, h: box.h * by });

/** Unit points (fractions of the box from its left and bottom edges) in wall coordinates. */
const toWall = (points: readonly UnitPoint[], box: Box): WallPoint[] => points.map(([x, y]) => ({ x: box.x + x * box.w, y: box.y + y * box.h }));

/**
 * An object's outline in wall coordinates. Whatever the shape, its bounding box is the
 * item's rect (A-23): a circle is inscribed in it and centered, an ellipse fills it, a
 * rounded rectangle's radius is held to half its shorter side, and a polygon's points
 * (fractions of the box from its left and bottom edges) are scaled to it; a polygon with
 * points of its own is drawn from them as given, one with none as a regular hexagon.
 * A capsule is a rounded rectangle with fully round ends; an arch stands upright in its box
 * whichever way the piece is turned; a freeform outline is seeded by its catalogue piece
 * (or its own id) and turns with the piece; a sunburst is its rays plus a centre disc.
 */
export function objectGeometry(
  item: Pick<ObjectItem, 'id' | 'rect' | 'shape' | 'cornerRadius' | 'points' | 'rotation' | 'catalogRef'>,
): ObjectGeometry {
  const box: Box = item.rect;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  switch (item.shape) {
    case 'rect':
      return { shape: 'rect', box, labelBox: box };
    case 'roundedRect':
      return { shape: 'roundedRect', box, radius: cornerRadiusOf(item), labelBox: box };
    case 'circle': {
      const r = maxBand(box);
      return { shape: 'circle', cx, cy, r, labelBox: scaled({ x: cx - r, y: cy - r, w: 2 * r, h: 2 * r }, 0.7) };
    }
    case 'ellipse':
      return { shape: 'ellipse', cx, cy, rx: box.w / 2, ry: box.h / 2, labelBox: scaled(box, 0.7) };
    case 'polygon':
      return {
        shape: 'polygon',
        points: toWall(polygonPointsOf(item), box),
        labelBox: scaled(box, 0.6),
      };
    case 'capsule':
      return { shape: 'roundedRect', box, radius: Math.min(box.w, box.h) / 2, labelBox: box };
    case 'arch':
      return {
        shape: 'polygon',
        points: toWall(archPoints(box.w, box.h), box),
        labelBox: scaled({ x: box.x, y: box.y, w: box.w, h: box.h * 0.6 }, 0.8),
      };
    case 'freeform': {
      const unit = freeformPoints(freeformSeedOf(item));
      return {
        shape: 'polygon',
        points: toWall(item.rotation === 90 ? rotatedPoints(unit, 90) : unit, box),
        labelBox: scaled(box, 0.6),
      };
    }
    case 'radial': {
      const ratio = coreRatioOf(item);
      const rx = (box.w / 2) * ratio;
      const ry = (box.h / 2) * ratio;
      return {
        shape: 'radial',
        points: toWall(radialPoints(ratio), box),
        core: { cx, cy, rx, ry },
        labelBox: scaled({ x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry }, 0.7),
      };
    }
  }
}

export interface ShelfGeometry {
  /** The board: the item's rect, whose height is the shelf's thickness. */
  readonly board: Box;
  /** One mark per bracket, hanging just under the board, centered on the bracket and kept within the board's ends. */
  readonly brackets: readonly Box[];
  /** Where the label goes: a strip under the board, which is too thin to hold it. */
  readonly labelBox: Box;
}

/** A shelf's board and the marks under it. `width` and `drop` are a mark's size in wall units. */
export function shelfGeometry(item: Pick<ShelfItem, 'rect' | 'hangPoints'>, width: number, drop: number): ShelfGeometry {
  const board: Box = item.rect;
  const w = Math.min(width, board.w);
  const brackets = bracketXs(item).map((at): Box => {
    const x = Math.min(Math.max(board.x + at - w / 2, board.x), board.x + board.w - w);
    return { x, y: board.y - drop, w, h: drop };
  });
  return { board, brackets, labelBox: { x: board.x, y: board.y - LABEL_STRIP, w: board.w, h: LABEL_STRIP } };
}

/** The strip under a shelf that holds its label: 3". */
const LABEL_STRIP = 48;

/** Rough width of one character of label text, as a fraction of the font size. */
export const CHAR_WIDTH = 0.5;
/** Room a label wants on each side of it, as a fraction of the font size. */
const LABEL_PADDING = 0.25;
/** A label cut shorter than this many characters (before the ellipsis) says nothing: hide it. */
const MIN_LABEL_CHARS = 3;

/**
 * The text to draw for a label inside a space `widthPx` x `heightPx` on screen: the whole
 * label if it fits, the start of it with an ellipsis if it doesn't, or null when the space
 * is too small for even that. An estimate (no font metrics), erring towards cutting early.
 */
export function fitLabel(label: string, widthPx: number, heightPx: number, fontPx: number): string | null {
  const text = label.trim();
  if (text === '' || heightPx < fontPx * (1 + LABEL_PADDING * 2)) return null;
  const room = Math.floor((widthPx - fontPx * LABEL_PADDING * 2) / (fontPx * CHAR_WIDTH));
  if (text.length <= room) return text;
  const kept = room - 1;
  return kept >= MIN_LABEL_CHARS ? `${text.slice(0, kept).trimEnd()}…` : null;
}
