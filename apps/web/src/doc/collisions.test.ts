import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  collisionsForItem,
  collisionsWith,
  describeCollision,
  selectCollisions,
  severityByItem,
  type Collision,
} from './collisions';
import { createArea, withArea } from './areas';
import { createCanvas, createEmptyDoc, createFrame, createShelf, createTv } from './defaults';
import { newItemId } from './ids';
import { createDoor, createFixtureFromPreset, createStairs } from './presets';
import type { FixtureId, GalleryItem, ItemId, Rect, WallDoc } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const frame = (raw: string, r: Rect, label = ''): GalleryItem => createFrame(r, { id: id(raw), label });

/** 144" x 96" with a 4" baseboard and a switch whose body is 70 5/8"..73 3/8" x 45 3/4"..50 1/4". */
function wall(items: GalleryItem[]): WallDoc {
  const doc = createEmptyDoc();
  doc.wall = { ...doc.wall, trim: { ...doc.wall.trim, baseboard: { height: inches(4), keepOut: true } } };
  const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) }, { id: 'plate' as FixtureId });
  doc.fixtures['plate' as FixtureId] = plate;
  for (const item of items) {
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  }
  return doc;
}
const kinds = (cs: readonly Collision[]): string[] => cs.map((c) => `${c.itemId}:${c.kind}:${c.otherId ?? ''}`);

describe('selectCollisions', () => {
  it('is empty for a piece clear of everything', () => {
    expect(selectCollisions(wall([frame('a', rect(inches(20), inches(40), inches(16), inches(20)))]))).toEqual([]);
  });

  it('flags a piece on the switch red, and one inside its clearance amber', () => {
    const on = wall([frame('a', rect(inches(64), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(on)).toMatchObject([{ itemId: 'a', severity: 'red', kind: 'fixture-overlap', otherId: 'plate' }]);

    // Left edge 2" right of the plate: inside the 3" clearance, not touching.
    const near = wall([frame('a', rect(inches(75.375), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(near)).toMatchObject([
      { itemId: 'a', severity: 'amber', kind: 'fixture-clearance', otherId: 'plate', separation: inches(2) },
    ]);
    const clear = wall([frame('a', rect(inches(76.375), inches(40), inches(16), inches(20)))]);
    expect(selectCollisions(clear)).toEqual([]);
  });

  it('flags pieces against each other, trim, the margin and the wall edge', () => {
    const doc = wall([
      frame('a', rect(inches(10), inches(60), inches(10), inches(10))),
      frame('b', rect(inches(15), inches(62), inches(10), inches(10))),
      frame('c', rect(inches(26), inches(62), inches(10), inches(10))),
      frame('d', rect(inches(100), inches(2), inches(10), inches(10))),
      frame('e', rect(inches(140), inches(60), inches(10), inches(10))),
      frame('f', rect(inches(120), inches(84), inches(10), inches(10))),
    ]);
    expect(kinds(selectCollisions(doc))).toEqual([
      'a:item-overlap:b',
      'b:item-gap:c',
      'b:item-overlap:a',
      'c:item-gap:b',
      'd:trim-overlap:trim:baseboard',
      'e:outside-wall:',
      'f:edge-margin:',
    ]);
  });

  it('uses the keep-outs: a door counts with its casing', () => {
    const doc = wall([frame('a', rect(inches(48), inches(60), inches(10), inches(10)))]);
    doc.fixtures = { ...doc.fixtures, ['door' as FixtureId]: createDoor(inches(8), { id: 'door', casingWidth: inches(3) }) };
    // Casing ends at 47": the frame is 1" from it.
    expect(selectCollisions(doc)).toMatchObject([{ kind: 'fixture-clearance', otherId: 'door', separation: inches(1) }]);
  });

  it('is memoized on the parts of the doc it reads', () => {
    const doc = wall([frame('a', rect(inches(64), inches(40), inches(16), inches(20)))]);
    const first = selectCollisions(doc);
    expect(selectCollisions({ ...doc, name: 'Renamed', zone: { ...doc.zone } })).toBe(first);
    expect(selectCollisions({ ...doc, items: { ...doc.items } })).not.toBe(first);
    expect(selectCollisions({ ...doc, constraints: { ...doc.constraints } })).toEqual(first);
  });
});

describe('collisionsWith', () => {
  it('works out a drag preview without touching the doc', () => {
    const a = frame('a', rect(inches(20), inches(40), inches(16), inches(20)));
    const doc = wall([a]);
    const dragged = { ...a, rect: rect(inches(64), inches(40), inches(16), inches(20)) };
    expect(collisionsWith(doc, { items: [dragged] })).toMatchObject([{ severity: 'red', kind: 'fixture-overlap' }]);
    expect(selectCollisions(doc)).toEqual([]);
  });

  it('follows a fixture being dragged onto a piece', () => {
    const doc = wall([frame('a', rect(inches(20), inches(40), inches(16), inches(20)))]);
    const moved = createFixtureFromPreset('switch-single', { x: inches(28), y: inches(50) }, { id: 'plate' as FixtureId });
    expect(collisionsWith(doc, { fixtures: [moved] })).toMatchObject([{ itemId: 'a', kind: 'fixture-overlap', otherId: 'plate' }]);
  });
});

describe('severityByItem and collisionsForItem', () => {
  const list: Collision[] = [
    { itemId: 'a', severity: 'amber', kind: 'edge-margin' },
    { itemId: 'a', severity: 'red', kind: 'item-overlap', otherId: 'b' },
    { itemId: 'a', severity: 'amber', kind: 'item-gap', otherId: 'c' },
    { itemId: 'b', severity: 'red', kind: 'item-overlap', otherId: 'a' },
    { itemId: 'c', severity: 'amber', kind: 'item-gap', otherId: 'a' },
  ];

  it('gives each item its worst colour', () => {
    expect([...severityByItem(list)]).toEqual([
      ['a', 'red'],
      ['b', 'red'],
      ['c', 'amber'],
    ]);
    expect(severityByItem([]).size).toBe(0);
  });

  it("lists one item's collisions red first", () => {
    expect(collisionsForItem(list, 'a').map((c) => c.kind)).toEqual(['item-overlap', 'edge-margin', 'item-gap']);
    expect(collisionsForItem(list, 'z')).toEqual([]);
  });
});

describe('describeCollision', () => {
  const doc = wall([
    frame('a', rect(0, 0, 16, 16), 'Frame 3'),
    { ...createCanvas(rect(0, 0, 16, 16), { id: id('b') }) },
  ]);
  const say = (c: Omit<Collision, 'itemId' | 'severity'>, d: WallDoc = doc): string =>
    describeCollision(d, { itemId: 'x', severity: 'amber', ...c });

  it('says what a piece overlaps', () => {
    expect(say({ kind: 'fixture-overlap', otherId: 'plate' })).toBe('Overlaps Single switch');
    expect(say({ kind: 'item-overlap', otherId: 'a' })).toBe('Overlaps Frame 3');
    expect(say({ kind: 'item-overlap', otherId: 'b' })).toBe('Overlaps Canvas');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:baseboard' })).toBe('Overlaps the baseboard');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:crown' })).toBe('Overlaps the crown');
  });

  it("says what it is too close to, with the doc's own distance", () => {
    expect(say({ kind: 'item-gap', otherId: 'a' })).toBe('Closer than 2" to Frame 3');
    expect(say({ kind: 'fixture-clearance', otherId: 'plate' })).toBe('Closer than 3" to Single switch');
    expect(say({ kind: 'edge-margin' })).toBe('Closer than 3" to the edge of the wall');
    expect(say({ kind: 'edge-margin', otherId: 'trim:baseboard' })).toBe('Closer than 3" to the baseboard');
    expect(say({ kind: 'outside-wall' })).toBe('Hangs past the edge of the wall');
  });

  it('follows the constraints and the display unit', () => {
    const wide = { ...doc, constraints: { ...doc.constraints, minGap: inches(2.5) } };
    expect(say({ kind: 'item-gap', otherId: 'a' }, wide)).toBe('Closer than 2 1/2" to Frame 3');
    expect(say({ kind: 'item-gap', otherId: 'a' }, { ...doc, displayUnit: 'metric' })).toBe('Closer than 51 mm to Frame 3');
    expect(describeCollision(doc, { itemId: 'x', severity: 'amber', kind: 'item-gap', otherId: 'a' }, 'metric')).toBe(
      'Closer than 51 mm to Frame 3',
    );
  });

  it('tells a chair rail from a wainscot, and copes with something it cannot name', () => {
    const rail = { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true } as const;
    const railed = { ...doc, wall: { ...doc.wall, trim: { ...doc.wall.trim, chairRail: rail } } };
    const panelled = { ...doc, wall: { ...doc.wall, trim: { ...doc.wall.trim, chairRail: { ...rail, mode: 'wainscot' as const } } } };
    expect(say({ kind: 'trim-overlap', otherId: 'trim:chair-rail' }, railed)).toBe('Overlaps the chair rail');
    expect(say({ kind: 'trim-overlap', otherId: 'trim:chair-rail' }, panelled)).toBe('Overlaps the wainscot');
    expect(say({ kind: 'fixture-overlap', otherId: 'gone' })).toBe('Overlaps a fixture');
    expect(say({ kind: 'item-overlap' })).toBe('Overlaps the wall');
  });
});

describe('a TV keeps 6" clear of art (TV_CLEARANCE)', () => {
  const frameRect = (x: number): Rect => rect(inches(x), inches(40), inches(16), inches(20));
  const tv = (raw: string, x: number): GalleryItem => createTv(frameRect(x), { id: id(raw) });

  it('flags a frame 4" from a TV amber, though 2" is enough between frames', () => {
    const doc = wall([tv('tv', 20), frame('a', frameRect(40))]);
    expect(kinds(selectCollisions(doc))).toEqual(['a:item-gap:tv', 'tv:item-gap:a']);
    const [first] = collisionsForItem(selectCollisions(doc), 'a');
    expect(describeCollision(doc, first!)).toBe('Closer than 6" to TV');
    const frames = wall([frame('a', frameRect(20)), frame('b', frameRect(40))]);
    expect(selectCollisions(frames)).toEqual([]);
  });

  it('accepts exactly 6" and keeps overlap red', () => {
    expect(selectCollisions(wall([tv('tv', 20), frame('a', frameRect(42))]))).toEqual([]);
    expect(severityByItem(selectCollisions(wall([tv('tv', 20), frame('a', frameRect(30))]))).get('a')).toBe('red');
  });

  it('holds for two TVs side by side', () => {
    expect(kinds(selectCollisions(wall([tv('t1', 20), tv('t2', 40)])))).toEqual(['t1:item-gap:t2', 't2:item-gap:t1']);
    expect(selectCollisions(wall([tv('t1', 20), tv('t2', 42)]))).toEqual([]);
  });
});

describe('keep-clear areas', () => {
  /** A keep-clear area "Hall" at 90".."130" across and 30".."70" up, clear of the switch. */
  function withHole(items: GalleryItem[]): WallDoc {
    const doc = wall(items);
    return withArea(doc, createArea(doc, 'clear', rect(inches(90), inches(30), inches(40), inches(40)), 'Hall', () => 'hall'));
  }
  const at = (x: number, y: number, w = 16, h = 20): Rect => rect(inches(x), inches(y), inches(w), inches(h));

  it('flags a piece that overlaps one with ONE amber keep-clear entry naming the area', () => {
    const doc = withHole([frame('a', at(80, 40))]);
    expect(selectCollisions(doc)).toEqual([{ itemId: 'a', severity: 'amber', kind: 'keep-clear', otherId: 'hall', separation: -inches(6) }]);
    // Covering the whole area is still one entry.
    expect(kinds(selectCollisions(withHole([frame('big', at(77, 20, 62, 60))])))).toEqual(['big:keep-clear:hall']);
  });

  it('is never red, and keeps no gap round the area', () => {
    const doc = withHole([frame('a', at(100, 40)), frame('near', at(131, 40, 8, 20)), frame('above', at(100, 71))]);
    expect(severityByItem(selectCollisions(doc)).get('a')).toBe('amber');
    // 1" from the area is clear: an area is a place to keep empty, not an object.
    expect(collisionsForItem(selectCollisions(doc), 'near')).toEqual([]);
    expect(collisionsForItem(selectCollisions(doc), 'above')).toEqual([]);
  });

  it('touching an edge, or a corner, is clear', () => {
    const doc = withHole([
      frame('left', at(74, 56, 16, 14)),
      frame('right', at(130, 40, 8, 20)),
      frame('above', at(100, 70)),
      frame('below', at(100, 10)),
      frame('corner', at(130, 70, 8, 20)),
    ]);
    expect(selectCollisions(doc)).toEqual([]);
    // One sixteenth in is an overlap.
    const inside = withHole([frame('in', rect(inches(130) - 1, inches(40), inches(8), inches(20)))]);
    expect(kinds(selectCollisions(inside))).toEqual(['in:keep-clear:hall']);
  });

  it('judges a piece on a shelf by itself, like any piece', () => {
    // A shelf from 70" to 106" across, its top at 40": it reaches into the area, its child does not.
    const shelf = createShelf(rect(inches(70), inches(40) - 12, inches(36), 12), { id: id('s'), label: 'Shelf' });
    const doc = withHole([shelf, frame('child', rect(inches(80), inches(40), inches(5), inches(7)))]);
    expect(kinds(selectCollisions(doc)).filter((k) => k.includes('keep-clear'))).toEqual(['s:keep-clear:hall']);
    // Moved into the area, the child has its own entry too.
    const moved = withHole([shelf, frame('child', rect(inches(94), inches(40), inches(5), inches(7)))]);
    expect(kinds(selectCollisions(moved)).filter((k) => k.includes('keep-clear'))).toEqual(['child:keep-clear:hall', 's:keep-clear:hall']);
  });

  it('is found with a piece held at a preview position, and sits with the other collisions in order', () => {
    const doc = withHole([frame('a', at(20, 40)), frame('b', at(50, 40))]);
    expect(selectCollisions(doc)).toEqual([]);
    const held = collisionsWith(doc, { items: [frame('a', at(100, 40)), frame('b', at(50, 40))] });
    expect(kinds(held)).toEqual(['a:keep-clear:hall']);
    // 1" apart, both reaching into the area.
    const mixed = withHole([frame('a', at(77, 40)), frame('b', at(94, 40))]);
    expect(kinds(selectCollisions(mixed))).toEqual(['a:item-gap:b', 'a:keep-clear:hall', 'b:item-gap:a', 'b:keep-clear:hall']);
  });

  it('is recomputed when areas change, and a layout area is not a keep-clear area', () => {
    const before = wall([frame('a', at(100, 40))]);
    expect(selectCollisions(before)).toEqual([]);
    const layout = withArea(before, createArea(before, 'layout', at(90, 30, 40, 40), 'Mine', () => 'mine'));
    expect(selectCollisions(layout)).toEqual([]);
    expect(kinds(selectCollisions(withHole([frame('a', at(100, 40))])))).toEqual(['a:keep-clear:hall']);
  });

  it('says so in words, with the area’s name', () => {
    const doc = withHole([frame('a', at(100, 40))]);
    const [c] = selectCollisions(doc);
    expect(describeCollision(doc, c!)).toBe('In Hall, which is kept clear');
    expect(describeCollision(doc, { itemId: 'a', severity: 'amber', kind: 'keep-clear', otherId: 'gone' })).toBe('In a fixture, which is kept clear');
  });
});

describe('stairs collisions', () => {
  /** Stairs rising right from x 10", 7 1/2" risers, 10" treads, so tread 3 spans x 30"..40" at a nosing line 22 1/2" high. */
  const withStairs = (over: Parameters<typeof createStairs>[1] = {}): WallDoc => {
    const doc = wall([frame('a', rect(inches(31), inches(20), inches(6), inches(8)))]);
    doc.fixtures['stairs' as FixtureId] = createStairs(inches(10), { id: 'stairs', skirt: null, rail: null, ...over });
    return doc;
  };

  it('flags a frame at 20" over tread 3', () => {
    expect(selectCollisions(withStairs()).map((c) => [c.itemId, c.severity, c.kind])).toContainEqual(['a', 'red', 'trim-overlap']);
  });

  it('names the stairs, not a fixture, in the warning', () => {
    const doc = withStairs();
    const overlap = selectCollisions(doc).find((c) => c.kind === 'trim-overlap');
    expect(overlap?.otherId).toMatch(/^stairs:stairs:\d+$/);
    expect(describeCollision(doc, overlap!)).toBe('Overlaps Stairs');
  });

  it('shows new warnings when steps are raised or a rail is added, without moving anything', () => {
    // Above the flight, clear of the nosing line and its clearance.
    const clear = wall([frame('a', rect(inches(40), inches(34), inches(6), inches(8)))]);
    clear.fixtures['stairs' as FixtureId] = createStairs(inches(10), { id: 'stairs', steps: 3, skirt: null, rail: null });
    expect(selectCollisions(clear)).toEqual([]);

    const taller = structuredClone(clear);
    taller.fixtures['stairs' as FixtureId] = createStairs(inches(10), { id: 'stairs', steps: 6, skirt: null, rail: null });
    expect(selectCollisions(taller).length).toBeGreaterThan(0);

    const railed = structuredClone(clear);
    railed.fixtures['stairs' as FixtureId] = createStairs(inches(10), { id: 'stairs', steps: 3, skirt: null, rail: { height: inches(34) } });
    expect(selectCollisions(railed).length).toBeGreaterThan(0);
    expect(taller.items).toEqual(clear.items);
  });
});
