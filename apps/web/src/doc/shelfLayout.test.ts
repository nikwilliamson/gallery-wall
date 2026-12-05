import { inches, rect, sx, union } from '@salon/geometry';
import { distribute, validatePlacements } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { selectCollisions } from './collisions';
import { createEmptyDoc } from './defaults';
import { groupItems } from './groups';
import { itemId } from './layoutTesting';
import { childIdsOf, expectValid, frameAt, shelfAt, shelfWall, withItems } from './shelfTesting';
import { settleShelves, withItemRect } from './shelves';
import { blockOf, buildLayoutRequest, memberPlacements, movablePieces, withoutCarried, type BuiltLayoutRequest } from './toLayoutRequest';
import { selectionUnits, unitOf, wallUnits } from './groups';
import type { GalleryItem, ShelfItem, WallDoc } from './types';

const WALL = { kind: 'wall' } as const;
const empty = (): WallDoc => createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' });
const rectOf = (doc: WallDoc, id: string) => (doc.items[itemId(id)] as GalleryItem).rect;
const lock = (doc: WallDoc, id: string): WallDoc => ({ ...doc, items: { ...doc.items, [itemId(id)]: { ...(doc.items[itemId(id)] as GalleryItem), locked: true } } });

/** Runs the request through the real engine and applies the result, as the session's commit does. */
function run(doc: WallDoc, request: BuiltLayoutRequest): WallDoc {
  const result = distribute(request.items, request.obstacles, request.zone, request.opts);
  if (!result.ok) throw new Error(`the engine refused: ${result.reason}`);
  expect(validatePlacements(request.items, result.placements, request.obstacles, request.zone, request.minItemGap)).toEqual([]);
  const items = { ...doc.items };
  for (const move of memberPlacements(request, result.placements)) {
    const item = items[move.id];
    if (item !== undefined) items[move.id] = { ...item, rect: { ...item.rect, x: sx(item.rect.x + move.dx), y: sx(item.rect.y + move.dy) } };
  }
  return settleShelves({ ...doc, items });
}

describe('a shelf and what is on it are one block (LAYOUT-12)', () => {
  it('the block is the box around the shelf and its children, and they are its members', () => {
    const doc = shelfWall();
    const unit = unitOf(doc, 's');
    if (unit === null) throw new Error('no unit');
    const block = blockOf(doc, unit);
    expect(block.members).toEqual(['s', 'a', 'b', 'c']);
    // Shelf 50"..86" with its top at 40"; the 7" frames stand on it.
    expect(block.rect).toEqual(rect(inches(50), inches(40) - 12, inches(36), inches(7) + 12));
    expect(block.rect).toEqual(union(['s', 'a', 'b', 'c'].map((id) => rectOf(doc, id))));
  });

  it('a whole-wall run moves the shelf’s block and the loose piece, and no child on its own', () => {
    const doc = shelfWall();
    expect(withoutCarried(doc, wallUnits(doc)).map((unit) => unit.id)).toEqual(['s', 'loose']);
    const request = buildLayoutRequest(doc, WALL, { mode: 'grid', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['loose', 's']);
    expect(request.blocks.find((block) => block.id === 's')?.members).toEqual(['s', 'a', 'b', 'c']);
    // A spread Grid also says where the block hangs now.
    expect(request.items.find((item) => item.id === 's')).toEqual({ id: 's', w: inches(36), h: inches(7) + 12, at: rect(inches(50), inches(40) - 12, inches(36), inches(7) + 12) });
    // Nothing that is moving is also an obstacle.
    expect(request.obstacles.map((o) => o.id)).toEqual([]);
  });

  it('after a Grid run the shelf and its children are where they were relative to each other, with no collisions', () => {
    const doc = withItems(shelfWall(), [frameAt('f1', 100, 20, 8, 10), frameAt('f2', 104, 22, 8, 10), frameAt('f3', 108, 24, 8, 10)]);
    const request = buildLayoutRequest(doc, WALL, { mode: 'grid', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    const after = run(doc, request);
    const offset = (of: WallDoc, id: string): [number, number] => [rectOf(of, id).x - rectOf(of, 's').x, rectOf(of, id).y - rectOf(of, 's').y];
    for (const id of ['a', 'b', 'c']) expect(offset(after, id)).toEqual(offset(doc, id));
    // It did move, and the pieces on it still stand on it.
    expect(rectOf(after, 's')).not.toEqual(rectOf(doc, 's'));
    expect(childIdsOf(after)).toEqual({ s: ['a', 'b', 'c'] });
    expect(selectCollisions(after)).toEqual([]);
    expectValid(after);
  });

  it('a locked shelf stays, and it and its children are obstacles', () => {
    const doc = lock(withItems(shelfWall(), [frameAt('f1', 100, 20, 8, 10)]), 's');
    const { movable, lockedInScope } = movablePieces(doc, WALL);
    expect(movable.map((unit) => unit.id)).toEqual(['loose', 'f1']);
    // The shelf and the three pieces it holds.
    expect(lockedInScope).toBe(4);
    const request = buildLayoutRequest(doc, WALL, { mode: 'grid', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.obstacles.map((o) => o.id).sort()).toEqual(['a', 'b', 'c', 's']);
    const after = run(doc, request);
    for (const id of ['s', 'a', 'b', 'c']) expect(rectOf(after, id)).toEqual(rectOf(doc, id));
    expect(selectCollisions(after)).toEqual([]);
  });

  it('a locked child holds its shelf: the shelf and everything on it stay, as obstacles, and are counted (M3)', () => {
    const doc = lock(withItems(shelfWall(), [frameAt('f1', 100, 20, 8, 10)]), 'b');
    const request = buildLayoutRequest(doc, WALL, { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable.sort()).toEqual(['f1', 'loose']);
    expect(request.lockedInScope).toBe(4);
    expect(request.obstacles.map((o) => o.id).sort()).toEqual(['a', 'b', 'c', 's']);
    const after = run(doc, request);
    for (const id of ['s', 'a', 'b', 'c']) expect(rectOf(after, id)).toEqual(rectOf(doc, id));
    // Selected on its own, or with its shelf, the locked piece is counted and nothing of the shelf moves.
    expect(buildLayoutRequest(doc, { kind: 'selection', ids: ['s', 'b'] }, { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 4, tvsInScope: 0 });
    expect(buildLayoutRequest(doc, { kind: 'selection', ids: ['b'] }, { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 1, tvsInScope: 0 });
  });

  it('a shelf in a group is part of the group’s block, children and all', () => {
    const grouped = groupItems(shelfWall(), ['s', 'loose'], () => 'g');
    if (!grouped.ok) throw new Error(grouped.message);
    const request = buildLayoutRequest(grouped.doc, WALL, { mode: 'grid', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['g']);
    const [block] = request.blocks;
    expect([...(block?.members ?? [])].sort()).toEqual(['a', 'b', 'c', 'loose', 's']);
    expect(block?.rect).toEqual(union(['s', 'a', 'b', 'c', 'loose'].map((id) => rectOf(grouped.doc, id))));
    // A group run arranges the group's members: the shelf, with its pieces, is one of them.
    const inside = buildLayoutRequest(grouped.doc, { kind: 'group', id: grouped.groupId }, { mode: 'row', seed: 0 });
    if (!inside.ok) throw new Error('expected a request');
    expect(inside.blocks.find((b) => b.id === 's')?.members).toEqual(['s', 'a', 'b', 'c']);
    expect(inside.groupBox).toEqual(block?.rect);
  });

  it('a selection run takes a child as a piece of its own only when its shelf is not selected too', () => {
    const doc = shelfWall();
    expect(withoutCarried(doc, selectionUnits(doc, ['s', 'b', 'loose'])).map((unit) => unit.id)).toEqual(['s', 'loose']);
    expect(withoutCarried(doc, selectionUnits(doc, ['b', 'loose'])).map((unit) => unit.id)).toEqual(['b', 'loose']);
    const request = buildLayoutRequest(doc, { kind: 'selection', ids: ['b', 'loose'] }, { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    // The shelf and its other pieces stay put, as obstacles.
    expect(request.obstacles.map((o) => o.id).sort()).toEqual(['a', 'c', 's']);
  });
});

describe('row along the shelf (LAYOUT-12)', () => {
  const SHELF = (id = 's') => ({ kind: 'shelf', id: itemId(id) }) as const;

  it('builds a Row over the children, in their order, in a band that sits exactly on the shelf', () => {
    const doc = shelfWall();
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.movable).toEqual(['a', 'b', 'c']);
    expect(request.items).toEqual(['a', 'b', 'c'].map((id) => ({ id, w: inches(5), h: inches(7) })));
    // From the shelf's top (40") to the top of the arrange area (96" less the 12" ceiling margin), as long as the shelf.
    expect(request.zone).toEqual(rect(inches(50), inches(40), inches(36), inches(44)));
    expect(request.opts).toEqual({ mode: 'row', gap: inches(2), rowAlign: 'bottom', anchorY: inches(40), seed: 0, quantum: 2 });
    expect(request.minItemGap).toBe(inches(2));
    // The shelf is not in the way of its own pieces; the loose frame is, at the wall's gap, as a staying piece.
    expect(request.obstacles).toEqual([{ id: 'loose', rect: rectOf(doc, 'loose'), clearance: inches(2), role: 'piece' }]);
    expect(request.blocks.map((block) => block.members)).toEqual([['a'], ['b'], ['c']]);
    expect(request.groupBox).toBeNull();
  });

  it('spaces the children at exactly the shelf’s gap, centered, with every bottom on the shelf’s top', () => {
    const doc = shelfWall();
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    const after = run(doc, request);
    // 5 + 2 + 5 + 2 + 5 = 19" on a 36" shelf from 50": 8 1/2" each side.
    expect(['a', 'b', 'c'].map((id) => rectOf(after, id).x / 16)).toEqual([58.5, 65.5, 72.5]);
    for (const id of ['a', 'b', 'c']) expect(rectOf(after, id).y).toBe(inches(40));
    expect(childIdsOf(after)).toEqual({ s: ['a', 'b', 'c'] });
    expect(rectOf(after, 's')).toEqual(rectOf(doc, 's'));
    expect(selectCollisions(after)).toEqual([]);
    expectValid(after);
  });

  it('uses the shelf’s own gap, or the one asked for', () => {
    const doc = shelfWall();
    const wide: WallDoc = { ...doc, items: { ...doc.items, [itemId('s')]: { ...(doc.items[itemId('s')] as ShelfItem), childGap: inches(4) } } };
    const own = buildLayoutRequest(wide, SHELF(), { mode: 'row', seed: 0 });
    if (!own.ok) throw new Error('expected a request');
    expect(own.opts.gap).toBe(inches(4));
    const after = run(wide, own);
    expect(['a', 'b', 'c'].map((id) => rectOf(after, id).x / 16)).toEqual([56.5, 65.5, 74.5]);
    const asked = buildLayoutRequest(wide, SHELF(), { mode: 'row', seed: 0, gap: inches(1) });
    if (!asked.ok) throw new Error('expected a request');
    expect(asked.opts.gap).toBe(inches(1));
  });

  it('sits pieces of different heights on the shelf, bottoms level', () => {
    const doc = withItems(empty(), [shelfAt('s', 50, 40), frameAt('tall', 51, 40, 8, 20), frameAt('low', 62, 40, 6, 4), frameAt('mid', 75, 40, 5, 9)]);
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    const after = run(doc, request);
    for (const id of ['tall', 'low', 'mid']) expect(rectOf(after, id).y).toBe(inches(40));
    const xs = ['tall', 'low', 'mid'].map((id) => rectOf(after, id));
    expect(xs[1]!.x - (xs[0]!.x + xs[0]!.w)).toBe(inches(2));
    expect(xs[2]!.x - (xs[1]!.x + xs[1]!.w)).toBe(inches(2));
    expect(childIdsOf(after)).toEqual({ s: ['tall', 'low', 'mid'] });
  });

  it('meets a shelf whose top is off the 1/8" grid on the 1/16" grid', () => {
    // A board 13/16" thick: its top is at 40 1/16".
    const doc = withItemRect(shelfWall(), 's', rect(inches(50), inches(40) - 12, inches(36), 13));
    expect(childIdsOf(doc)).toEqual({ s: ['a', 'b', 'c'] });
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.opts.quantum).toBe(1);
    const after = run(doc, request);
    for (const id of ['a', 'b', 'c']) expect(rectOf(after, id).y).toBe(inches(40) + 1);
    expect(childIdsOf(after)).toEqual({ s: ['a', 'b', 'c'] });
  });

  it('fails with the overflow and a gap that fits when the pieces are too wide at the shelf’s gap', () => {
    // Three 11" frames on a 36" shelf: 33" of frames, so a 2" gap is 1" too much and 1 1/2" fits.
    const doc = withItems(empty(), [shelfAt('s', 50, 40), frameAt('a', 50, 40, 11), frameAt('b', 62, 40, 11), frameAt('c', 74, 40, 11)]);
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    const result = distribute(request.items, request.obstacles, request.zone, request.opts);
    expect(result).toMatchObject({ ok: false, reason: 'overflow', overflowW: inches(1), suggestion: { gapThatFits: 24 } });
  });

  it('leaves a locked child where it is and arranges the rest around it', () => {
    const doc = lock(shelfWall(), 'b');
    const { movable, lockedInScope } = movablePieces(doc, SHELF());
    expect(movable.map((unit) => unit.id)).toEqual(['a', 'c']);
    expect(lockedInScope).toBe(1);
    const request = buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    // The locked neighbour keeps the shelf's gap; the loose frame the wall's.
    expect(request.obstacles.find((o) => o.id === 'b')?.clearance).toBe(inches(2));
    const after = run(doc, request);
    expect(rectOf(after, 'b')).toEqual(rectOf(doc, 'b'));
    expect(selectCollisions(after)).toEqual([]);
  });

  it('refuses a locked shelf, an empty one, and one that is not a shelf', () => {
    expect(buildLayoutRequest(lock(shelfWall(), 's'), SHELF(), { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'shelf-locked' });
    const bare = withItems(empty(), [shelfAt('s', 50, 40)]);
    expect(buildLayoutRequest(bare, SHELF(), { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
    expect(buildLayoutRequest(shelfWall(), SHELF('a'), { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 });
    const all = ['a', 'b', 'c'].reduce(lock, shelfWall());
    expect(buildLayoutRequest(all, SHELF(), { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'nothing-to-arrange', lockedInScope: 3, tvsInScope: 0 });
  });

  it('has no band when the shelf is at the very top of the wall', () => {
    const doc = withItems(empty(), [shelfAt('s', 50, 96), frameAt('a', 52, 96)]);
    expect(buildLayoutRequest(doc, SHELF(), { mode: 'row', seed: 0 })).toEqual({ ok: false, reason: 'no-layout-area' });
    // Above the layout area but under the ceiling: the band runs to the ceiling.
    const high = withItems(empty(), [shelfAt('s', 50, 94), frameAt('a', 52, 94, 5, 1)]);
    const request = buildLayoutRequest(high, SHELF(), { mode: 'row', seed: 0 });
    if (!request.ok) throw new Error('expected a request');
    expect(request.zone).toEqual(rect(inches(50), inches(94), inches(36), inches(2)));
  });
});
