/**
 * Colors and stroke sizes for the wall SVG. They are applied as presentation attributes,
 * never CSS classes, so the same SVG serializes to PDF and PNG unchanged.
 * Lengths are in viewBox units (sixteenths of an inch).
 */
export interface WallTheme {
  readonly wallFill: string;
  readonly wallStroke: string;
  readonly wallStrokeWidth: number;
  readonly obstacleFill: string;
  readonly obstacleStroke: string;
  /** A staying gallery piece (an obstacle with the role 'piece'): drawn dark, so it reads as part of the arrangement. */
  readonly pieceFill: string;
  readonly haloStroke: string;
  readonly zoneStroke: string;
  readonly anchorStroke: string;
  readonly itemFill: string;
  readonly itemStroke: string;
  readonly itemLabel: string;
  readonly violationFill: string;
  readonly violationStroke: string;
  readonly violationLabel: string;
  readonly lineWidth: number;
  readonly thinLineWidth: number;
  readonly dash: string;
  readonly maxLabelSize: number;
  readonly fontFamily: string;
}

export const debugTheme: WallTheme = {
  wallFill: '#ffffff',
  wallStroke: '#3d4148',
  wallStrokeWidth: 10,
  obstacleFill: '#d5d8dc',
  obstacleStroke: '#9aa0a8',
  pieceFill: '#59606b',
  haloStroke: '#9aa0a8',
  zoneStroke: '#2f6fd0',
  anchorStroke: '#c9891a',
  itemFill: '#dde9fb',
  itemStroke: '#2b4f86',
  itemLabel: '#1c3357',
  violationFill: '#f9cfcc',
  violationStroke: '#c22a20',
  violationLabel: '#7d1610',
  lineWidth: 6,
  thinLineWidth: 4,
  dash: '20 14',
  maxLabelSize: 44,
  fontFamily: 'system-ui, sans-serif',
};
