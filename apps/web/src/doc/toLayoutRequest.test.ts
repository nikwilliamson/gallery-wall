import { inches, overlaps, rect, sx } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { areaOf, createArea, withArea } from './areas';
import { createTv } from './defaults';
import { groupItems } from './groups';
import { newGroupId } from './ids';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import { TV_CLEARANCE, tvOuterSize } from './tv';
import { addFrames, doorWall, itemId, pile, type FrameSpec } from './layoutTesting';
import { shelfWall } from './shelfTesting';
import { buildLayoutRequest, memberPlacements, movablePieces, readingOrder, recenterOnBox } from './toLayoutRequest';
import type { AreaId, GalleryItem, Group, GroupId, WallDoc } from './types';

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
    // Row: one group, in the arrange area (a Grid, Mixed or Organic run spreads, in the layout area: below).
    const request = buildLayoutRequest(doc, WALL, { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['left', 'right', 'low']);
    expect(request.items).toEqual([
      { id: 'left', w: inches(11), h: inches(14) },
      { id: 'right', w: inches(8), h: inches(10) },
      { id: 'low', w: inches(8), h: inches(10) },
    ]);
    // 3" margins left and right, 12" below the ceiling; at the bottom, 3" above the 4" baseboard.
    expect(request.zone).toEqual(rect(inches(3), inches(7), inches(138), inches(77)));
    expect(request.opts).toEqual({ mode: 'row', gap: inches(2), anchorY: inches(58), seed: 0, quantum: 2 });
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
    // The ceiling margin is set to the edge margin so the crown, not the ceiling margin, sets the top.
    doc.constraints = { ...doc.constraints, ceilingMargin: doc.constraints.edgeMargin };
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
    // A staying piece carries the role 'piece', so Salon composes the arrangement with it.
    expect(request.obstacles.at(-1)).toEqual({ id: 'tv', rect: rect(inches(80), inches(40), inches(40), inches(24)), clearance: inches(3), role: 'piece' });
    expect(request.opts.gap).toBe(inches(3));
  });

  it('every piece that stays is a staying piece to the engine, locked or just left out; the wall’s own features are not', () => {
    const doc = addFrames(doorWall(), [...pile(4), { id: 'locked', x: 100, y: 30, w: 24, h: 36, locked: true }]);
    // The whole wall: the locked piece stays.
    const whole = buildLayoutRequest(doc, WALL, { mode: 'salon', seed: 0 });
    if (!whole.ok) throw new Error('expected a request');
    expect(whole.obstacles.filter((o) => o.role === 'piece').map((o) => o.id)).toEqual(['locked']);
    // A selection: the unselected, unlocked pieces stay too, and the cluster is composed with them all the same.
    const some = buildLayoutRequest(doc, { kind: 'selection', ids: [itemId('f1'), itemId('f2')] }, { mode: 'salon', seed: 0 });
    if (!some.ok) throw new Error('expected a request');
    expect(some.obstacles.filter((o) => o.role === 'piece').map((o) => o.id)).toEqual(['f3', 'f4', 'locked']);
    // Doors, fixtures and trim have no role: avoided, never composed with.
    expect(some.obstacles.filter((o) => o.role === undefined).map((o) => o.id)).toEqual(['door', 'switch', 'vent', 'trim:baseboard']);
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
    // A stored Salon runs as Organic, which spreads on a whole-wall run.
    expect(byDefault.opts).toEqual({ mode: 'organic', gap: inches(1.5), anchorY: inches(60), seed: 4, quantum: 2, spread: true });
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
    expect(row.opts).toEqual({ mode: 'row', gap: inches(2), rowAlign: 'top', anchorY: inches(58), seed: 0, quantum: 2 });
    expect(row.obstacles.at(-1)?.clearance).toBe(inches(2));
  });

  it('row alignment is passed to Row only', () => {
    const doc = addFrames(doorWall(), pile(2));
    const request = buildLayoutRequest(doc, WALL, { ...grid, rowAlign: 'bottom' });
    expect(request.ok && 'rowAlign' in request.opts).toBe(false);
  });

  it('with nothing unlocked in scope there is no request', () => {
    const doc = addFrames(doorWall(), [{ id: 'a', x: 60, y: 30, w: 8, h: 10, locked: true }]);
    expect(buildLayoutRequest(doc, WALL, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 1, tvsInScope: 0 });
    expect(buildLayoutRequest(doorWall(), WALL, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
    expect(buildLayoutRequest(doc, { kind: 'selection', ids: [] }, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
  });

  it('a wall with no layout area is an error', () => {
    const doc = addFrames(doorWall(), pile(2));
    doc.constraints = { ...doc.constraints, edgeMargin: inches(80) };
    expect(buildLayoutRequest(doc, WALL, grid)).toEqual({ ok: false, reason: 'no-layout-area' });
  });

  it('a whole-wall Mixed run spreads, in the layout area, and a selection run does not', () => {
    const doc = addFrames(doorWall(), pile(4));
    const wall = buildLayoutRequest(doc, WALL, { mode: 'mixed', seed: 0 });
    if (!wall.ok) throw new Error('expected a request');
    expect(wall.opts.spread).toBe(true);
    expect(wall.zone).toEqual(selectLayoutArea(doc));
    // Every movable piece says where it hangs now, so a full wall can be rearranged within its slots.
    for (const item of wall.items) expect(item.at).toEqual(doc.items[itemId(item.id)]?.rect);

    const ids = [itemId('f1'), itemId('f2'), itemId('f3')];
    const selection = buildLayoutRequest(doc, { kind: 'selection', ids }, { mode: 'mixed', seed: 0 });
    if (!selection.ok) throw new Error('expected a request');
    expect(selection.opts.spread).toBeUndefined();
    expect(selection.zone).toEqual(selectArrangeArea(doc));
    for (const item of selection.items) expect(item.at).toEqual(doc.items[itemId(item.id)]?.rect);

    // Grid spreads too, and Row and Symmetric stay one group with no `at`.
    const gridRun = buildLayoutRequest(doc, WALL, grid);
    expect(gridRun.ok && gridRun.opts.spread).toBe(true);
    expect(gridRun.ok && gridRun.items.every((item) => item.at !== undefined)).toBe(true);
    for (const mode of ['row', 'symmetric'] as const) {
      const run = buildLayoutRequest(doc, WALL, { mode, seed: 0 });
      if (!run.ok) throw new Error('expected a request');
      expect(run.opts.spread).toBeUndefined();
      expect(run.zone).toEqual(selectArrangeArea(doc));
      expect(run.items.some((item) => item.at !== undefined)).toBe(false);
    }
    // A stored Salon runs as Organic.
    const salon = buildLayoutRequest(doc, WALL, { mode: 'salon', seed: 0 });
    expect(salon.ok && salon.opts).toMatchObject({ mode: 'organic', spread: true });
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

  it('locked, it is an obstacle with the gap as its clearance, but never less than the TV clearance', () => {
    const wide = buildLayoutRequest(withTv(true), WALL, { ...grid, gap: inches(8) });
    if (!wide.ok) throw new Error('expected a request');
    expect(wide.obstacles.at(-1)).toEqual({ id: 'tv', rect: at, clearance: inches(8), role: 'piece' });
    const request = buildLayoutRequest(withTv(true), WALL, { ...grid, gap: inches(3) });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(expect.not.arrayContaining(['tv']));
    expect(request.movable).toHaveLength(3);
    expect(request.lockedInScope).toBe(1);
    expect(request.obstacles.at(-1)).toEqual({ id: 'tv', rect: at, clearance: TV_CLEARANCE, role: 'piece' });
    // With no gap given, the wall's minimum gap (2") is below it, so it is the TV clearance too.
    const byDefault = buildLayoutRequest(withTv(true), WALL, grid);
    if (!byDefault.ok) throw new Error('expected a request');
    expect(byDefault.obstacles.at(-1)).toEqual({ id: 'tv', rect: at, clearance: TV_CLEARANCE, role: 'piece' });
    // A locked frame keeps the plain gap.
    const locked = withTv(true);
    const frameId = locked.itemOrder[0]!;
    locked.items[frameId] = { ...locked.items[frameId]!, locked: true };
    const both = buildLayoutRequest(locked, WALL, grid);
    if (!both.ok) throw new Error('expected a request');
    expect(both.obstacles.find((o) => o.id === frameId)?.clearance).toBe(inches(2));
  });

  it('unlocked, it stays put all the same: an obstacle at the TV clearance, counted apart from the locked pieces', () => {
    const request = buildLayoutRequest(withTv(false), WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).not.toContain('tv');
    expect(request.items.map((item) => item.id)).not.toContain('tv');
    expect(request.obstacles.find((o) => o.id === 'tv')).toEqual({ id: 'tv', rect: at, clearance: TV_CLEARANCE, role: 'piece' });
    expect(request.lockedInScope).toBe(0);
    expect(request.tvsInScope).toBe(1);
    // A locked TV is counted as a locked piece, not as a TV that stays.
    const locked = buildLayoutRequest(withTv(true), WALL, grid);
    if (!locked.ok) throw new Error('expected a request');
    expect(locked).toMatchObject({ lockedInScope: 1, tvsInScope: 0 });
  });

  it('holds in a selection run and an area run too, and a TV alone leaves nothing to arrange', () => {
    const doc = withTv(false);
    const picked = buildLayoutRequest(doc, { kind: 'selection', ids: ['f1', 'f2', 'tv'].map(itemId) }, grid);
    if (!picked.ok) throw new Error('expected a request');
    expect([...picked.movable].sort()).toEqual(['f1', 'f2']);
    expect(picked.tvsInScope).toBe(1);
    expect(picked.obstacles.find((o) => o.id === 'tv')?.clearance).toBe(TV_CLEARANCE);
    expect(buildLayoutRequest(doc, { kind: 'selection', ids: [itemId('tv')] }, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 1 });
    const alone = doorWall();
    const tv = createTv(at, { id: itemId('tv'), label: 'TV 1' });
    alone.items[tv.id] = tv;
    alone.itemOrder.push(tv.id);
    expect(buildLayoutRequest(alone, WALL, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 1 });
    const inArea = withArea(doc, createArea(doc, 'layout', rect(inches(20), inches(20), inches(100), inches(60)), 'Mid', () => 'mid'));
    const run = buildLayoutRequest(inArea, { kind: 'area', id: 'mid' as AreaId }, grid);
    if (!run.ok) throw new Error('expected a request');
    expect(run.movable).not.toContain('tv');
    expect(run.obstacles.map((o) => o.id)).toContain('tv');
    expect(run.tvsInScope).toBe(1);
  });

  it('a TV in a group or on a shelf is the exception: it moves with its block', () => {
    const doc = withTv(false);
    const made = groupItems(doc, ['tv', 'f1'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    const run = buildLayoutRequest(made.doc, WALL, grid);
    if (!run.ok) throw new Error('expected a request');
    expect(run.movable).toContain('g');
    expect(run.tvsInScope).toBe(0);
    expect(run.blocks.find((block) => block.id === 'g')?.members.slice().sort()).toEqual(['f1', 'tv']);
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
    const doc = grouped();
    const request = buildLayoutRequest(doc, WALL, grid);
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['g', 'd', 'e']);
    // A spread Grid says where each block hangs now: a group, by its bounding box.
    expect(request.items).toEqual([
      { id: 'g', w: inches(18), h: inches(22), at: box },
      { id: 'd', w: inches(8), h: inches(10), at: doc.items[itemId('d')]?.rect },
      { id: 'e', w: inches(8), h: inches(10), at: doc.items[itemId('e')]?.rect },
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
    // Given the whole wall, the zone is the arrange area; the box is still what the result goes back over.
    const wide = buildLayoutRequest(grouped(), { kind: 'group', id: gid('g'), within: 'wall' }, { mode: 'row', seed: 0 });
    if (!wide.ok) throw new Error('expected a request');
    expect(wide.zone).toEqual(selectArrangeArea(grouped()));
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
    expect(buildLayoutRequest(grouped(), { kind: 'group', id: gid('gone') }, grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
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

/** The frame `id`'s rectangle in inches, as a frame spec. */
function rectOf(doc: WallDoc, id: string): Pick<FrameSpec, 'x' | 'y' | 'w' | 'h'> {
  const { rect: at } = doc.items[itemId(id)] as GalleryItem;
  return { x: at.x / 16, y: at.y / 16, w: at.w / 16, h: at.h / 16 };
}

describe('buildLayoutRequest with areas', () => {
  const aid = (raw: string): AreaId => raw as AreaId;
  const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
  /** `doc` with a layout area (or, `kind` 'clear', a keep-clear area) called `id` at `at`, in inches. */
  function withAreaAt(doc: WallDoc, id: string, at: ReturnType<typeof r>, kind: 'layout' | 'clear' = 'layout', change: Partial<WallDoc['areas'][AreaId]> = {}): WallDoc {
    const made = createArea(doc, kind, at, id, () => id);
    return withArea(doc, { ...made, ...change });
  }
  const area = (id: string) => ({ kind: 'area', id: aid(id) }) as const;
  const lock = (doc: WallDoc, name: string): WallDoc => ({ ...doc, items: { ...doc.items, [itemId(name)]: { ...(doc.items[itemId(name)] as GalleryItem), locked: true } } });
  const request = (doc: WallDoc, scope: Parameters<typeof buildLayoutRequest>[1] = area('left'), options: Partial<Parameters<typeof buildLayoutRequest>[2]> = {}) => {
    const built = buildLayoutRequest(doc, scope, { ...grid, ...options });
    if (!built.ok) throw new Error(`expected a request, got ${built.reason}`);
    return built;
  };

  /** Layout areas `left` (50..90 x 10..70) and `right` (100..140 x 10..70); `a`, `b` in the first, `c` in the second, `out` in neither. */
  function twoAreas(): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 55, y: 30, w: 8, h: 10 },
      { id: 'b', x: 70, y: 45, w: 11, h: 14 },
      { id: 'c', x: 110, y: 30, w: 8, h: 10 },
      { id: 'out', x: 12, y: 60, w: 8, h: 10 },
    ]);
    return withAreaAt(withAreaAt(doc, 'left', r(50, 10, 40, 60)), 'right', r(100, 10, 40, 60));
  }

  it('moves only the pieces whose center is in the area, in reading order, and everything else is an obstacle', () => {
    const doc = twoAreas();
    const built = request(doc);
    expect(built.scope).toEqual(area('left'));
    expect(built.movable).toEqual(['b', 'a']);
    expect(built.items).toEqual([
      { id: 'b', w: inches(11), h: inches(14), at: doc.items[itemId('b')]?.rect },
      { id: 'a', w: inches(8), h: inches(10), at: doc.items[itemId('a')]?.rect },
    ]);
    expect(built.blocks.map((block) => block.members)).toEqual([['b'], ['a']]);
    const staying = built.obstacles.filter((o) => ['a', 'b', 'c', 'out'].includes(o.id));
    // Pieces outside the area are staying pieces too.
    expect(staying).toEqual([
      { id: 'c', rect: doc.items[itemId('c')]?.rect, clearance: inches(2), role: 'piece' },
      { id: 'out', rect: doc.items[itemId('out')]?.rect, clearance: inches(2), role: 'piece' },
    ]);
    expect(built.groupBox).toBeNull();
    expect(built.lockedInScope).toBe(0);
    // An area run in Grid spreads over the area's clear panels.
    expect(built.opts).toEqual({ mode: 'grid', gap: inches(2), anchorY: inches(58), seed: 0, quantum: 2, spread: true });
    expect(built.minItemGap).toBe(inches(2));
  });

  it('the zone is the area’s rectangle, cut down to the layout area', () => {
    const doc = twoAreas();
    expect(request(doc).zone).toEqual(r(50, 10, 40, 60));
    // An area reaching into the margins and the baseboard strip: only what is inside the arrange area (3".."141" across, 7".."84" up) is the zone.
    const edge = withAreaAt(addFrames(doorWall(), [{ id: 'e', x: 5, y: 20, w: 8, h: 10 }]), 'edge', r(0, 0, 40, 50));
    expect(request(edge, area('edge')).zone).toEqual(r(3, 7, 37, 43));
    expect(selectArrangeArea(edge)).toEqual(r(3, 7, 138, 77));
  });

  it('an area wholly in the margins leaves no layout area to arrange in', () => {
    // With a 20" edge margin the layout area stops at 76": the strip 84" to 96" is wholly in the margin, not in the ceiling band.
    const wide = (doc: WallDoc): WallDoc => ({ ...doc, constraints: { ...doc.constraints, edgeMargin: inches(20) } });
    const doc = wide(withAreaAt(addFrames(doorWall(), [{ id: 'hi', x: 52, y: 85, w: 8, h: 10 }]), 'top', r(50, 84, 40, 12)));
    expect(movablePieces(doc, area('top')).movable.map((unit) => unit.id)).toEqual(['hi']);
    expect(buildLayoutRequest(doc, area('top'), grid)).toEqual({ ok: false, reason: 'no-layout-area' });
    // With margins that leave no layout area at all, the same.
    const none = { ...twoAreas(), constraints: { ...twoAreas().constraints, edgeMargin: inches(60) } };
    expect(buildLayoutRequest(none, area('left'), grid)).toEqual({ ok: false, reason: 'no-layout-area' });
  });

  it('an area wholly in the band under the ceiling margin is refused for that, with or without pieces in it', () => {
    // The ceiling margin is 12" of the 96" wall: arranging stops at 84". This strip is 84" to 96".
    const doc = withAreaAt(addFrames(doorWall(), [{ id: 'hi', x: 52, y: 85, w: 8, h: 10 }]), 'top', r(50, 84, 40, 12));
    expect(movablePieces(doc, area('top')).movable.map((unit) => unit.id)).toEqual(['hi']);
    expect(buildLayoutRequest(doc, area('top'), grid)).toEqual({ ok: false, reason: 'area-above-ceiling' });
    expect(buildLayoutRequest(withAreaAt(doorWall(), 'top', r(50, 84, 40, 12)), area('top'), grid)).toEqual({ ok: false, reason: 'area-above-ceiling' });
    // One the arrange area reaches into is arranged, within the part of it that is.
    const reaching = withAreaAt(addFrames(doorWall(), [{ id: 'm', x: 55, y: 76, w: 8, h: 10 }]), 'mid', r(50, 70, 40, 20));
    expect(buildLayoutRequest(reaching, area('mid'), grid)).toMatchObject({ ok: true });
  });

  it('a whole-wall run names the areas above the ceiling margin that it leaves out, and counts overlapping ones apart', () => {
    const base = addFrames(doorWall(), [{ id: 'a', x: 55, y: 30, w: 8, h: 10 }]);
    const doc = withAreaAt(withAreaAt(base, 'left', r(50, 10, 40, 60)), 'top', r(100, 84, 30, 12), 'layout', { name: 'Ceiling strip' });
    const built = request(doc, WALL);
    expect(built.areasAboveCeiling).toEqual(['Ceiling strip']);
    expect(built.areas?.map((run) => run.id)).toEqual(['left']);
    // Overlapping the area beside it, it is the overlap that is counted, not the ceiling.
    const both = withAreaAt(withAreaAt(withAreaAt(base, 'left', r(50, 10, 40, 60)), 'top', r(100, 84, 30, 12)), 'top2', r(110, 86, 30, 10));
    expect(request(both, WALL)).toMatchObject({ skippedAreas: 2 });
    expect(request(both, WALL).areasAboveCeiling).toBeUndefined();
    // Nothing above the ceiling margin: nothing to say.
    expect(request(twoAreas(), WALL).areasAboveCeiling).toBeUndefined();
  });

  it('the anchor is the centerline, held inside the zone', () => {
    expect(request(twoAreas()).opts.anchorY).toBe(inches(58));
    // An area 10".."30" high: the 58" centerline is above it, so the anchor is its top.
    const low = withAreaAt(addFrames(doorWall(), [{ id: 'l', x: 55, y: 12, w: 8, h: 10 }]), 'low', r(50, 10, 40, 20));
    expect(request(low, area('low')).opts.anchorY).toBe(inches(30));
    // An area above it: the anchor is its bottom.
    const high = withAreaAt(addFrames(doorWall(), [{ id: 'h', x: 55, y: 70, w: 8, h: 10 }]), 'high', r(50, 62, 40, 20));
    expect(request(high, area('high')).opts.anchorY).toBe(inches(62));
  });

  it('the gap is the area’s own, else the run’s, else the wall’s minimum', () => {
    const doc = twoAreas();
    expect(request(doc).opts.gap).toBe(inches(2));
    expect(request(doc, area('left'), { gap: inches(3) }).opts.gap).toBe(inches(3));
    const own = withAreaAt(addFrames(doorWall(), [{ id: 'a', x: 55, y: 30, w: 8, h: 10 }]), 'left', r(50, 10, 40, 60), 'layout', { gap: inches(4) });
    expect(request(own, area('left'), { gap: inches(3) }).opts.gap).toBe(inches(4));
    expect(request(own).minItemGap).toBe(inches(4));
    // A Grid's separate gaps still apply on top, as for any run.
    const perAxis = request(own, area('left'), { gapX: inches(6), gapY: inches(1) });
    expect(perAxis.opts).toMatchObject({ gapX: inches(6), gapY: inches(1) });
  });

  it('the area’s own gap is also what pieces that stay put are kept at', () => {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 55, y: 30, w: 8, h: 10 },
      { id: 'c', x: 110, y: 30, w: 8, h: 10 },
    ]);
    const built = request(withAreaAt(doc, 'left', r(50, 10, 40, 60), 'layout', { gap: inches(5) }));
    expect(built.obstacles.find((o) => o.id === 'c')?.clearance).toBe(inches(5));
  });

  it('a locked piece in the area stays: it is an obstacle, and it is counted', () => {
    const doc = twoAreas();
    const locked = lock(doc, 'a');
    const built = request(locked);
    expect(built.movable).toEqual(['b']);
    expect(built.lockedInScope).toBe(1);
    expect(built.obstacles.map((o) => o.id)).toContain('a');
    expect(movablePieces(locked, area('left'))).toMatchObject({ lockedInScope: 1 });
    // Every piece locked: nothing to arrange, and the lock is counted.
    const all = lock(locked, 'b');
    expect(buildLayoutRequest(all, area('left'), grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 2, tvsInScope: 0 });
  });

  it('an empty area, an unknown id and a keep-clear area have nothing to arrange', () => {
    const doc = withAreaAt(twoAreas(), 'empty', r(10, 10, 20, 20));
    expect(buildLayoutRequest(doc, area('empty'), grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
    expect(buildLayoutRequest(doc, area('nope'), grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
    const clear = withAreaAt(doc, 'hole', r(50, 10, 40, 60), 'clear');
    expect(areaOf(clear, 'hole')?.kind).toBe('clear');
    expect(buildLayoutRequest(clear, area('hole'), grid)).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
  });

  it('a group and a shelf go as blocks, by their own center', () => {
    const grouped = groupItems(twoAreas(), ['a', 'b'], () => 'g');
    if (!grouped.ok) throw new Error(grouped.message);
    const built = request(grouped.doc);
    expect(built.movable).toEqual(['g']);
    expect(built.blocks[0]?.members).toEqual(['a', 'b']);
    // A shelf and its children: one block, in the area its shelf is in; the children are not blocks of their own.
    const shelves = withAreaAt(shelfWall(), 'mid', r(45, 20, 50, 40));
    const onShelf = request(shelves, area('mid'));
    expect(onShelf.movable).toEqual(['s']);
    expect(onShelf.blocks[0]?.members).toEqual(['s', 'a', 'b', 'c']);
    expect(onShelf.obstacles.map((o) => o.id)).toEqual(['loose']);
  });

  describe('a whole-wall run over layout areas', () => {
    const specs = (built: { areas?: readonly { spec: unknown }[] }) => built.areas?.map((run) => run.spec);

    it('without layout areas is the single-zone request, with no trace of areas', () => {
      const built = request(addFrames(doorWall(), pile(4)), WALL);
      expect(built.areas).toBeUndefined();
      expect(Object.keys(built)).not.toContain('areas');
      expect(Object.keys(built)).not.toContain('skippedAreas');
      // A keep-clear area is not a layout area: still one zone.
      expect(request(withAreaAt(addFrames(doorWall(), pile(4)), 'hole', r(100, 20, 20, 30), 'clear'), WALL).areas).toBeUndefined();
    });

    /** `left` and `right` each nearly filled by one 38x58 frame; with `out`, three small frames outside both. */
    function fullAreas(out: boolean): WallDoc {
      const frames = [
        { id: 'l', x: 51, y: 11, w: 38, h: 58 },
        { id: 'r', x: 101, y: 11, w: 38, h: 58 },
        ...(out
          ? [
              { id: 'out', x: 12, y: 60, w: 8, h: 10 },
              { id: 'out2', x: 24, y: 60, w: 8, h: 10 },
              { id: 'out3', x: 92, y: 30, w: 6, h: 8 },
            ]
          : []),
      ];
      return withAreaAt(withAreaAt(addFrames(doorWall(), frames), 'left', r(50, 10, 40, 60)), 'right', r(100, 10, 40, 60));
    }

    it('a full wall with a piece outside every area is one whole-wall spread run in Grid, Mixed or Organic, as a fill fills it', () => {
      const doc = fullAreas(true);
      for (const mode of ['grid', 'mixed', 'organic'] as const) {
        const built = request(doc, WALL, { mode });
        expect(built.areas, mode).toBeUndefined();
        expect(built.opts.spread, mode).toBe(true);
        expect(built.zone, mode).toEqual(selectLayoutArea(doc));
        expect(built.movable, mode).toEqual(expect.arrayContaining(['l', 'r', 'out', 'out2', 'out3']));
      }
      // Row and Symmetric keep to the areas.
      for (const mode of ['row', 'symmetric'] as const) expect(request(doc, WALL, { mode }).areas?.map((run) => run.id), mode).toEqual(['left', 'right']);
    });

    it('a full wall with many pieces outside the areas is one whole-wall run even when one of them is too big for every area', () => {
      const wide = addFrames(fullAreas(true), [{ id: 'wide', x: 2, y: 75, w: 45, h: 6 }]);
      expect(request(wide, WALL, { mode: 'organic' }).areas).toBeUndefined();
    });

    it('a full wall with fewer than three pieces outside the areas runs per area', () => {
      const two = fullAreas(true);
      delete two.items[itemId('out3')];
      two.itemOrder = two.itemOrder.filter((id) => id !== itemId('out3'));
      expect(request(two, WALL, { mode: 'mixed' }).areas?.map((run) => run.id)).toEqual(['left', 'right']);
    });

    it('a full wall with every piece inside an area runs per area, as ever', () => {
      for (const mode of ['grid', 'mixed', 'organic'] as const) expect(request(fullAreas(false), WALL, { mode }).areas?.map((run) => run.id), mode).toEqual(['left', 'right']);
    });

    it('moves the same pieces as a run with no areas, wherever they sit, and keeps the arrange area as its zone', () => {
      const plain = request(addFrames(doorWall(), twoAreas().itemOrder.map((id) => ({ id, ...rectOf(twoAreas(), id) }))), WALL);
      const built = request(twoAreas(), WALL);
      expect(built.areas?.map((run) => run.id)).toEqual(['left', 'right']);
      expect(built.movable).toEqual(plain.movable);
      expect(built.movable).toContain('out');
      expect(built.items).toEqual(plain.items);
      expect(built.zone).toEqual(selectArrangeArea(twoAreas()));
    });

    it('builds one spec per usable area, cut to the arrange area, with the run’s mode and the centerline held inside', () => {
      // `high` reaches into the margin above the 84" the arrange area stops at, and `low` sits under the 58" centerline.
      const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(3)), 'high', r(100, 40, 40, 56)), 'low', r(50, 10, 40, 20));
      const built = request(doc, WALL, { mode: 'salon', seed: 4, areaSeeds: { high: 7 } });
      expect(specs(built)).toEqual([
        // Asked for in Salon (a stored mode), each area runs as Organic, and spreads.
        { id: 'high', rect: r(100, 40, 40, 44), mode: 'organic', seed: 7, anchorY: inches(58) },
        { id: 'low', rect: r(50, 10, 40, 20), mode: 'organic', seed: 4, anchorY: inches(30) },
      ]);
      expect(built.opts).toEqual({ mode: 'organic', gap: inches(2), anchorY: inches(58), seed: 4, quantum: 2, spread: true });
    });

    it('an area’s own mode and gap win over the run’s; the grid’s two gaps stay with the run', () => {
      const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(3)), 'a1', r(50, 10, 40, 60), 'layout', { layoutMode: 'row', gap: inches(1) }), 'a2', r(100, 10, 40, 60));
      const built = request(doc, WALL, { mode: 'grid', gapX: inches(3), gapY: inches(5) });
      expect(built.areas?.map((run) => [run.spec.mode, run.spec.gap, run.minGap, run.ownMode])).toEqual([
        ['row', inches(1), inches(1), true],
        ['grid', undefined, inches(3), false],
      ]);
      expect(built.opts).toMatchObject({ mode: 'grid', gap: inches(3), gapX: inches(3), gapY: inches(5) });
      // A piece that stays has one clearance for the wall: the largest gap anywhere. The smallest gap in use is the request's.
      expect(built.minItemGap).toBe(inches(1));
      const staying = request(lock(doc, 'f1'), WALL, { mode: 'grid', gap: inches(2) }).obstacles.find((o) => o.id === 'f1');
      expect(staying?.clearance).toBe(inches(2));
      const wide = withAreaAt(lock(addFrames(doorWall(), pile(3)), 'f1'), 'a1', r(50, 10, 40, 60), 'layout', { gap: inches(4) });
      expect(request(wide, WALL, grid).obstacles.find((o) => o.id === 'f1')?.clearance).toBe(inches(4));
    });

    it('takes the run’s gap for an area with none, and the wall’s minimum when the run has none', () => {
      const doc = withAreaAt(addFrames(doorWall(), pile(3)), 'a1', r(50, 10, 40, 60));
      expect(request(doc, WALL, { ...grid, gap: inches(3) }).areas?.map((run) => run.minGap)).toEqual([inches(3)]);
      expect(request(doc, WALL, grid).areas?.map((run) => run.minGap)).toEqual([inches(2)]);
    });

    it('skips layout areas that overlap another, and says so; keep-clear areas are obstacles, never areas', () => {
      let doc = addFrames(doorWall(), pile(4));
      doc = withAreaAt(doc, 'one', r(50, 10, 40, 60));
      doc = withAreaAt(doc, 'two', r(80, 10, 40, 60));
      doc = withAreaAt(doc, 'free', r(125, 10, 15, 60));
      doc = withAreaAt(doc, 'hole', r(60, 20, 20, 30), 'clear');
      const built = request(doc, WALL);
      expect(built.areas?.map((run) => run.id)).toEqual(['free']);
      expect(built.skippedAreas).toBe(2);
      expect(built.obstacles.filter((o) => o.role === 'void').map((o) => o.id)).toEqual(['hole']);
    });

    it('with every layout area overlapped, is the single-zone request, and still says areas were skipped', () => {
      const plain = request(addFrames(doorWall(), pile(4)), WALL);
      const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(4)), 'one', r(50, 10, 40, 60)), 'two', r(80, 10, 40, 60));
      const built = request(doc, WALL);
      expect(built.areas).toBeUndefined();
      expect(built.skippedAreas).toBe(2);
      expect({ ...built, skippedAreas: undefined }).toEqual({ ...plain, skippedAreas: undefined });
    });

    it('leaves out an area that lies wholly above the arrange area, without a word', () => {
      // 84" to 96" is the ceiling margin.
      const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(3)), 'top', r(50, 85, 40, 10)), 'ok', r(100, 10, 40, 60));
      const built = request(doc, WALL);
      expect(built.areas?.map((run) => run.id)).toEqual(['ok']);
      expect(built.skippedAreas).toBeUndefined();
      const none = request(withAreaAt(addFrames(doorWall(), pile(3)), 'top', r(50, 85, 40, 10)), WALL);
      expect(none.areas).toBeUndefined();
    });

    it('keeps locked pieces where they are, as obstacles, and counts them', () => {
      const built = request(lock(twoAreas(), 'c'), WALL);
      expect(built.movable).not.toContain('c');
      expect(built.lockedInScope).toBe(1);
      expect(built.obstacles.find((o) => o.id === 'c')).toMatchObject({ clearance: inches(2) });
    });

    it('selection, group, shelf and area runs are not split', () => {
      const doc = twoAreas();
      expect(request(doc, { kind: 'selection', ids: ['a', 'c'] }).areas).toBeUndefined();
      expect(request(doc, area('left')).areas).toBeUndefined();
      expect(request(doc, area('left')).skippedAreas).toBeUndefined();
    });

    it('a group or a shelf is one block, and memberPlacements still moves every member', () => {
      const grouped = groupItems(twoAreas(), ['a', 'b'], () => 'g');
      if (!grouped.ok) throw new Error(grouped.message);
      const built = request(grouped.doc, WALL);
      expect(built.areas).toHaveLength(2);
      const block = built.blocks.find((b) => b.id === 'g');
      expect(block?.members).toEqual(['a', 'b']);
      const moves = memberPlacements(built, [{ id: 'g', x: sx((block?.rect.x ?? 0) + 32), y: sx(block?.rect.y ?? 0) }]);
      expect(moves).toEqual([
        { id: 'a', dx: 32, dy: 0 },
        { id: 'b', dx: 32, dy: 0 },
      ]);
    });
  });

  describe('keep-clear areas', () => {
    const hole = (doc: WallDoc): WallDoc => withAreaAt(doc, 'hole', r(100, 20, 20, 30), 'clear');
    const void_ = (id: string, at: ReturnType<typeof r>) => ({ id, rect: at, clearance: sx(0), role: 'void' });

    it('are void obstacles with no clearance in a whole-wall request', () => {
      const built = request(hole(addFrames(doorWall(), pile(3))), WALL);
      expect(built.obstacles.filter((o) => o.role === 'void')).toEqual([void_('hole', r(100, 20, 20, 30))]);
    });

    it('are in a selection request, a group request, an area request and a shelf request too', () => {
      const wanted = [void_('hole', r(100, 20, 20, 30))];
      const voids = (b: { obstacles: readonly { role?: string }[] }) => b.obstacles.filter((o) => o.role === 'void');
      const doc = hole(twoAreas());
      expect(voids(request(doc, { kind: 'selection', ids: ['a', 'b'] }))).toEqual(wanted);
      expect(voids(request(doc, area('left')))).toEqual(wanted);
      const grouped = groupItems(doc, ['a', 'b'], () => 'g');
      if (!grouped.ok) throw new Error(grouped.message);
      expect(voids(request(grouped.doc, { kind: 'group', id: 'g' as GroupId }))).toEqual(wanted);
      expect(voids(request(hole(shelfWall()), { kind: 'shelf', id: itemId('s') }))).toEqual(wanted);
    });

    it('are not obstacles where the wall has none, and a layout area is never one', () => {
      expect(request(twoAreas(), WALL).obstacles.some((o) => o.role === 'void' || o.id === 'left' || o.id === 'right')).toBe(false);
    });

    it('the engine keeps what it places out of one', () => {
      // Right where the cluster would go: the middle of the wall.
      const doc = withAreaAt(addFrames(doorWall(), pile(6)), 'mid', r(60, 40, 24, 36), 'clear');
      const built = request(doc, WALL);
      const result = distribute(built.items, built.obstacles, built.zone, built.opts);
      if (!result.ok) throw new Error('expected a layout');
      const sizes = new Map(built.items.map((item) => [item.id, item]));
      for (const p of result.placements) {
        const item = sizes.get(p.id);
        if (item === undefined) throw new Error('unknown placement');
        expect(overlaps(rect(p.x, p.y, item.w, item.h), r(60, 40, 24, 36))).toBe(false);
      }
    });
  });
});
