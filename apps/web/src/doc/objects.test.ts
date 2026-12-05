import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createObject } from './defaults';
import { nextItemLabel, rotatedItem } from './items';
import { createPiece, libraryPiece, OBJECT_PIECES, pieceOutline, pieceSize, SHELF_PIECES } from './library';
import {
  archPoints,
  checkPolygonSides,
  coreRatioOf,
  cornerRadiusOf,
  DEFAULT_CORE_RATIO,
  defaultCornerRadius,
  FREEFORM_POINTS,
  freeformPoints,
  freeformSeedOf,
  MAX_CORE_RATIO,
  maxCornerRadius,
  MIN_CORE_RATIO,
  OBJECT_SHAPE_NAMES,
  OBJECT_SHAPES,
  polygonPointsOf,
  polygonSides,
  RADIAL_RAYS,
  radialPoints,
  regularPointsFor,
  regularPolygonPoints,
  rotatedPoints,
  shapeChange,
  type UnitPoint,
} from './objects';
import { parseDoc } from './schema';
import { checkBracketInset, checkCornerRadius } from './validate';
import type { GalleryItem, WallDoc } from './types';

const valid = (item: GalleryItem): void => {
  const doc: WallDoc = createEmptyDoc();
  doc.items[item.id] = item;
  doc.itemOrder.push(item.id);
  const parsed = parseDoc(JSON.parse(JSON.stringify(doc)));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
};

describe('regularPolygonPoints', () => {
  it('starts at the top, goes clockwise, and touches all four sides of the box', () => {
    for (let n = 3; n <= 12; n++) {
      const points = regularPolygonPoints(n);
      expect(points).toHaveLength(n);
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      expect(Math.min(...xs)).toBe(0);
      expect(Math.max(...xs)).toBe(1);
      expect(Math.min(...ys)).toBe(0);
      expect(Math.max(...ys)).toBe(1);
      // The first vertex is the top one, in the middle; the second is to its right.
      expect(points[0]).toEqual([0.5, 1]);
      expect(points[1]?.[0]).toBeGreaterThan(0.5);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives a triangle, a square on its point and a hexagon their familiar corners', () => {
    expect(regularPolygonPoints(3)).toEqual([
      [0.5, 1],
      [1, 0],
      [0, 0],
    ]);
    expect(regularPolygonPoints(4)).toEqual([
      [0.5, 1],
      [1, 0.5],
      [0.5, 0],
      [0, 0.5],
    ]);
    expect(regularPolygonPoints(6)).toEqual([
      [0.5, 1],
      [1, 0.75],
      [1, 0.25],
      [0.5, 0],
      [0, 0.25],
      [0, 0.75],
    ]);
  });

  it('is symmetric left to right', () => {
    for (let n = 3; n <= 12; n++) {
      const points = regularPolygonPoints(n);
      for (let k = 1; k < n; k++) {
        const a = points[k];
        const b = points[n - k];
        expect(a?.[0]).toBeCloseTo(1 - (b?.[0] ?? NaN), 5);
        expect(a?.[1]).toBeCloseTo(b?.[1] ?? NaN, 5);
      }
    }
  });

  it('holds the number of sides to 3..12', () => {
    expect(regularPolygonPoints(1)).toHaveLength(3);
    expect(regularPolygonPoints(40)).toHaveLength(12);
    expect(regularPolygonPoints(4.6)).toHaveLength(5);
    expect(checkPolygonSides(2)).toMatch(/3 to 12/);
    expect(checkPolygonSides(13)).toMatch(/3 to 12/);
    expect(checkPolygonSides(4.5)).toMatch(/whole number/);
    expect(checkPolygonSides(3)).toBeNull();
    expect(checkPolygonSides(12)).toBeNull();
  });
});

describe('rotatedPoints', () => {
  const triangle = regularPolygonPoints(3);

  it('turns the points a quarter turn clockwise: the top vertex goes to the right', () => {
    expect(rotatedPoints(triangle, 90)).toEqual([
      [1, 0.5],
      [0, 0],
      [0, 1],
    ]);
  });

  it('comes back exactly after a turn each way', () => {
    for (let n = 3; n <= 12; n++) {
      const points = regularPolygonPoints(n);
      expect(rotatedPoints(rotatedPoints(points, 90), 0)).toEqual(points);
    }
  });

  it('an object’s points turn with it, and its box swaps sides', () => {
    const object = createObject(rect(inches(10), inches(10), inches(12), inches(8)), { shape: 'polygon', points: triangle });
    const turned = rotatedItem(object);
    expect(turned.rotation).toBe(90);
    expect(turned.rect.w).toBe(inches(8));
    expect(turned.rect.h).toBe(inches(12));
    expect(turned.points).toEqual(rotatedPoints(triangle, 90));
    expect(rotatedItem(turned).points).toEqual(triangle);
    valid(turned);
    // A shape with no points has none to turn.
    expect(rotatedItem(createObject(rect(0, 0, 160, 160), { shape: 'ellipse' })).points).toBeNull();
  });
});

describe('what an object is drawn from', () => {
  it('a polygon with points of its own keeps them; one with none is a regular hexagon the way up it is', () => {
    const own = [
      [0, 0],
      [1, 0],
      [0.2, 1],
    ] as const;
    expect(polygonPointsOf({ points: own, rotation: 0 })).toBe(own);
    expect(polygonPointsOf({ points: null, rotation: 0 })).toEqual(regularPolygonPoints(6));
    expect(polygonPointsOf({ points: null, rotation: 90 })).toEqual(rotatedPoints(regularPolygonPoints(6), 90));
    // Too few points to enclose anything: the default again.
    expect(polygonPointsOf({ points: [[0, 0]], rotation: 0 })).toHaveLength(6);
    expect(polygonSides({ points: own, rotation: 0 })).toBe(3);
    expect(regularPointsFor(5, 90)).toEqual(rotatedPoints(regularPolygonPoints(5), 90));
  });

  it('a corner radius is at most half the shorter side', () => {
    const size = { w: inches(12), h: inches(16) };
    expect(maxCornerRadius(size)).toBe(inches(6));
    expect(maxCornerRadius({ w: inches(12), h: 15 as never })).toBe(7);
    expect(defaultCornerRadius(size)).toBe(inches(1));
    expect(defaultCornerRadius({ w: inches(5), h: inches(5) })).toBe(inches(0.5));
    expect(cornerRadiusOf({ rect: rect(0, 0, inches(12), inches(16)), cornerRadius: inches(2) })).toBe(inches(2));
    expect(cornerRadiusOf({ rect: rect(0, 0, inches(12), inches(16)), cornerRadius: inches(9) })).toBe(inches(6));
    expect(cornerRadiusOf({ rect: rect(0, 0, inches(12), inches(16)), cornerRadius: null })).toBe(inches(1));
    const check = checkCornerRadius(size, 'imperial');
    expect(check(inches(6))).toBeNull();
    expect(check((inches(6) + 1) as never)).toBe('The radius cannot be more than half the shorter side (6")');
  });

  it('a bracket inset is held to less than half the shelf', () => {
    const check = checkBracketInset(inches(24), 'imperial');
    expect(check(inches(11))).toBeNull();
    expect(check(inches(12))).toMatch(/at most 11 15\/16"/);
  });
});

describe('shapeChange', () => {
  const base = createObject(rect(inches(10), inches(10), inches(16), inches(10)));

  it('a circle asks for a square on the shorter side, unless the piece is square already', () => {
    expect(shapeChange(base, 'circle')).toEqual({ patch: { shape: 'circle' }, squareSide: inches(10) });
    expect(shapeChange({ ...base, rect: rect(0, 0, 160, 160) }, 'circle').squareSide).toBeNull();
    expect(shapeChange(base, 'ellipse')).toEqual({ patch: { shape: 'ellipse' }, squareSide: null });
  });

  it('a rounded rectangle gets a radius and a polygon its points, once', () => {
    expect(shapeChange(base, 'roundedRect').patch).toEqual({ shape: 'roundedRect', cornerRadius: inches(1) });
    expect(shapeChange({ ...base, cornerRadius: inches(3) }, 'roundedRect').patch).toEqual({ shape: 'roundedRect' });
    expect(shapeChange(base, 'polygon').patch).toEqual({ shape: 'polygon', points: regularPolygonPoints(6) });
    expect(shapeChange({ ...base, rotation: 90 }, 'polygon').patch.points).toEqual(rotatedPoints(regularPolygonPoints(6), 90));
    const own = regularPolygonPoints(5);
    expect(shapeChange({ ...base, points: own }, 'polygon').patch).toEqual({ shape: 'polygon' });
  });
});

describe('the library’s objects and shelves', () => {
  it('offers the five shapes at their listed sizes, whichever way the library is turned', () => {
    expect(OBJECT_PIECES.map((p) => [p.id, p.name, p.w / 16, p.h / 16])).toEqual([
      ['object:rect', 'Rectangle', 12, 12],
      ['object:circle', 'Circle', 12, 12],
      ['object:ellipse', 'Ellipse', 16, 10],
      ['object:roundedRect', 'Rounded rectangle', 12, 16],
      ['object:polygon', 'Polygon', 12, 12],
    ]);
    const ellipse = libraryPiece('object:ellipse');
    if (ellipse === null) throw new Error('no ellipse');
    expect(pieceSize(ellipse, 'portrait')).toEqual({ w: inches(16), h: inches(10) });
    expect(pieceSize(ellipse, 'landscape')).toEqual({ w: inches(16), h: inches(10) });
    expect(OBJECT_PIECES.map(pieceOutline)).toEqual(['rect', 'round', 'oval', 'rect', 'rect']);
  });

  it('makes each object with what its shape needs, labelled Object 1, Object 2…', () => {
    let doc = createEmptyDoc();
    const made = OBJECT_PIECES.map((piece) => {
      const item = createPiece(doc, piece, 'portrait', { x: inches(10), y: inches(10) });
      doc = { ...doc, items: { ...doc.items, [item.id]: item }, itemOrder: [...doc.itemOrder, item.id] };
      return item;
    });
    expect(made.map((item) => item.label)).toEqual(['Object 1', 'Object 2', 'Object 3', 'Object 4', 'Object 5']);
    expect(made.map((item) => (item.type === 'object' ? [item.shape, item.cornerRadius, item.points?.length ?? null, item.depth] : null))).toEqual([
      ['rect', null, null, null],
      ['circle', null, null, null],
      ['ellipse', null, null, null],
      ['roundedRect', inches(1), null, null],
      ['polygon', null, 6, null],
    ]);
    expect(nextItemLabel(doc, 'object')).toBe('Object 6');
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
  });

  it('offers shelves 24", 36" and 48" long, 3/4" thick, 5 1/2" deep, with their brackets', () => {
    expect(SHELF_PIECES.map((p) => [p.id, p.name, p.w / 16, p.h])).toEqual([
      ['shelf:24', '24"', 24, 12],
      ['shelf:36', '36"', 36, 12],
      ['shelf:48', '48"', 48, 12],
    ]);
    const doc = createEmptyDoc();
    const shelves = SHELF_PIECES.map((piece) => createPiece(doc, piece, 'landscape', { x: inches(10), y: inches(10) }));
    for (const shelf of shelves) {
      expect(shelf).toMatchObject({ type: 'shelf', label: 'Shelf 1', depth: 88, childIds: [], childGap: inches(2), rotation: 0 });
      expect(shelf.rect.h).toBe(12);
      valid(shelf);
    }
    expect(shelves.map((shelf) => shelf.hangPoints.map((p) => p.x / 16))).toEqual([
      [4, 20],
      [4, 32],
      [4, 24, 44],
    ]);
    expect(shelves.every((shelf) => shelf.hangPoints.every((p) => p.kind === 'bracket' && p.drop === 12))).toBe(true);
  });
});

/** Whether every point is inside the unit box and the outline touches all four of its sides. */
function fillsTheBox(points: readonly UnitPoint[]): boolean {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const inside = points.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1);
  return inside && Math.min(...xs) === 0 && Math.max(...xs) === 1 && Math.min(...ys) === 0 && Math.max(...ys) === 1;
}

describe('the catalogue shapes', () => {
  it('there are nine shapes, each with a name', () => {
    expect(OBJECT_SHAPES).toHaveLength(9);
    expect(OBJECT_SHAPES.slice(5)).toEqual(['arch', 'capsule', 'radial', 'freeform']);
    expect(OBJECT_SHAPES.map((shape) => OBJECT_SHAPE_NAMES[shape]).slice(5)).toEqual(['Arch', 'Capsule', 'Sunburst', 'Freeform']);
  });

  it('a sunburst has two points per ray, starts with a tip at the top, and fills its box', () => {
    const points = radialPoints(DEFAULT_CORE_RATIO);
    expect(points).toHaveLength(2 * RADIAL_RAYS);
    expect(points).toHaveLength(32);
    expect(points[0]).toEqual([0.5, 1]);
    expect(fillsTheBox(points)).toBe(true);
    // A valley sits nearer the centre than a tip.
    const dist = ([x, y]: UnitPoint): number => Math.hypot(x - 0.5, y - 0.5);
    expect(dist(points[1]!)).toBeLessThan(dist(points[0]!));
  });

  it('a freeform outline is the same for the same seed, different for another, and fills its box', () => {
    const a = freeformPoints('mirror-organic-24');
    expect(freeformPoints('mirror-organic-24')).toEqual(a);
    expect(freeformPoints('mirror-organic-36')).not.toEqual(a);
    expect(a).toHaveLength(FREEFORM_POINTS);
    expect(a).toHaveLength(48);
    expect(fillsTheBox(a)).toBe(true);
  });

  it('a freeform outline is seeded by its catalogue piece, else by its own id', () => {
    const generic = createObject(rect(0, 0, inches(10), inches(10)), { id: 'item9' as GalleryItem['id'] });
    expect(freeformSeedOf(generic)).toBe('item9');
    const catalogue = { ...generic, catalogRef: { id: 'mirror-organic-24', category: 'mirror' as const, name: 'Organic mirror', coreRatio: null } };
    expect(freeformSeedOf(catalogue)).toBe('mirror-organic-24');
  });

  it('an arch starts at the bottom left, ends at the bottom right, and reaches the top', () => {
    for (const [w, h] of [[24, 36], [36, 12], [20, 20]] as const) {
      const points = archPoints(w, h);
      expect(points[0]).toEqual([0, 0]);
      expect(points.at(-1)).toEqual([1, 0]);
      expect(Math.max(...points.map((p) => p[1]))).toBe(1);
      expect(fillsTheBox(points)).toBe(true);
    }
    // A tall arch keeps straight sides up to where the half-circle starts.
    const tall = archPoints(24, 36);
    expect(tall[1]).toEqual([0, 0.666667]);
  });

  it('the centre disc of a sunburst is the catalogue’s, else the default, held to a drawable range', () => {
    const ref = (coreRatio: number | null) => ({ catalogRef: { id: 'x', category: 'mirror' as const, name: 'x', coreRatio } });
    expect(coreRatioOf({ catalogRef: null })).toBe(DEFAULT_CORE_RATIO);
    expect(coreRatioOf(ref(null))).toBe(DEFAULT_CORE_RATIO);
    expect(coreRatioOf(ref(0.5))).toBe(0.5);
    expect(coreRatioOf(ref(0))).toBe(MIN_CORE_RATIO);
    expect(coreRatioOf(ref(1))).toBe(MAX_CORE_RATIO);
  });

  it('a generic object has no catalogue piece and no colour', () => {
    const item = createObject(rect(0, 0, inches(4), inches(4)));
    expect(item.catalogRef).toBeNull();
    expect(item.colorFamily).toBeNull();
    valid(item);
  });
});
