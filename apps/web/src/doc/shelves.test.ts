import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createShelf } from './defaults';
import { groupItems, isEffectivelyLocked, lockedChild, unitOf } from './groups';
import { itemId } from './layoutTesting';
import { canvasAt, childIdsOf, expectValid, frameAt, IN, objectAt, parentsOf, shelfAt, shelfWall, tvAt, withItems } from './shelfTesting';
import {
  bracketPositions,
  bracketSpec,
  bracketXs,
  canSitOnShelf,
  carriedIds,
  DEFAULT_BRACKET_INSET,
  defaultBracketCount,
  defaultBrackets,
  describeShelfFit,
  maxBracketInset,
  parentShelf,
  resizedBrackets,
  restingShelf,
  settleShelves,
  shelfArrangeBlocked,
  shelfBrackets,
  shelfChildren,
  shelfOverhang,
  shelfOverlap,
  sitsOn,
  withCarried,
  withItemRect,
  withItemsMoved,
} from './shelves';
import type { GalleryItem, ShelfItem, WallDoc } from './types';

const empty = (): WallDoc => createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' });
const rectOf = (doc: WallDoc, id: string) => doc.items[itemId(id)]?.rect;
const shelf = (doc: WallDoc, id = 's'): ShelfItem => doc.items[itemId(id)] as ShelfItem;

describe('the rule: sitsOn', () => {
  // Shelf from 50" to 86", top at 40".
  const board = rect(inches(50), inches(40) - 12, inches(36), 12);
  const piece = (x: number, bottom: number, w = 5) => rect(inches(x), inches(bottom), inches(w), inches(7));

  it('needs the bottom edge exactly on the shelf’s top edge', () => {
    expect(sitsOn(piece(60, 40), board)).toBe(true);
    expect(sitsOn(rect(inches(60), inches(40) + 1, inches(5), inches(7)), board)).toBe(false);
    expect(sitsOn(rect(inches(60), inches(40) - 1, inches(5), inches(7)), board)).toBe(false);
  });

  it('needs at least half the piece’s width over the shelf: exactly half counts, a sixteenth less does not', () => {
    // A 5" piece (80 units) over the left end at 50": 40 units on at x = 47.5".
    expect(sitsOn(piece(47.5, 40), board)).toBe(true);
    expect(sitsOn(rect(inches(47.5) - 1, inches(40), inches(5), inches(7)), board)).toBe(false);
    // And over the right end at 86".
    expect(sitsOn(piece(83.5, 40), board)).toBe(true);
    expect(sitsOn(rect(inches(83.5) + 1, inches(40), inches(5), inches(7)), board)).toBe(false);
    // An odd width: 81 units needs 41 on the shelf.
    expect(sitsOn(rect(inches(50) - 40, inches(40), 81, 16), board)).toBe(true);
    expect(sitsOn(rect(inches(50) - 41, inches(40), 81, 16), board)).toBe(false);
  });

  it('holds a piece wider than the shelf when the shelf is under at least half of it', () => {
    expect(sitsOn(piece(40, 40, 60), board)).toBe(true);
    expect(sitsOn(piece(40, 40, 80), board)).toBe(false);
  });

  it('never holds a piece that only touches the end', () => {
    expect(sitsOn(piece(45, 40), board)).toBe(false);
    expect(shelfOverlap(piece(45, 40), board)).toBe(0);
  });

  it('measures overhang as the larger end, zero within the shelf', () => {
    expect(shelfOverhang(piece(60, 40), board)).toBe(0);
    expect(shelfOverhang(piece(48, 40), board)).toBe(inches(2));
    expect(shelfOverhang(piece(84, 40), board)).toBe(inches(3));
    expect(shelfOverhang(piece(48, 40, 60), board)).toBe(inches(22));
  });
});

describe('the rule: who may sit', () => {
  it('frames, canvases, mirrors and objects may; TVs, shelves and grouped pieces may not', () => {
    expect(canSitOnShelf({ type: 'frame', groupId: null })).toBe(true);
    expect(canSitOnShelf({ type: 'canvas', groupId: null })).toBe(true);
    expect(canSitOnShelf({ type: 'mirror', groupId: null })).toBe(true);
    expect(canSitOnShelf({ type: 'object', groupId: null })).toBe(true);
    expect(canSitOnShelf({ type: 'tv', groupId: null })).toBe(false);
    expect(canSitOnShelf({ type: 'shelf', groupId: null })).toBe(false);
    expect(canSitOnShelf({ type: 'frame', groupId: 'g' as never })).toBe(false);
  });

  it('settles a frame, a canvas and an object onto the shelf, and leaves a TV and a second shelf off it', () => {
    const doc = withItems(empty(), [shelfAt('s', 50, 40), frameAt('f', 52, 40), canvasAt('c', 60, 40), objectAt('o', 70, 40), tvAt('tv', 52, 40), shelfAt('s2', 55, 40.75, 10)]);
    expect(childIdsOf(doc)).toEqual({ s: ['f', 'c', 'o'], s2: [] });
    expect(parentsOf(doc, ['f', 'c', 'o', 'tv', 's2'])).toEqual(['s', 's', 's', null, null]);
    expectValid(doc);
  });

  it('prefers the shelf a piece is on, then the larger overlap, then the lower id', () => {
    // Two shelves end to end at 60"; a 6" piece centered on the joint is half on each.
    const left = shelfAt('l', 40, 40, 20);
    const right = shelfAt('r', 60, 40, 20);
    const piece = frameAt('p', 57, 40, 6);
    expect(restingShelf(piece, [left, right])?.id).toBe('l');
    expect(restingShelf(piece, [right, left])?.id).toBe('l');
    expect(restingShelf({ ...piece, parentId: itemId('r') }, [left, right])?.id).toBe('r');
    // Mostly on the right one: it wins whatever the order, unless the piece is already on the left.
    const more = frameAt('p', 58, 40, 6);
    expect(restingShelf(more, [left, right])?.id).toBe('r');
    expect(restingShelf({ ...more, parentId: itemId('l') }, [left, right])?.id).toBe('r');
    const less = frameAt('p', 56.5, 40, 6);
    expect(restingShelf({ ...less, parentId: itemId('r') }, [left, right])?.id).toBe('l');
  });
});

describe('settleShelves', () => {
  it('lists children left to right, by left edge, then center, then id', () => {
    const doc = withItems(empty(), [shelfAt('s', 50, 40), frameAt('z', 70, 40), frameAt('m', 52, 40, 6), frameAt('b', 52, 40), frameAt('a', 52, 40)]);
    expect(childIdsOf(doc)).toEqual({ s: ['a', 'b', 'm', 'z'] });
    expectValid(doc);
  });

  it('gives back the very same doc when nothing is out of place', () => {
    const doc = shelfWall();
    expect(settleShelves(doc)).toBe(doc);
    expect(childIdsOf(doc)).toEqual({ s: ['a', 'b', 'c'] });
  });

  it('touches only the items whose shelf changed', () => {
    const doc = shelfWall();
    const lifted: WallDoc = { ...doc, items: { ...doc.items, [itemId('b')]: { ...doc.items[itemId('b')], rect: rect(inches(60), inches(41), inches(5), inches(7)) } as GalleryItem } };
    const next = settleShelves(lifted);
    expect(childIdsOf(next)).toEqual({ s: ['a', 'c'] });
    expect(parentsOf(next, ['a', 'b', 'c'])).toEqual(['s', null, 's']);
    expect(next.items[itemId('a')]).toBe(doc.items[itemId('a')]);
    expect(next.items[itemId('loose')]).toBe(doc.items[itemId('loose')]);
    expectValid(next);
  });

  it('repairs a doc whose parent and children do not agree with where things are', () => {
    const doc = shelfWall();
    // `loose` claims the shelf from the other side of the wall; `a` has been cut loose where it stands.
    const broken: WallDoc = {
      ...doc,
      items: {
        ...doc.items,
        [itemId('loose')]: { ...doc.items[itemId('loose')], parentId: itemId('s') } as GalleryItem,
        [itemId('a')]: { ...doc.items[itemId('a')], parentId: null } as GalleryItem,
        [itemId('s')]: { ...shelf(doc), childIds: [itemId('c'), itemId('loose'), itemId('b')] },
      },
    };
    const next = settleShelves(broken);
    expect(childIdsOf(next)).toEqual({ s: ['a', 'b', 'c'] });
    expect(parentsOf(next, ['a', 'b', 'c', 'loose'])).toEqual(['s', 's', 's', null]);
    expectValid(next);
  });

  it('takes the hang points off a piece that comes onto a shelf, and never the shelf’s own brackets', () => {
    const hung = { ...frameAt('h', 62, 40), hangPoints: [{ kind: 'wire' as const, x: sx(40), drop: sx(16), nailRise: sx(0) }] };
    const doc = withItems(empty(), [shelfAt('s', 50, 40), hung]);
    expect(doc.items[itemId('h')]).toMatchObject({ parentId: 's', hangPoints: [] });
    expect(shelf(doc).hangPoints).toHaveLength(2);
    expectValid(doc);
  });
});

describe('lookups', () => {
  const doc = shelfWall();

  it('shelfChildren and parentShelf follow the ids', () => {
    expect(shelfChildren(doc, 's').map((child) => child.id)).toEqual(['a', 'b', 'c']);
    expect(shelfChildren(doc, 'a')).toEqual([]);
    expect(shelfChildren(doc, 'nope')).toEqual([]);
    expect(parentShelf(doc, 'b')?.id).toBe('s');
    expect(parentShelf(doc, 'loose')).toBeUndefined();
    expect(parentShelf(doc, 's')).toBeUndefined();
  });

  it('carriedIds adds a shelf’s children once, skipping the ones already named', () => {
    expect(carriedIds(doc, ['s'])).toEqual(['a', 'b', 'c']);
    expect(carriedIds(doc, ['b', 's', 'loose'])).toEqual(['a', 'c']);
    expect(carriedIds(doc, ['a', 'loose'])).toEqual([]);
    expect(withCarried(doc, [shelf(doc), doc.items[itemId('c')] as GalleryItem]).map((item) => item.id)).toEqual(['s', 'c', 'a', 'b']);
  });

  it('a piece on a locked shelf is held by it; a locked piece holds its shelf, but not its neighbours (M3)', () => {
    const locked: WallDoc = { ...doc, items: { ...doc.items, [itemId('s')]: { ...shelf(doc), locked: true } } };
    expect(isEffectivelyLocked(locked, 'a')).toBe(true);
    expect(isEffectivelyLocked(locked, 'loose')).toBe(false);
    const child: WallDoc = { ...doc, items: { ...doc.items, [itemId('a')]: { ...doc.items[itemId('a')], locked: true } as GalleryItem } };
    expect(isEffectivelyLocked(child, 's')).toBe(true);
    expect(lockedChild(child, 's')?.id).toBe('a');
    expect(lockedChild(doc, 's')).toBeNull();
    expect(lockedChild(child, 'a')).toBeNull();
    expect(isEffectivelyLocked(child, 'b')).toBe(false);
    expect(unitOf(child, 's')?.pinned).toBe(true);
    // In a group, the shelf's locked piece holds the whole group.
    const grouped = groupItems(child, ['s', 'loose'], () => 'g');
    if (!grouped.ok) throw new Error(grouped.message);
    expect(unitOf(grouped.doc, 'g')?.pinned).toBe(true);
  });

  it('withItemRect never carries a locked child, even when the caller did not ask about locks (M3)', () => {
    const child: WallDoc = { ...doc, items: { ...doc.items, [itemId('a')]: { ...doc.items[itemId('a')], locked: true } as GalleryItem } };
    const s = shelf(child).rect;
    const moved = withItemRect(child, 's', rect(s.x + 160, s.y - 160, s.w, s.h));
    expect(moved.items[itemId('a')]?.rect).toEqual(child.items[itemId('a')]?.rect);
    expect(moved.items[itemId('b')]?.rect).toMatchObject({ x: inches(70), y: inches(30) });
    expect(parentsOf(moved, ['a', 'b'])).toEqual([null, 's']);
    expectValid(moved);
  });

  it('a piece on a shelf cannot be grouped, the shelf can, and a grouped piece is never adopted', () => {
    expect(groupItems(doc, ['a', 'loose'])).toMatchObject({ ok: false, reason: 'shelf-child' });
    // M4: a piece named along with its own shelf is not a member of its own; the shelf brings it.
    expect(groupItems(doc, ['s', 'a'])).toMatchObject({ ok: false, reason: 'too-few' });
    const all = groupItems(doc, ['s', 'a', 'b', 'c', 'loose'], () => 'all');
    if (!all.ok) throw new Error(all.message);
    expect(all.doc.groups[all.groupId]?.memberIds).toEqual(['s', 'loose']);
    expect(parentsOf(all.doc, ['a', 'b', 'c'])).toEqual(['s', 's', 's']);
    expect(['a', 'b', 'c'].map((id) => all.doc.items[itemId(id)]?.groupId)).toEqual([null, null, null]);
    expectValid(all.doc);
    // Still refused: a piece on a shelf whose shelf is not being grouped with it.
    const two = withItems(doc, [shelfAt('t', 50, 70), frameAt('x', 52, 70)]);
    expect(groupItems(two, ['s', 'a', 'x'])).toMatchObject({ ok: false, reason: 'shelf-child' });
    expect(groupItems(two, ['s', 'a', 't', 'x'], () => 'st')).toMatchObject({ ok: true });
    const grouped = groupItems(doc, ['s', 'loose'], () => 'g');
    if (!grouped.ok) throw new Error(grouped.message);
    // The shelf is in the group; its pieces are still its own and in no group.
    expect(parentsOf(grouped.doc, ['a', 'b', 'c'])).toEqual(['s', 's', 's']);
    expect(grouped.doc.items[itemId('a')]?.groupId).toBeNull();
    expectValid(grouped.doc);
    // A locked group round the shelf holds what is on the shelf too.
    const held: WallDoc = { ...grouped.doc, groups: { ...grouped.doc.groups, [grouped.groupId]: { ...grouped.doc.groups[grouped.groupId]!, locked: true } } };
    expect(isEffectivelyLocked(held, 'a')).toBe(true);
    // `loose`, now in the group, moved onto the shelf's top edge: it stays a member of the group, not a child.
    const onto = withItemRect(grouped.doc, 'loose', rect(inches(78), inches(40), inches(5), inches(7)));
    expect(parentsOf(onto, ['loose'])).toEqual([null]);
    expect(childIdsOf(onto)).toEqual({ s: ['a', 'b', 'c'] });
    expectValid(onto);
  });
});

describe('withItemRect', () => {
  it('adopts a piece set down on the shelf and files it in order', () => {
    const next = withItemRect(shelfWall(), 'loose', rect(inches(65), inches(40), inches(5), inches(7)));
    expect(childIdsOf(next)).toEqual({ s: ['a', 'b', 'loose', 'c'] });
    expect(parentsOf(next, ['loose'])).toEqual(['s']);
    expectValid(next);
  });

  it('does not adopt a piece a sixteenth above the shelf, or one less than half over its end', () => {
    const doc = shelfWall();
    expect(parentsOf(withItemRect(doc, 'loose', rect(inches(65), inches(40) + 1, inches(5), inches(7))), ['loose'])).toEqual([null]);
    expect(parentsOf(withItemRect(doc, 'loose', rect(inches(47.5) - 1, inches(40), inches(5), inches(7))), ['loose'])).toEqual([null]);
    expect(parentsOf(withItemRect(doc, 'loose', rect(inches(47.5), inches(40), inches(5), inches(7))), ['loose'])).toEqual(['s']);
  });

  it('releases a child moved off the shelf, and re-sorts one moved along it', () => {
    const doc = shelfWall();
    const off = withItemRect(doc, 'b', rect(inches(60), inches(50), inches(5), inches(7)));
    expect(childIdsOf(off)).toEqual({ s: ['a', 'c'] });
    expect(parentsOf(off, ['b'])).toEqual([null]);
    expectValid(off);
    const along = withItemRect(doc, 'a', rect(inches(78), inches(40), inches(5), inches(7)));
    expect(childIdsOf(along)).toEqual({ s: ['b', 'c', 'a'] });
    expect(parentsOf(along, ['a'])).toEqual(['s']);
    expectValid(along);
  });

  it('moves a shelf’s children with it, by the same amount', () => {
    const doc = shelfWall();
    const { x, y, w, h } = shelf(doc).rect;
    const next = withItemRect(doc, 's', rect(x + 48, y - 80, w, h));
    for (const id of ['a', 'b', 'c']) {
      expect(rectOf(next, id)?.x).toBe((rectOf(doc, id)?.x ?? 0) + 48);
      expect(rectOf(next, id)?.y).toBe((rectOf(doc, id)?.y ?? 0) - 80);
    }
    expect(rectOf(next, 'loose')).toEqual(rectOf(doc, 'loose'));
    expect(childIdsOf(next)).toEqual({ s: ['a', 'b', 'c'] });
    expectValid(next);
  });

  it('a thicker shelf lifts its children with its top edge; one thickened downward leaves them be', () => {
    const doc = shelfWall();
    const { x, y, w, h } = shelf(doc).rect;
    const up = withItemRect(doc, 's', rect(x, y, w, h + 8));
    expect(rectOf(up, 'a')?.y).toBe(inches(40) + 8);
    expect(childIdsOf(up)).toEqual({ s: ['a', 'b', 'c'] });
    const down = withItemRect(doc, 's', rect(x, y - 8, w, h + 8));
    expect(rectOf(down, 'a')).toEqual(rectOf(doc, 'a'));
    expect(childIdsOf(down)).toEqual({ s: ['a', 'b', 'c'] });
    expectValid(up);
    expectValid(down);
  });

  it('a shorter shelf leaves its children where they are and lets go of those it no longer holds by half', () => {
    const doc = shelfWall();
    const { x, y, h } = shelf(doc).rect;
    // Now 50" to 72": `c` (70" to 75") is 2" on, under half of its 5".
    const short = withItemRect(doc, 's', rect(x, y, inches(22), h));
    expect(rectOf(short, 'c')).toEqual(rectOf(doc, 'c'));
    expect(childIdsOf(short)).toEqual({ s: ['a', 'b'] });
    expect(parentsOf(short, ['c'])).toEqual([null]);
    expectValid(short);
    // 50" to 73": 3" on, more than half. It stays, overhanging by 2".
    const longer = withItemRect(doc, 's', rect(x, y, inches(23), h));
    expect(childIdsOf(longer)).toEqual({ s: ['a', 'b', 'c'] });
    expect(shelfOverhang(rectOf(longer, 'c')!, shelf(longer).rect)).toBe(inches(2));
    // Shortened from the left, the shelf's x changes with its length: nothing is dragged along.
    const fromLeft = withItemRect(doc, 's', rect(x + inches(8), y, inches(28), h));
    expect(rectOf(fromLeft, 'b')).toEqual(rectOf(doc, 'b'));
    expect(childIdsOf(fromLeft)).toEqual({ s: ['b', 'c'] });
    expectValid(fromLeft);
  });

  it('a shelf moved under a loose piece adopts it', () => {
    const doc = shelfWall();
    const { w, h } = shelf(doc).rect;
    // `loose` is 5 x 7 at 20", 60": the shelf goes from 10" to 46" with its top at 60".
    const next = withItemRect(doc, 's', rect(inches(10), inches(60) - h, w, h));
    expect(parentsOf(next, ['loose'])).toEqual(['s']);
    expect(childIdsOf(next).s).toContain('loose');
    expectValid(next);
  });

  it('is the same doc for an unknown item or an unchanged rect', () => {
    const doc = shelfWall();
    expect(withItemRect(doc, 'nope', rect(0, 0, 16, 16))).toBe(doc);
    expect(withItemRect(doc, 'a', { ...rectOf(doc, 'a')! })).toBe(doc);
  });
});

describe('withItemsMoved', () => {
  it('moves each named item once, then settles', () => {
    const doc = shelfWall();
    const ids = ['s', ...carriedIds(doc, ['s']), 'a'];
    const next = withItemsMoved(doc, ids, { x: 32, y: 16 });
    expect(rectOf(next, 'a')?.x).toBe((rectOf(doc, 'a')?.x ?? 0) + 32);
    expect(rectOf(next, 's')?.y).toBe((rectOf(doc, 's')?.y ?? 0) + 16);
    expect(childIdsOf(next)).toEqual({ s: ['a', 'b', 'c'] });
    expectValid(next);
    expect(withItemsMoved(doc, ids, { x: 0, y: 0 })).toBe(doc);
    expect(withItemsMoved(doc, ['nope'], { x: 4, y: 0 })).toBe(doc);
  });

  it('keeps every doc valid through a long run of moves, on and off the shelf', () => {
    let doc = shelfWall();
    const steps: Array<[string[], number, number]> = [
      [['a'], 0, IN],
      [['a'], 0, -IN],
      [['loose'], 45 * IN, -20 * IN],
      [['s', 'a', 'b', 'c', 'loose'], -10 * IN, 5 * IN],
      [['b'], 30 * IN, 0],
      [['b'], -27 * IN, 0],
      [['c'], 0, -1],
      [['c'], 0, 1],
    ];
    for (const [ids, x, y] of steps) {
      doc = withItemsMoved(doc, ids, { x, y });
      expectValid(doc);
      // The doc always says exactly what the rule says.
      expect(settleShelves(doc)).toBe(doc);
    }
    expect(childIdsOf(doc)).toEqual({ s: ['a', 'b', 'loose', 'c'] });
  });
});

describe('brackets', () => {
  it('a new shelf has two brackets 4" in from each end, and three from 48" up', () => {
    expect(defaultBracketCount(inches(24))).toBe(2);
    expect(defaultBracketCount(inches(36))).toBe(2);
    expect(defaultBracketCount(inches(48))).toBe(3);
    expect(DEFAULT_BRACKET_INSET).toBe(inches(4));
    const short = createShelf(rect(0, 0, inches(24), 12));
    expect(short.hangPoints).toEqual([
      { kind: 'bracket', x: inches(4), drop: 12, nailRise: 0 },
      { kind: 'bracket', x: inches(20), drop: 12, nailRise: 0 },
    ]);
    expect(bracketXs(createShelf(rect(0, 0, inches(48), 12)))).toEqual([inches(4), inches(24), inches(44)]);
    expect(defaultBrackets(inches(36), 12).map((p) => p.x)).toEqual([inches(4), inches(32)]);
  });

  it('spaces any number evenly between the inset ends, to the sixteenth', () => {
    expect(bracketPositions(inches(36), 4, inches(3))).toEqual([inches(3), inches(13), inches(23), inches(33)]);
    // 35" between the ends in three spaces: 11 2/3" each, rounded to the nearest sixteenth.
    expect(bracketPositions(inches(37), 4, inches(1))).toEqual([16, 203, 389, 576]);
    expect(bracketPositions(inches(24), 2, 0)).toEqual([0, inches(24)]);
  });

  it('holds the count to 2..4 and the inset to what the shelf allows', () => {
    expect(bracketPositions(inches(24), 1, inches(4))).toHaveLength(2);
    expect(bracketPositions(inches(24), 9, inches(4))).toHaveLength(4);
    expect(maxBracketInset(inches(24))).toBe(inches(12) - 1);
    const squeezed = bracketPositions(inches(24), 2, inches(20));
    expect(squeezed).toEqual([inches(12) - 1, inches(12) + 1]);
    expect(bracketPositions(inches(24), 2, -5)).toEqual([0, inches(24)]);
  });

  it('reads the count and inset back off a shelf', () => {
    const made = { hangPoints: shelfBrackets(inches(36), 12, 3, inches(6)) };
    expect(bracketSpec(made)).toEqual({ count: 3, inset: inches(6) });
    expect(bracketSpec({ hangPoints: [] })).toEqual({ count: 0, inset: DEFAULT_BRACKET_INSET });
  });

  it('keeps brackets in proportion when the length changes, and their drop with the thickness', () => {
    const points = shelfBrackets(inches(36), 12, 3, inches(4));
    const longer = resizedBrackets(points, { w: inches(36), h: sx(12) }, { w: inches(54), h: sx(12) });
    expect(longer.map((p) => p.x)).toEqual([inches(6), inches(27), inches(48)]);
    const thicker = resizedBrackets(points, { w: inches(36), h: sx(12) }, { w: inches(36), h: sx(24) });
    expect(thicker.map((p) => p.drop)).toEqual([24, 24, 24]);
    expect(thicker.map((p) => p.x)).toEqual(points.map((p) => p.x));
    expect(resizedBrackets(points, { w: inches(36), h: sx(12) }, { w: inches(36), h: sx(12) })).toBe(points);
    // A drop the user set, and hardware of another kind, are left alone.
    const own = [{ kind: 'bracket' as const, x: sx(64), drop: sx(5), nailRise: sx(0) }, { kind: 'cleat' as const, x: sx(10), drop: sx(4), length: sx(40) }];
    expect(resizedBrackets(own, { w: inches(36), h: sx(12) }, { w: inches(18), h: sx(24) })).toEqual([{ kind: 'bracket', x: 32, drop: 5, nailRise: 0 }, own[1]]);
  });

  it('a shelf resized through withItemRect carries its brackets along', () => {
    const doc = shelfWall();
    const { x, y, h } = shelf(doc).rect;
    const next = withItemRect(doc, 's', rect(x, y, inches(72), h));
    expect(bracketXs(shelf(next))).toEqual([inches(8), inches(64)]);
    expectValid(next);
  });
});

describe('row along the shelf: messages', () => {
  it('says why arranging cannot run', () => {
    const doc = shelfWall();
    expect(shelfArrangeBlocked(doc, 's', false)).toBeNull();
    expect(shelfArrangeBlocked(doc, 's', true)).toMatch(/locked/);
    expect(shelfArrangeBlocked(withItems(empty(), [shelfAt('s', 50, 40)]), 's', false)).toMatch(/Nothing is on this shelf/);
    const allLocked: WallDoc = {
      ...doc,
      items: Object.fromEntries(Object.entries(doc.items).map(([id, item]) => [id, item.type === 'shelf' ? item : { ...item, locked: true }])) as WallDoc['items'],
    };
    expect(shelfArrangeBlocked(allLocked, 's', false)).toMatch(/Every piece/);
  });

  it('puts a fit failure in plain words, with the gap that fits when there is one', () => {
    expect(describeShelfFit({ reason: 'overflow', overflowW: inches(3), pieces: 3, gap: inches(2), gapThatFits: sx(8) }, 'imperial')).toEqual({
      text: 'These pieces need 3" more length than the shelf has at a 2" gap.',
      gapAction: 'Use a 1/2" gap',
    });
    expect(describeShelfFit({ reason: 'overflow', overflowW: inches(40), pieces: 1, gap: inches(2), gapThatFits: null }, 'imperial')).toEqual({
      text: 'This piece needs 40" more length than the shelf has at a 2" gap.',
      gapAction: null,
    });
    expect(describeShelfFit({ reason: 'blocked', overflowW: sx(0), pieces: 2, gap: inches(2), gapThatFits: null }, 'imperial').text).toMatch(/in the way/);
  });
});
