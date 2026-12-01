/**
 * Colours and stroke sizes for the wall SVG. They are applied as presentation attributes
 * (fill=, stroke=, strokeWidth=), never CSS classes, so the same SVG serializes to PDF and
 * PNG unchanged (A-29). Lengths are in viewBox units: sixteenths of an inch on the wall.
 */
export interface CanvasTheme {
  readonly wallStroke: string;
  readonly wallStrokeWidth: number;
  readonly trimFill: string;
  readonly trimStroke: string;
  readonly trimStrokeWidth: number;
  /** Wainscot panelling: a light wash over the wall colour, so the wall colour still reads. */
  readonly wainscotFill: string;
  readonly wainscotOpacity: number;
  readonly centerlineStroke: string;
  readonly centerlineStrokeWidth: number;
  readonly centerlineDash: string;
  readonly centerlineOpacity: number;
  /** Wall-space margin around the wall when no viewBox is given (print, thumbnails). */
  readonly defaultMargin: number;
}

export const canvasTheme: CanvasTheme = {
  wallStroke: '#3d4148',
  wallStrokeWidth: 4,
  trimFill: '#ffffff',
  trimStroke: '#8b9098',
  trimStrokeWidth: 2,
  wainscotFill: '#ffffff',
  wainscotOpacity: 0.55,
  centerlineStroke: '#3d4148',
  centerlineStrokeWidth: 2,
  centerlineDash: '16 12',
  centerlineOpacity: 0.35,
  defaultMargin: 32,
};
