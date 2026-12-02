import { thumbSize } from './thumb';

interface PieceThumbProps {
  /** Size in sixteenths of an inch. */
  w: number;
  h: number;
  /** Pixels per sixteenth. */
  scale: number;
  shape?: 'rect' | 'ellipse';
  /** CSS colours: a piece's own stored colour, a token variable or `currentColor`. */
  fill: string;
  stroke: string;
  strokePx?: number;
}

/** A piece drawn to scale. Sizes are data, so they go in `style`; colours arrive as props. */
export function PieceThumb({ w, h, scale, shape = 'rect', fill, stroke, strokePx = 1 }: PieceThumbProps) {
  const size = thumbSize(w, h, scale);
  return (
    <span
      aria-hidden
      className="box-border block shrink-0"
      style={{
        width: size.w,
        height: size.h,
        background: fill,
        border: `${strokePx}px solid ${stroke}`,
        borderRadius: shape === 'ellipse' ? '50%' : undefined,
        // A token hairline, so a pale piece (a white frame and mat) still shows on a pale row.
        boxShadow: '0 0 0 1px var(--border)',
      }}
    />
  );
}
