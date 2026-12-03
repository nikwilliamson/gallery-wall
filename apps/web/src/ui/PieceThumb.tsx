import type { CSSProperties } from 'react';

/**
 * How a thumbnail is painted. Colours are CSS colours: a piece's own stored colour, a canvas
 * theme colour or a token variable.
 * - `frame`: a small framed picture: the frame colour as the border, the mat, and (when the
 *   thumb is big enough to show it) a picture area in a pale tint inside the mat.
 * - `canvas`: a face in its tint with a thin darker edge.
 * - `solid`: one fill and an edge of its own (a TV, an object).
 */
export type ThumbLook =
  | { readonly kind: 'frame'; readonly frame: string; readonly mat: string; readonly art: string }
  | { readonly kind: 'canvas'; readonly face: string }
  | { readonly kind: 'solid'; readonly fill: string; readonly edge: string };

interface PieceThumbProps {
  /** Size on screen, in whole pixels. */
  w: number;
  h: number;
  look: ThumbLook;
  shape?: 'rect' | 'ellipse';
}

/** Below this on its shorter side a framed picture is its border and a tint: there is no room for a mat. */
export const THUMB_MAT_MIN_PX = 14;
/** How far in from the frame the picture area starts, as a fraction of the thumb's shorter side. */
const ART_INSET = 0.22;

/** The frame's width on screen: thin on a tiny thumb, 2px from about a 20px one. */
function framePx(short: number): number {
  return short < 10 ? 1 : short < 20 ? 1.5 : 2;
}

/**
 * A piece drawn small, as it looks on the wall: a framed picture, a canvas, or a plain shape,
 * with a soft contact shadow (`--thumb-shadow`). Sizes are data, so they go in `style`.
 */
export function PieceThumb({ w, h, look, shape = 'rect' }: PieceThumbProps) {
  const short = Math.min(w, h);
  const round = shape === 'ellipse' ? '50%' : '1px';
  const base: CSSProperties = { width: w, height: h, borderRadius: round, boxShadow: 'var(--thumb-shadow)' };
  if (look.kind === 'canvas') {
    return <span aria-hidden className="box-border block shrink-0" style={{ ...base, background: look.face, border: '1px solid var(--thumb-edge)' }} />;
  }
  if (look.kind === 'solid') {
    return <span aria-hidden className="box-border block shrink-0" style={{ ...base, background: look.fill, border: `1px solid ${look.edge}` }} />;
  }
  const withMat = short >= THUMB_MAT_MIN_PX;
  const inset = Math.round(short * ART_INSET);
  return (
    <span
      aria-hidden
      className="relative box-border block shrink-0"
      style={{ ...base, background: withMat ? look.mat : look.art, border: `${framePx(short)}px solid ${look.frame}` }}
    >
      {withMat && (
        <span
          className="absolute block"
          style={{ inset: Math.max(1, inset - framePx(short)), background: look.art, borderRadius: shape === 'ellipse' ? '50%' : undefined }}
        />
      )}
    </span>
  );
}
