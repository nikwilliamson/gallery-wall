/**
 * Where a gap readout is drawn (SNAP-2): a dimension line between two edges, a tick at each
 * end and a small label. Pure layout in svg space, so it is the same on screen, in a PDF
 * and in a test.
 */
import type { Box, Point } from './viewport';

export interface DimensionStyle {
  /** Label text size, tick length and the narrowest gap worth drawing, in screen pixels. */
  readonly fontPx: number;
  readonly tickPx: number;
  readonly minPx: number;
}

export interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface DimensionLayout {
  readonly line: Segment;
  readonly ticks: readonly [Segment, Segment];
  /** The label's box (left/top corner, svg space). */
  readonly label: Box;
  /** True when the label sits on the line, inside the gap. */
  readonly inside: boolean;
}

/** Roughly how wide `text` is at `fontPx`, in screen pixels: digits, quotes and fraction slashes. */
export const labelWidthPx = (text: string, fontPx: number): number => text.length * fontPx * 0.56 + 8;
export const labelHeightPx = (fontPx: number): number => fontPx + 5;

/** Clear space kept between the label and the line's ends, the moving piece and the line. */
const INSIDE_MARGIN_PX = 3;
const BESIDE_PIECE_PX = 3;
const BESIDE_LINE_PX = 4;

/**
 * The drawing of a measurement from `from` (on the moving piece's edge) to `to`, both in
 * svg space and level with each other, or null when the gap is under `minPx` on screen.
 *
 * The label goes on the line when the gap has room for it. When it does not, it moves off
 * the line (above a horizontal one, right of a vertical one) and out over the far side of
 * the gap, so it covers neither the line nor the piece being measured from.
 */
export function layoutDimension(from: Point, to: Point, text: string, pxPerUnit: number, style: DimensionStyle): DimensionLayout | null {
  const horizontal = from.y === to.y;
  const length = horizontal ? Math.abs(to.x - from.x) : Math.abs(to.y - from.y);
  if (length * pxPerUnit < style.minPx) return null;
  const px = 1 / pxPerUnit;
  const w = labelWidthPx(text, style.fontPx) * px;
  const h = labelHeightPx(style.fontPx) * px;
  const tick = (style.tickPx / 2) * px;
  const inside = length >= (horizontal ? w : h) + 2 * INSIDE_MARGIN_PX * px;
  const away = Math.sign(horizontal ? to.x - from.x : to.y - from.y);

  if (horizontal) {
    const cx = inside ? (from.x + to.x) / 2 : from.x + away * (BESIDE_PIECE_PX * px + w / 2);
    const cy = inside ? from.y : from.y - (h / 2 + BESIDE_LINE_PX * px);
    return {
      line: { x1: from.x, y1: from.y, x2: to.x, y2: to.y },
      ticks: [
        { x1: from.x, y1: from.y - tick, x2: from.x, y2: from.y + tick },
        { x1: to.x, y1: to.y - tick, x2: to.x, y2: to.y + tick },
      ],
      label: { x: cx - w / 2, y: cy - h / 2, w, h },
      inside,
    };
  }
  const cx = inside ? from.x : from.x + (w / 2 + BESIDE_LINE_PX * px);
  const cy = inside ? (from.y + to.y) / 2 : from.y + away * (BESIDE_PIECE_PX * px + h / 2);
  return {
    line: { x1: from.x, y1: from.y, x2: to.x, y2: to.y },
    ticks: [
      { x1: from.x - tick, y1: from.y, x2: from.x + tick, y2: from.y },
      { x1: to.x - tick, y1: to.y, x2: to.x + tick, y2: to.y },
    ],
    label: { x: cx - w / 2, y: cy - h / 2, w, h },
    inside,
  };
}
