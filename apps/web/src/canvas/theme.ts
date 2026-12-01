/**
 * Colours and stroke sizes for the wall SVG. They are applied as presentation attributes
 * (fill=, stroke=, strokeWidth=), never CSS classes, so the same SVG serializes to PDF and
 * PNG unchanged (A-29). Lengths are in viewBox units (sixteenths of an inch on the wall),
 * except those named `…Px`: screen pixels, which the layers divide by the current scale so
 * hairlines, dashes and labels stay the same size on screen at every zoom.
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
  /** Screen pixels per viewBox unit assumed when the caller gives no scale. */
  readonly defaultPxPerUnit: number;

  /** Trim that counts as a keep-out gets a light diagonal hatch; trim that doesn't stays plain. */
  readonly keepOutHatchStroke: string;
  readonly keepOutHatchOpacity: number;
  readonly keepOutHatchSpacingPx: number;
  readonly keepOutHatchWidthPx: number;

  /** Fixtures are drawn subdued (FIX-3): greys, at reduced opacity. */
  readonly fixtureOpacity: number;
  readonly fixtureFill: string;
  readonly fixtureStroke: string;
  readonly fixtureStrokePx: number;
  /** Door and window casing, and the opening inside it. */
  readonly casingFill: string;
  readonly doorFill: string;
  readonly windowFill: string;
  /** The clearance halo around each fixture. */
  readonly haloStroke: string;
  readonly haloOpacity: number;
  readonly haloStrokePx: number;
  readonly haloDashPx: readonly [number, number];
  readonly labelFill: string;
  readonly labelFontPx: number;
  readonly labelFontFamily: string;
  /** A fixture gets its label once its longer side is at least this big on screen. */
  readonly labelMinSizePx: number;

  readonly zoneStroke: string;
  readonly zoneOpacity: number;
  readonly zoneStrokePx: number;
  readonly zoneDashPx: readonly [number, number];

  readonly selectionStroke: string;
  readonly selectionStrokePx: number;
  /** Gap between a selected object and its outline. */
  readonly selectionOffsetPx: number;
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
  defaultPxPerUnit: 0.25,

  keepOutHatchStroke: '#6b7079',
  keepOutHatchOpacity: 0.4,
  keepOutHatchSpacingPx: 5,
  keepOutHatchWidthPx: 1,

  fixtureOpacity: 0.8,
  fixtureFill: '#dddbd5',
  fixtureStroke: '#8b9098',
  fixtureStrokePx: 1,
  casingFill: '#fbfaf8',
  doorFill: '#e6e2d9',
  windowFill: '#dfe5e8',
  haloStroke: '#3d4148',
  haloOpacity: 0.3,
  haloStrokePx: 1,
  haloDashPx: [3, 3],
  labelFill: '#4b505a',
  labelFontPx: 11,
  labelFontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  labelMinSizePx: 14,

  zoneStroke: '#3d4148',
  zoneOpacity: 0.7,
  zoneStrokePx: 1.25,
  zoneDashPx: [7, 5],

  selectionStroke: '#2563eb',
  selectionStrokePx: 1.5,
  selectionOffsetPx: 3,
};
