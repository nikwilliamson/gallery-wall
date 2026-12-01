/**
 * The shapes each gallery item is drawn from, in wall coordinates (sixteenths, +y up).
 * Pure rect math: the item components only map these to SVG, and the same boxes will feed
 * the PDF. Every result is clamped so a doc with impossible numbers (moulding wider than
 * the frame) still draws something sensible and never a negative size.
 */
import { FLOATER_GAP, matInsets } from '../../doc/framing';
import type { CanvasItem, FrameItem, MirrorItem } from '../../doc/types';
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

/** Rough width of one character of label text, as a fraction of the font size. */
const CHAR_WIDTH = 0.5;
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
