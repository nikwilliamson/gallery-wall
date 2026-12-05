/**
 * Drawings of the catalogue's objects (`items/wall-objects.json`), one per catalogue id.
 *
 * A drawing is a list of plain SVG shapes in a box `w` by `h` INCHES (the piece's listed size),
 * x to the right and y DOWN from the top-left corner, drawn front-on as the piece hangs on the
 * wall. Later parts paint over earlier ones. When the first part is filled it is taken as the
 * piece's silhouette and gets the hairline edge; every part together casts the shadow. The
 * drawing must touch all four sides of its box (the box is what collides) and stay inside it.
 */

/** `body`: the piece's colour family (its main material). `glass`: mirror glass. `none`: no paint. Else a hex colour. */
export type ArtColor = 'body' | 'glass' | 'none' | `#${string}`;

export interface ArtPaint {
  /** Default `body`. */
  readonly fill?: ArtColor;
  /** Default none. */
  readonly stroke?: ArtColor;
  /** Stroke width in inches. Default 0.15. */
  readonly strokeWidth?: number;
  /** 0..1. Default 1. */
  readonly opacity?: number;
}

export type ArtPart = ArtPaint &
  (
    | { readonly type: 'path'; readonly d: string; readonly evenOdd?: boolean }
    | { readonly type: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }
    | { readonly type: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
    | { readonly type: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly rx?: number }
    | { readonly type: 'line'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }
  );

export interface ObjectArt {
  /** The box in inches: the piece's `sizeInches.w` and `.h`. */
  readonly w: number;
  readonly h: number;
  /** The silhouette first, then details over it. */
  readonly parts: readonly ArtPart[];
}

export type ObjectArtSet = Readonly<Record<string, ObjectArt>>;
