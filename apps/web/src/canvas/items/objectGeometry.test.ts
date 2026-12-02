import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createObject, createShelf } from '../../doc/defaults';
import { regularPolygonPoints } from '../../doc/objects';
import { shelfBrackets } from '../../doc/shelves';
import { objectGeometry, shelfGeometry } from './itemGeometry';

// A box 12" x 16" with its corner at 10", 20".
const BOX = rect(inches(10), inches(20), inches(12), inches(16));

describe('objectGeometry', () => {
  it('a rectangle is its box', () => {
    expect(objectGeometry(createObject(BOX))).toEqual({ shape: 'rect', box: BOX, labelBox: BOX });
  });

  it('a rounded rectangle carries its radius, held to half the shorter side', () => {
    expect(objectGeometry(createObject(BOX, { shape: 'roundedRect', cornerRadius: inches(1) }))).toMatchObject({ shape: 'roundedRect', box: BOX, radius: inches(1) });
    expect(objectGeometry(createObject(BOX, { shape: 'roundedRect', cornerRadius: inches(30) }))).toMatchObject({ radius: inches(6) });
  });

  it('a circle is inscribed in the box and centered; an ellipse fills it', () => {
    expect(objectGeometry(createObject(BOX, { shape: 'circle' }))).toMatchObject({ shape: 'circle', cx: inches(16), cy: inches(28), r: inches(6) });
    expect(objectGeometry(createObject(BOX, { shape: 'ellipse' }))).toMatchObject({ shape: 'ellipse', cx: inches(16), cy: inches(28), rx: inches(6), ry: inches(8) });
  });

  it('a polygon’s points are scaled to the box from its left and bottom edges', () => {
    const hexagon = objectGeometry(createObject(BOX, { shape: 'polygon', points: regularPolygonPoints(6) }));
    if (hexagon.shape !== 'polygon') throw new Error('not a polygon');
    expect(hexagon.points).toEqual([
      { x: inches(16), y: inches(36) },
      { x: inches(22), y: inches(32) },
      { x: inches(22), y: inches(24) },
      { x: inches(16), y: inches(20) },
      { x: inches(10), y: inches(24) },
      { x: inches(10), y: inches(32) },
    ]);
    // Every vertex is inside the bounding box, which is what collides (A-23).
    for (const p of hexagon.points) {
      expect(p.x).toBeGreaterThanOrEqual(BOX.x);
      expect(p.x).toBeLessThanOrEqual(BOX.x + BOX.w);
      expect(p.y).toBeGreaterThanOrEqual(BOX.y);
      expect(p.y).toBeLessThanOrEqual(BOX.y + BOX.h);
    }
  });

  it('draws custom points as given, and a polygon with none as a hexagon', () => {
    const own = objectGeometry(createObject(BOX, { shape: 'polygon', points: [[0, 0], [1, 0], [0.25, 1]] }));
    expect(own).toMatchObject({ points: [{ x: inches(10), y: inches(20) }, { x: inches(22), y: inches(20) }, { x: inches(13), y: inches(36) }] });
    const none = objectGeometry(createObject(BOX, { shape: 'polygon' }));
    expect(none.shape === 'polygon' && none.points.length).toBe(6);
  });

  it('keeps the label inside the shape, centered on the box', () => {
    for (const shape of ['circle', 'ellipse', 'polygon'] as const) {
      const { labelBox } = objectGeometry(createObject(BOX, { shape }));
      expect(labelBox.x + labelBox.w / 2).toBeCloseTo(inches(16), 6);
      expect(labelBox.y + labelBox.h / 2).toBeCloseTo(inches(28), 6);
      expect(labelBox.w).toBeLessThan(BOX.w);
    }
  });
});

describe('shelfGeometry', () => {
  // 36" long, 3/4" thick, left end at 50", underside at 39 1/4".
  const board = rect(inches(50), inches(40) - 12, inches(36), 12);

  it('draws the board as the rect and one mark under it per bracket, centered on the bracket', () => {
    const shelf = createShelf(board);
    const geometry = shelfGeometry(shelf, 10, 28);
    expect(geometry.board).toEqual(board);
    expect(geometry.brackets).toEqual([
      { x: inches(54) - 5, y: board.y - 28, w: 10, h: 28 },
      { x: inches(82) - 5, y: board.y - 28, w: 10, h: 28 },
    ]);
    expect(geometry.labelBox).toEqual({ x: board.x, y: board.y - 48, w: board.w, h: 48 });
  });

  it('keeps a mark at the very end of the shelf within its length', () => {
    const shelf = createShelf(board, { hangPoints: shelfBrackets(board.w, board.h, 3, 0) });
    expect(shelfGeometry(shelf, 10, 28).brackets.map((b) => b.x)).toEqual([board.x, inches(68) - 5, board.x + board.w - 10]);
  });

  it('has no marks for a shelf with no brackets, and ignores hardware of other kinds', () => {
    expect(shelfGeometry(createShelf(board, { hangPoints: [] }), 10, 28).brackets).toEqual([]);
    const other = createShelf(board, { hangPoints: [{ kind: 'cleat', x: inches(18), drop: inches(0), length: inches(20) }] });
    expect(shelfGeometry(other, 10, 28).brackets).toEqual([]);
  });
});
