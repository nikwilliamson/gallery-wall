/**
 * Sculpture and object pieces (ITEM-7): the shapes an object can be and the arithmetic
 * behind them. Pure TS.
 *
 * Whatever its shape, an object collides and is laid out by its bounding box (A-23). A
 * polygon is a regular n-gon or a list of points, each a fraction (0..1) of the bounding
 * box measured from its LEFT and BOTTOM edges, like everything else on the wall (+y up).
 * There is no vertex editor in v1: the inspector only regenerates regular points.
 */
import { inches, inchesRounded, SX_PER_INCH, sx } from '@salon/geometry';
import type { ObjectItem, Rect, Sx } from './types';

export type ObjectShape = ObjectItem['shape'];
export type UnitPoint = readonly [number, number];

export const OBJECT_SHAPES: readonly ObjectShape[] = ['rect', 'circle', 'ellipse', 'roundedRect', 'polygon'];

/** What each shape is called, in sentence case. */
export const OBJECT_SHAPE_NAMES: Record<ObjectShape, string> = {
  rect: 'Rectangle',
  circle: 'Circle',
  ellipse: 'Ellipse',
  roundedRect: 'Rounded rectangle',
  polygon: 'Polygon',
};

export const MIN_POLYGON_SIDES = 3;
export const MAX_POLYGON_SIDES = 12;
export const DEFAULT_POLYGON_SIDES = 6;

/** Fractions are kept to this many places: finer than 1/16" on any wall, and stable in JSON. */
const PLACES = 6;
const round = (n: number): number => {
  const r = Math.round(n * 10 ** PLACES) / 10 ** PLACES;
  // `+ 0` turns a -0 into 0; the clamp keeps rounding noise inside the box.
  return Math.min(1, Math.max(0, r)) + 0;
};

/**
 * A regular polygon of `sides` sides as fractions of its bounding box: the first vertex is
 * at the top, the rest follow clockwise, and the polygon is stretched to touch all four
 * sides of the box (a hexagon in a square box is a little wider than a true one, which is
 * what "a hexagon 12" x 12"" means on a wall plan). `sides` is held to 3..12.
 */
export function regularPolygonPoints(sides: number): UnitPoint[] {
  const n = Math.min(MAX_POLYGON_SIDES, Math.max(MIN_POLYGON_SIDES, Math.round(sides)));
  const raw: Array<[number, number]> = [];
  for (let k = 0; k < n; k++) {
    const angle = Math.PI / 2 - (2 * Math.PI * k) / n;
    raw.push([Math.cos(angle), Math.sin(angle)]);
  }
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  return raw.map(([x, y]) => [round((x - x0) / w), round((y - y0) / h)] as const);
}

/**
 * The points turned a quarter turn with the piece (A-2): clockwise on the way `to` 90°,
 * back again on the way to 0°, so two rotations give the points they started as.
 */
export function rotatedPoints(points: readonly UnitPoint[], to: 0 | 90): UnitPoint[] {
  return points.map(([x, y]) => (to === 90 ? ([round(y), round(1 - x)] as const) : ([round(1 - y), round(x)] as const)));
}

/** The points an object's polygon is drawn from: its own, or a regular hexagon when it has none (or too few to enclose anything). */
export function polygonPointsOf(item: Pick<ObjectItem, 'points' | 'rotation'>): readonly UnitPoint[] {
  if (item.points !== null && item.points.length >= MIN_POLYGON_SIDES) return item.points;
  const regular = regularPolygonPoints(DEFAULT_POLYGON_SIDES);
  return item.rotation === 90 ? rotatedPoints(regular, 90) : regular;
}

/** How many sides the object's polygon has. */
export function polygonSides(item: Pick<ObjectItem, 'points' | 'rotation'>): number {
  return polygonPointsOf(item).length;
}

/** Regular points for `sides` sides, the way up the piece is now. */
export function regularPointsFor(sides: number, rotation: 0 | 90): UnitPoint[] {
  const regular = regularPolygonPoints(sides);
  return rotation === 90 ? rotatedPoints(regular, 90) : regular;
}

/** Why a typed number of sides is refused, or null when it is fine. */
export function checkPolygonSides(sides: number): string | null {
  if (!Number.isInteger(sides)) return 'Enter a whole number of sides';
  if (sides < MIN_POLYGON_SIDES || sides > MAX_POLYGON_SIDES) return `A polygon has ${MIN_POLYGON_SIDES} to ${MAX_POLYGON_SIDES} sides`;
  return null;
}

/** The largest corner radius a box takes: half its shorter side. */
export function maxCornerRadius(size: Pick<Rect, 'w' | 'h'>): Sx {
  return sx(Math.floor(Math.min(size.w, size.h) / 2));
}

/** A tenth of the shorter side, capped at 1": what a rounded rectangle starts with. */
export function defaultCornerRadius(size: Pick<Rect, 'w' | 'h'>): Sx {
  const tenth = inchesRounded(Math.min(size.w, size.h) / SX_PER_INCH / 10);
  return sx(Math.min(tenth, inches(1)));
}

/** The radius a rounded rectangle is drawn with: its own, held to what the box allows. */
export function cornerRadiusOf(item: Pick<ObjectItem, 'rect' | 'cornerRadius'>): number {
  return Math.max(0, Math.min(item.cornerRadius ?? defaultCornerRadius(item.rect), Math.min(item.rect.w, item.rect.h) / 2));
}

/**
 * What changes on an object when it takes another shape. A circle is as wide as it is
 * tall, so `squareSide` is the side the caller must resize it to (the shorter one), or
 * null when it is square already or the shape is not a circle. A rounded rectangle gets a
 * radius if it has none, and a polygon regular points if it has none; a shape that uses
 * neither keeps what it had, so going back to it restores them.
 */
export function shapeChange(
  item: Pick<ObjectItem, 'rect' | 'cornerRadius' | 'points' | 'rotation'>,
  shape: ObjectShape,
): { patch: Pick<ObjectItem, 'shape'> & Partial<Pick<ObjectItem, 'cornerRadius' | 'points'>>; squareSide: Sx | null } {
  const patch: Pick<ObjectItem, 'shape'> & Partial<Pick<ObjectItem, 'cornerRadius' | 'points'>> = { shape };
  if (shape === 'roundedRect' && item.cornerRadius === null) patch.cornerRadius = defaultCornerRadius(item.rect);
  if (shape === 'polygon' && (item.points === null || item.points.length < MIN_POLYGON_SIDES)) {
    patch.points = regularPointsFor(DEFAULT_POLYGON_SIDES, item.rotation);
  }
  const squareSide = shape === 'circle' && item.rect.w !== item.rect.h ? sx(Math.min(item.rect.w, item.rect.h)) : null;
  return { patch, squareSide };
}
