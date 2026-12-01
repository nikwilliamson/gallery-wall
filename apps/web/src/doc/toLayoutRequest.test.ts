import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createTv } from './defaults';
import { groupItems } from './groups';
import { newGroupId } from './ids';
import { selectLayoutArea } from './selectors';
import { tvOuterSize } from './tv';
import { addFrames, doorWall, itemId, pile, type FrameSpec } from './layoutTesting';
import { buildLayoutRequest, memberPlacements, movablePieces, readingOrder, recenterOnBox } from './toLayoutRequest';
import type { Group, GroupId, WallDoc } from './types';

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

describe('buildLayoutRequest with groups (A-14, A-15)', () => {
  const gid = (raw: string): GroupId => newGroupId(() => raw);
  /**
   * Five 8" x 10" frames: `a` and `b` side by side with `c` above `a` (group `g`, box
   * 60..78 x 30..52), and `d`, `e` loose to the right.
   */
  function grouped(change: Partial<Group> = {}, locked: readonly string[] = []): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 60, y: 30, w: 8, h: 10, locked: locked.includes('a') },
      { id: 'b', x: 70, y: 30, w: 8, h: 10 },
      { id: 'c', x: 60, y: 42, w: 8, h: 10 },
      { id: 'd', x: 100, y: 30, w: 8, h: 10 },
      { id: 'e', x: 120, y: 30, w: 8, h: 10 },
    ]);
    const result = groupItems(doc, ['a', 'b', 'c'], () => 'g');
    if (!result.ok) throw new Error(result.message);
    const group = result.doc.groups[gid('g')];
    if (group === undefined) throw new Error('no group');
    return { ...result.doc, groups: { [group.id]: { ...group, ...change } } };
  }
  const box = rect(inches(60), inches(30), inches(18), inches(22));

  it('whole wall: an unlocked group is one block the size of its bounding box', () => {
    const request = buildLayoutRequest(grouped(), WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['g', 'd', 'e']);
    expect(request.items).toEqual([
      { id: 'g', w: inches(18), h: inches(22) },
      { id: 'd', w: inches(8), h: inches(10) },
      { id: 'e', w: inches(8), h: inches(10) },
    ]);
    expect(request.blocks[0]).toEqual({ id: 'g', rect: box, members: ['a', 'b', 'c'] });
    expect(request.blocks[1]).toMatchObject({ id: 'd', members: ['d'] });
    // None of the group's pieces is an obstacle to its own block.
    expect(request.obstacles.map((o) => o.id).filter((id) => ['a', 'b', 'c', 'd', 'e'].includes(id))).toEqual([]);
    expect(request.groupBox).toBeNull();
    expect(request.lockedInScope).toBe(0);
  });

  it('a locked group stays: each of its pieces is an obstacle, and they are counted as locked', () => {
    for (const doc of [grouped({ locked: true }), grouped({}, ['a'])]) {
      const request = buildLayoutRequest(doc, WALL, grid);
      if (!request.ok) throw new Error('expected a request');
      expect(request.movable).toEqual(['d', 'e']);
      expect(request.obstacles.filter((o) => ['a', 'b', 'c'].includes(o.id)).map((o) => [o.id, o.clearance])).toEqual([
        ['a', inches(2)],
        ['b', inches(2)],
        ['c', inches(2)],
      ]);
      expect(request.lockedInScope).toBe(3);
    }
  });

  it('selected pieces: a selected group is a block, and what is not selected is an obstacle', () => {
    const request = buildLayoutRequest(grouped(), { kind: 'selection', ids: ['g', 'd'] }, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['g', 'd']);
    expect(request.obstacles.some((o) => o.id === 'e')).toBe(true);
    expect(movablePieces(grouped(), { kind: 'selection', ids: ['g', 'a', 'gone'] }).movable.map((unit) => unit.id)).toEqual(['g']);
  });

  it('group run: the members are the blocks, the zone is the group’s box, and the rest of the wall is in the way', () => {
    const request = buildLayoutRequest(grouped(), { kind: 'group', id: gid('g') }, { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['c', 'a', 'b']);
    expect(request.zone).toEqual(box);
    expect(request.groupBox).toEqual(box);
    expect(request.obstacles.filter((o) => ['d', 'e'].includes(o.id))).toHaveLength(2);
    expect(request.obstacles.some((o) => ['a', 'b', 'c'].includes(o.id))).toBe(false);
    // Given the whole wall, the zone is the layout area; the box is still what the result goes back over.
    const wide = buildLayoutRequest(grouped(), { kind: 'group', id: gid('g'), within: 'wall' }, { mode: 'row', seed: 0 });
    if (!wide.ok) throw new Error('expected a request');
    expect(wide.zone).toEqual(selectLayoutArea(grouped()));
    expect(wide.groupBox).toEqual(box);
  });

  it('group run: a nested group is one block, and a locked member stays as an obstacle inside the box', () => {
    const nested = groupItems(grouped(), ['a', 'c'], () => 'n');
    if (!nested.ok) throw new Error(nested.message);
    const request = buildLayoutRequest(nested.doc, { kind: 'group', id: gid('g') }, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.blocks).toEqual([
      { id: 'n', rect: rect(inches(60), inches(30), inches(8), inches(22)), members: ['a', 'c'] },
      { id: 'b', rect: rect(inches(70), inches(30), inches(8), inches(10)), members: ['b'] },
    ]);
    const held = buildLayoutRequest(grouped({}, ['a']), { kind: 'group', id: gid('g') }, grid);
    if (!held.ok) throw new Error('expected a request');
    expect(held.movable).toEqual(['c', 'b']);
    expect(held.obstacles.some((o) => o.id === 'a')).toBe(true);
    expect(held.zone).toEqual(box);
    expect(held.lockedInScope).toBe(1);
  });

  it('group run: a locked group, a group in a locked group, and a group that is gone are refused', () => {
    expect(buildLayoutRequest(grouped({ locked: true }), { kind: 'group', id: gid('g') }, grid)).toEqual({ ok: false, reason: 'group-locked' });
    expect(buildLayoutRequest(grouped(), { kind: 'group', id: gid('gone') }, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0 });
    const nested = groupItems(grouped({ locked: true }), ['a', 'c'], () => 'n');
    if (!nested.ok) throw new Error(nested.message);
    expect(buildLayoutRequest(nested.doc, { kind: 'group', id: gid('n') }, grid)).toEqual({ ok: false, reason: 'group-locked' });
  });

  it('memberPlacements gives every member of a block the block’s move', () => {
    const request = buildLayoutRequest(grouped(), WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    const moves = memberPlacements(request, [
      { id: 'g', x: inches(70), y: inches(40) },
      { id: 'd', x: inches(100), y: inches(30) },
    ]);
    expect(moves).toEqual([
      { id: 'a', dx: inches(10), dy: inches(10) },
      { id: 'b', dx: inches(10), dy: inches(10) },
      { id: 'c', dx: inches(10), dy: inches(10) },
      { id: 'd', dx: 0, dy: 0 },
    ]);
  });
});

describe('recenterOnBox (A-15)', () => {
  const gid = (raw: string): GroupId => newGroupId(() => raw);
  /** Three 8" x 10" frames stacked in a column (box 60..68 x 20..56), with room either side. */
  function column(extra: FrameSpec[] = []): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 60, y: 20, w: 8, h: 10 },
      { id: 'b', x: 60, y: 33, w: 8, h: 10 },
      { id: 'c', x: 60, y: 46, w: 8, h: 10 },
      ...extra,
    ]);
    const result = groupItems(doc, ['a', 'b', 'c'], () => 'g');
    if (!result.ok) throw new Error(result.message);
    return result.doc;
  }
  const request = (doc: WallDoc, within?: 'wall') => {
    const built = buildLayoutRequest(doc, { kind: 'group', id: gid('g'), ...(within === undefined ? {} : { within }) }, { mode: 'row', seed: 0 });
    if (!built.ok) throw new Error('expected a request');
    return built;
  };
  /** A row of the three along y, starting at x, 10" apart: 28" wide, 10" high. */
  const row = (x: number, y: number) => ['a', 'b', 'c'].map((id, i) => ({ id, x: inches(x + i * 10), y: inches(y) }));
  const center = (placements: ReadonlyArray<{ x: number; y: number }>) => {
    const xs = placements.map((p) => p.x);
    const ys = placements.map((p) => p.y);
    return [(Math.min(...xs) + Math.max(...xs) + inches(8)) / 2, (Math.min(...ys) + Math.max(...ys) + inches(10)) / 2];
  };

  it('slides the result so its box is centered on the old box’s center', () => {
    const doc = column();
    // The old box's center is (64", 38"). A row at (90", 60") has its center at (104", 65").
    const slid = recenterOnBox(request(doc, 'wall'), row(90, 60), selectLayoutArea(doc));
    expect(center(slid)).toEqual([inches(64), inches(38)]);
    expect(slid).toEqual(row(50, 33));
    // Relative places are kept: it is one slide.
    expect(slid.map((p) => p.x - (slid[0]?.x ?? 0))).toEqual([0, inches(10), inches(20)]);
  });

  it('lands on the 1/8" grid, to the left and below when the center cannot be matched', () => {
    const doc = column();
    // A result 1/8" wider than the row: its center is half a grid step off the old one.
    const odd = [
      { id: 'a', x: inches(90), y: inches(60) },
      { id: 'b', x: inches(100), y: inches(60) },
      { id: 'c', x: sx(inches(110) + 2), y: inches(60) },
    ];
    const slid = recenterOnBox(request(doc, 'wall'), odd, selectLayoutArea(doc));
    for (const p of slid) {
      expect(p.x % 2).toBe(0);
      expect(p.y % 2).toBe(0);
    }
    const [cx] = center(slid);
    expect(inches(64) - (cx ?? 0)).toBeGreaterThanOrEqual(0);
    expect(inches(64) - (cx ?? 0)).toBeLessThanOrEqual(2);
  });

  it('keeps the engine’s own result when the slide would come too close to a piece that is staying', () => {
    // A frame 2 1/2" left of where the centered row would start: under the 2" gap once the row is there.
    const doc = column([{ id: 'x', x: 40, y: 33, w: 9, h: 10 }]);
    const engine = row(90, 60);
    expect(recenterOnBox(request(doc, 'wall'), engine, selectLayoutArea(doc))).toEqual(engine);
  });

  it('keeps the engine’s own result when the slide would leave the layout area', () => {
    // A column hard against the left margin: a row centered on it would hang past the margin.
    const doc = addFrames(doorWall(), []);
    const frames = addFrames(doc, [
      { id: 'a', x: 44, y: 8, w: 8, h: 10 },
      { id: 'b', x: 44, y: 21, w: 8, h: 10 },
      { id: 'c', x: 44, y: 34, w: 8, h: 10 },
    ]);
    const made = groupItems(frames, ['a', 'b', 'c'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    // Centered on (48", 26") a 10"-high row would sit at y 21..31, clear of the floor, but a row 60" wide would start at 18": on the door.
    const wideRow = ['a', 'b', 'c'].map((id, i) => ({ id, x: inches(60 + i * 26), y: inches(60) }));
    expect(recenterOnBox(request(made.doc, 'wall'), wideRow, selectLayoutArea(made.doc))).toEqual(wideRow);
    // With no layout area to check against, the request's own zone stands in.
    expect(recenterOnBox(request(made.doc, 'wall'), wideRow, null)).toEqual(wideRow);
  });

  it('leaves a result that is already centered, and anything that is not a group run, as it is', () => {
    const doc = column();
    const centered = row(50, 33);
    expect(recenterOnBox(request(doc), centered, selectLayoutArea(doc))).toEqual(centered);
    const wall = buildLayoutRequest(doc, WALL, grid);
    if (!wall.ok) throw new Error('expected a request');
    const anywhere = [{ id: 'g', x: inches(90), y: inches(40) }];
    expect(recenterOnBox(wall, anywhere, selectLayoutArea(doc))).toEqual(anywhere);
    // Placements for ids the request does not have change nothing.
    expect(recenterOnBox(request(doc), [], selectLayoutArea(doc))).toEqual([]);
  });
});
