import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createTv } from './defaults';
import { tvOuterSize } from './tv';
import { addFrames, doorWall, itemId, pile } from './layoutTesting';
import { buildLayoutRequest, movablePieces, readingOrder } from './toLayoutRequest';

const WALL = { kind: 'wall' } as const;
const grid = { mode: 'grid', seed: 0 } as const;

describe('readingOrder', () => {
  const piece = (id: string, x: number, y: number, w = 8, h = 10) => ({ id, rect: rect(inches(x), inches(y), inches(w), inches(h)) });

  it('reads the top row first and each row left to right, whatever order the pieces come in', () => {
    const pieces = [piece('e', 40, 20), piece('b', 40, 60), piece('d', 10, 22), piece('a', 10, 58), piece('c', 70, 61)];
    expect(readingOrder(pieces).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(readingOrder([...pieces].reverse()).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps a small piece beside a tall one in the tall one’s row', () => {
    // The tall piece's center is highest; the small one's center is within its height.
    const pieces = [piece('small', 10, 50, 5, 7), piece('tall', 30, 44, 16, 20), piece('below', 10, 20)];
    expect(readingOrder(pieces).map((p) => p.id)).toEqual(['small', 'tall', 'below']);
  });

  it('breaks ties by id', () => {
    expect(readingOrder([piece('b', 10, 10), piece('a', 10, 10)]).map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('buildLayoutRequest', () => {
  it('whole wall: every unlocked piece moves, in reading order, inside the layout area', () => {
    const doc = addFrames(doorWall(), [
      { id: 'low', x: 60, y: 20, w: 8, h: 10 },
      { id: 'right', x: 100, y: 60, w: 8, h: 10 },
      { id: 'left', x: 60, y: 61, w: 11, h: 14 },
    ]);
    const request = buildLayoutRequest(doc, WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['left', 'right', 'low']);
    expect(request.items).toEqual([
      { id: 'left', w: inches(11), h: inches(14) },
      { id: 'right', w: inches(8), h: inches(10) },
      { id: 'low', w: inches(8), h: inches(10) },
    ]);
    // 3" margins left, right and top; at the bottom, 3" above the 4" baseboard.
    expect(request.zone).toEqual(rect(inches(3), inches(7), inches(138), inches(86)));
    expect(request.opts).toEqual({ mode: 'grid', gap: inches(2), anchorY: inches(57), seed: 0, quantum: 2 });
    expect(request.minItemGap).toBe(inches(2));
    expect(request.lockedInScope).toBe(0);
  });

  it('does not depend on itemOrder', () => {
    const doc = addFrames(doorWall(), pile(6));
    const shuffled = { ...doc, itemOrder: [...doc.itemOrder].reverse() };
    expect(buildLayoutRequest(shuffled, WALL, grid)).toEqual(buildLayoutRequest(doc, WALL, grid));
  });

  it('a door, a switch, a vent and keep-out trim are obstacles with their own clearances', () => {
    const doc = addFrames(doorWall(), pile(2));
    const request = buildLayoutRequest(doc, WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.obstacles).toEqual([
      // The door with its 3" casing on three sides.
      { id: 'door', rect: rect(inches(5), 0, inches(38), inches(83)), clearance: inches(3) },
      { id: 'switch', rect: rect(inches(52), inches(46), 44, 72), clearance: inches(3) },
      { id: 'vent', rect: rect(inches(110), inches(84), inches(12), inches(6)), clearance: inches(3) },
      { id: 'trim:baseboard', rect: rect(0, 0, inches(144), inches(4)), clearance: inches(3) },
    ]);
  });

  it('trim that is not a keep-out is not an obstacle and does not raise the area; a chair rail band is an obstacle', () => {
    const doc = addFrames(doorWall(), pile(2));
    doc.wall = {
      ...doc.wall,
      trim: {
        baseboard: { height: inches(4), keepOut: false },
        crown: { depth: inches(5), keepOut: true },
        chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true },
      },
    };
    const request = buildLayoutRequest(doc, WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.obstacles.map((o) => o.id)).toEqual(['door', 'switch', 'vent', 'trim:chair-rail', 'trim:crown']);
    // Bottom: the plain 3" margin. Top: 3" under the 5" crown.
    expect(request.zone).toEqual(rect(inches(3), inches(3), inches(138), inches(85)));
    expect(request.obstacles.find((o) => o.id === 'trim:chair-rail')).toEqual({
      id: 'trim:chair-rail',
      rect: rect(0, inches(33), inches(144), inches(3)),
      clearance: inches(3),
    });
  });

  it('a locked piece stays put and is an obstacle at the gap in use', () => {
    const doc = addFrames(doorWall(), [...pile(3), { id: 'tv', x: 80, y: 40, w: 40, h: 24, locked: true }]);
    const request = buildLayoutRequest(doc, WALL, { ...grid, gap: inches(3) });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).not.toContain('tv');
    expect(request.lockedInScope).toBe(1);
    expect(request.obstacles.at(-1)).toEqual({ id: 'tv', rect: rect(inches(80), inches(40), inches(40), inches(24)), clearance: inches(3) });
    expect(request.opts.gap).toBe(inches(3));
  });

  it('selection scope: only the unlocked selected pieces move; every other piece is an obstacle', () => {
    const doc = addFrames(doorWall(), [...pile(5), { id: 'locked', x: 100, y: 30, w: 8, h: 10, locked: true }]);
    const ids = [itemId('f2'), itemId('f4'), itemId('locked'), itemId('ghost')];
    const request = buildLayoutRequest(doc, { kind: 'selection', ids }, grid);
    if (!request.ok) throw new Error('expected a request');
    expect([...request.movable].sort()).toEqual(['f2', 'f4']);
    expect(request.lockedInScope).toBe(1);
    const pieces = request.obstacles.filter((o) => doc.items[itemId(o.id)] !== undefined);
    expect(pieces.map((o) => o.id)).toEqual(['f1', 'f3', 'f5', 'locked']);
    expect(pieces.every((o) => o.clearance === inches(2))).toBe(true);
  });

  it('uses the wall’s minimum gap unless one is given', () => {
    const doc = addFrames(doorWall(), pile(2));
    doc.constraints = { ...doc.constraints, minGap: inches(1.5), centerlineHeight: inches(60) };
    const byDefault = buildLayoutRequest(doc, WALL, { mode: 'salon', seed: 4 });
    if (!byDefault.ok) throw new Error('expected a request');
    expect(byDefault.opts).toEqual({ mode: 'salon', gap: inches(1.5), anchorY: inches(60), seed: 4, quantum: 2 });
    const given = buildLayoutRequest(doc, WALL, { mode: 'salon', seed: 4, gap: inches(1) });
    expect(given.ok && given.opts.gap).toBe(inches(1));
  });

  it('grid takes a gap per axis; pieces staying put keep the larger one, and the check uses the smaller', () => {
    const doc = addFrames(doorWall(), [...pile(3), { id: 'tv', x: 80, y: 40, w: 40, h: 24, locked: true }]);
    const request = buildLayoutRequest(doc, WALL, { ...grid, gap: inches(2), gapX: inches(1), gapY: inches(4) });
    if (!request.ok) throw new Error('expected a request');
    expect(request.opts).toMatchObject({ gap: inches(1), gapX: inches(1), gapY: inches(4) });
    expect(request.minItemGap).toBe(inches(1));
    expect(request.obstacles.at(-1)?.clearance).toBe(inches(4));
    // Other modes have one gap.
    const row = buildLayoutRequest(doc, WALL, { mode: 'row', seed: 0, gap: inches(2), gapX: inches(1), gapY: inches(4), rowAlign: 'top' });
    if (!row.ok) throw new Error('expected a request');
    expect(row.opts).toEqual({ mode: 'row', gap: inches(2), rowAlign: 'top', anchorY: inches(57), seed: 0, quantum: 2 });
    expect(row.obstacles.at(-1)?.clearance).toBe(inches(2));
  });

  it('row alignment is passed to Row only', () => {
    const doc = addFrames(doorWall(), pile(2));
    const request = buildLayoutRequest(doc, WALL, { ...grid, rowAlign: 'bottom' });
    expect(request.ok && 'rowAlign' in request.opts).toBe(false);
  });

  it('with nothing unlocked in scope there is no request', () => {
    const doc = addFrames(doorWall(), [{ id: 'a', x: 60, y: 30, w: 8, h: 10, locked: true }]);
    expect(buildLayoutRequest(doc, WALL, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 1 });
    expect(buildLayoutRequest(doorWall(), WALL, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0 });
    expect(buildLayoutRequest(doc, { kind: 'selection', ids: [] }, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0 });
  });

  it('a wall with no layout area is an error', () => {
    const doc = addFrames(doorWall(), pile(2));
    doc.constraints = { ...doc.constraints, edgeMargin: inches(80) };
    expect(buildLayoutRequest(doc, WALL, grid)).toEqual({ ok: false, reason: 'no-layout-area' });
  });
});

describe('movablePieces', () => {
  it('counts the locked pieces in scope', () => {
    const doc = addFrames(doorWall(), [...pile(3), { id: 'x', x: 100, y: 30, w: 8, h: 10, locked: true }]);
    expect(movablePieces(doc, WALL)).toMatchObject({ lockedInScope: 1 });
    expect(movablePieces(doc, WALL).movable).toHaveLength(3);
    expect(movablePieces(doc, { kind: 'selection', ids: [itemId('f1')] })).toMatchObject({ lockedInScope: 0 });
  });
});

describe('a TV in a layout request', () => {
  const outer = tvOuterSize(65, inches(0.5));
  const at = rect(inches(60), inches(40), outer.w, outer.h);
  const withTv = (locked: boolean) => {
    const doc = addFrames(doorWall(), pile(3));
    const tv = createTv(at, { id: itemId('tv'), label: 'TV 1', locked });
    doc.items[tv.id] = tv;
    doc.itemOrder.push(tv.id);
    return doc;
  };

  it('locked, it is an obstacle with the gap as its clearance', () => {
    const request = buildLayoutRequest(withTv(true), WALL, { ...grid, gap: inches(3) });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(expect.not.arrayContaining(['tv']));
    expect(request.movable).toHaveLength(3);
    expect(request.lockedInScope).toBe(1);
    expect(request.obstacles.at(-1)).toEqual({ id: 'tv', rect: at, clearance: inches(3) });
    // With no gap given, the wall's minimum gap.
    const byDefault = buildLayoutRequest(withTv(true), WALL, grid);
    if (!byDefault.ok) throw new Error('expected a request');
    expect(byDefault.obstacles.at(-1)).toEqual({ id: 'tv', rect: at, clearance: inches(2) });
  });

  it('unlocked, it moves like any other piece, at its outer size', () => {
    const request = buildLayoutRequest(withTv(false), WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.items).toContainEqual({ id: 'tv', w: 922, h: 526 });
    expect(request.obstacles.map((o) => o.id)).not.toContain('tv');
    expect(request.lockedInScope).toBe(0);
  });
});
