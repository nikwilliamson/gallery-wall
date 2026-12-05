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
import { createRng } from '@salon/layout';
import type { ObjectItem, Rect, Sx } from './types';

export type ObjectShape = ObjectItem['shape'];
export type UnitPoint = readonly [number, number];

export const OBJECT_SHAPES: readonly ObjectShape[] = [
  'rect',
  'circle',
  'ellipse',
  'roundedRect',
  'polygon',
  'arch',
  'capsule',
  'radial',
  'freeform',
];

/** What each shape is called, in sentence case. */
export const OBJECT_SHAPE_NAMES: Record<ObjectShape, string> = {
  rect: 'Rectangle',
  circle: 'Circle',
  ellipse: 'Ellipse',
  roundedRect: 'Rounded rectangle',
  polygon: 'Polygon',
  arch: 'Arch',
  capsule: 'Capsule',
  radial: 'Sunburst',
  freeform: 'Freeform',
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
  return fitToBox(raw);
}

/** Stretches raw points to touch all four sides of the unit box. */
function fitToBox(raw: ReadonlyArray<readonly [number, number]>): UnitPoint[] {
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  return raw.map(([x, y]) => [round((x - x0) / w), round((y - y0) / h)] as const);
}

// ── Sunburst ──────────────────────────────────────────────────────

/** How many rays a sunburst has. */
export const RADIAL_RAYS = 16;
/** The sunburst's centre disc as a fraction of its width, when the catalogue does not say. */
export const DEFAULT_CORE_RATIO = 0.36;
export const MIN_CORE_RATIO = 0.15;
export const MAX_CORE_RATIO = 0.8;

/** The centre disc of a sunburst as a fraction of its width: the catalogue's, or the default, held to a drawable range. */
export function coreRatioOf(item: Pick<ObjectItem, 'catalogRef'>): number {
  const ratio = item.catalogRef?.coreRatio ?? DEFAULT_CORE_RATIO;
  return Math.min(MAX_CORE_RATIO, Math.max(MIN_CORE_RATIO, ratio));
}

/**
 * A sunburst's outline as fractions of its box: `RADIAL_RAYS` rays, the first tip at the
 * top and the rest clockwise, each tip at the box's edge and each valley just outside the
 * centre disc.
 */
export function radialPoints(coreRatio: number): UnitPoint[] {
  const valley = 0.5 * Math.min(0.92, coreRatio + 0.12);
  const n = 2 * RADIAL_RAYS;
  const points: UnitPoint[] = [];
  for (let k = 0; k < n; k++) {
    const angle = Math.PI / 2 - (2 * Math.PI * k) / n;
    const r = k % 2 === 0 ? 0.5 : valley;
    points.push([round(0.5 + r * Math.cos(angle)), round(0.5 + r * Math.sin(angle))] as const);
  }
  return points;
}

// ── Freeform ──────────────────────────────────────────────────────

/** How many points a freeform outline is sampled at. */
export const FREEFORM_POINTS = 48;

/** FNV-1a, 32-bit. */
function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * A soft, organic outline as fractions of its box, the same for the same seed: a circle
 * whose radius wobbles with three low harmonics of seeded size and phase, stretched to
 * touch all four sides of the box. The first point is at the top; the rest follow clockwise.
 */
export function freeformPoints(seed: string): UnitPoint[] {
  const rng = createRng(hashSeed(seed));
  const between = (lo: number, hi: number): number => lo + (hi - lo) * rng.next();
  const a2 = between(0.05, 0.14);
  const a3 = between(0.04, 0.1);
  const a4 = between(0.02, 0.06);
  const p2 = between(0, 2 * Math.PI);
  const p3 = between(0, 2 * Math.PI);
  const p4 = between(0, 2 * Math.PI);
  const raw: Array<[number, number]> = [];
  for (let k = 0; k < FREEFORM_POINTS; k++) {
    const angle = Math.PI / 2 - (2 * Math.PI * k) / FREEFORM_POINTS;
    const r = 1 + a2 * Math.cos(2 * angle + p2) + a3 * Math.cos(3 * angle + p3) + a4 * Math.cos(4 * angle + p4);
    raw.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  return fitToBox(raw);
}

/** What a freeform object's outline is seeded by: its catalogue piece, so every copy of one piece has the same silhouette, else its own id. */
export function freeformSeedOf(item: Pick<ObjectItem, 'id' | 'catalogRef'>): string {
  return item.catalogRef?.id ?? item.id;
}

// ── Arch ──────────────────────────────────────────────────────────

/** How many even steps the arch's curved top is sampled in (an even number, so one sample is the very top). */
export const ARCH_ARC_POINTS = 24;

/**
 * An arch in a `w` x `h` box as fractions of the box: straight sides, a flat bottom and a
 * half-round top of radius `min(w / 2, h)` (a half-ellipse when the box is too short for a
 * full half-circle). It starts at the bottom left and goes up the left side, over the top
 * and down to the bottom right. The arch always stands upright: rotating the piece only
 * swaps its box.
 */
export function archPoints(w: number, h: number): UnitPoint[] {
  const r = Math.min(w / 2, h);
  const spring = h > 0 ? (h - r) / h : 0;
  const ry = 1 - spring;
  const points: UnitPoint[] = [[0, 0]];
  for (let k = 0; k <= ARCH_ARC_POINTS; k++) {
    const angle = Math.PI - (Math.PI * k) / ARCH_ARC_POINTS;
    points.push([round(0.5 + 0.5 * Math.cos(angle)), round(spring + ry * Math.sin(angle))] as const);
  }
  points.push([1, 0]);
  return points;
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
